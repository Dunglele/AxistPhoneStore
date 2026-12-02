import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/user.model.js';
import { ALL_ROLES, AppError } from '../contracts/types.js';
import { toUserDTO } from '../services/user.service.js';
import { assertNoDangerousKeys, escapeRegex, normalizeEmail } from '../utils/sanitize.js';
import { writeAuditLog } from '../utils/audit.js';
function parsePagination(query) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(query.limit ?? '20'), 10) || 20));
    return { page, limit, skip: (page - 1) * limit };
}
function normalizeRolesInput(roleInput, rolesInput) {
    let roles = [];
    if (Array.isArray(rolesInput) && rolesInput.length > 0) {
        for (const r of rolesInput) {
            if (typeof r !== 'string' || !ALL_ROLES.includes(r)) {
                throw new AppError(422, 'INVALID_ROLE', `Vai trò không hợp lệ: "${String(r)}".`, {
                    roles: `Vai trò phải thuộc: ${ALL_ROLES.join(', ')}.`,
                });
            }
            if (!roles.includes(r)) {
                roles.push(r);
            }
        }
    }
    let primaryRole;
    if (typeof roleInput === 'string' && roleInput.trim()) {
        if (!ALL_ROLES.includes(roleInput)) {
            throw new AppError(422, 'INVALID_ROLE', `Vai trò không hợp lệ: "${roleInput}".`, {
                role: `Vai trò phải thuộc: ${ALL_ROLES.join(', ')}.`,
            });
        }
        primaryRole = roleInput;
    }
    if (primaryRole && !roles.includes(primaryRole)) {
        roles = [primaryRole, ...roles];
    }
    else if (!primaryRole && roles.length > 0) {
        primaryRole = roles[0];
    }
    else if (!primaryRole && roles.length === 0) {
        primaryRole = 'customer';
        roles = ['customer'];
    }
    return { role: primaryRole, roles };
}
export async function listUsers(req, res, next) {
    try {
        assertNoDangerousKeys(req.query, 2);
        const { page, limit, skip } = parsePagination(req.query);
        const filter = {};
        if (typeof req.query.role === 'string' && ALL_ROLES.includes(req.query.role)) {
            filter.$or = [{ role: req.query.role }, { roles: req.query.role }];
        }
        if (req.query.active === 'true')
            filter.active = true;
        else if (req.query.active === 'false')
            filter.active = false;
        if (typeof req.query.q === 'string' && req.query.q.trim()) {
            const rx = new RegExp(escapeRegex(req.query.q.trim()), 'i');
            filter.$and = [
                ...(Array.isArray(filter.$and) ? filter.$and : []),
                { $or: [{ name: rx }, { email: rx }] },
            ];
        }
        const [docs, total] = await Promise.all([
            User.find(filter)
                .select('_id name email role roles canViewCost customerId active sessionVersion createdAt')
                .sort({ createdAt: -1, _id: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            User.countDocuments(filter),
        ]);
        res.status(200).json({
            success: true,
            count: docs.length,
            data: docs.map((d) => toUserDTO(d)),
            pageInfo: {
                page,
                limit,
                total,
                hasNext: skip + docs.length < total,
                nextCursor: null,
            },
        });
    }
    catch (err) {
        next(err);
    }
}
export async function createUser(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 2);
        const body = (req.body ?? {});
        const fieldErrors = {};
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 100) {
            fieldErrors.name = 'Họ tên phải từ 1 đến 100 ký tự.';
        }
        const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
        if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            fieldErrors.email = 'Email không hợp lệ.';
        }
        const password = typeof body.password === 'string' ? body.password : '';
        if (password.length < 8 || Buffer.byteLength(password) > 72) {
            fieldErrors.password = 'Mật khẩu phải từ 8 ký tự trở lên và tối đa 72 byte.';
        }
        if (Object.keys(fieldErrors).length > 0) {
            throw new AppError(422, 'VALIDATION_ERROR', 'Thông tin tài khoản không hợp lệ.', fieldErrors);
        }
        const { role, roles } = normalizeRolesInput(body.role, body.roles);
        const canViewCost = typeof body.canViewCost === 'boolean'
            ? body.canViewCost
            : roles.includes('admin') || roles.includes('manager');
        const passwordHash = await bcrypt.hash(password, 12);
        const created = await User.create({
            name,
            email,
            passwordHash,
            role,
            roles,
            canViewCost,
            active: body.active !== false,
            sessionVersion: 1,
        });
        const dto = toUserDTO(created.toObject());
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'user.create',
            targetType: 'user',
            targetId: dto._id,
            requestId: req.requestId,
            changedFields: { email: dto.email, role: dto.role, roles: dto.roles, canViewCost: dto.canViewCost },
        });
        res.status(201).json({ data: dto });
    }
    catch (err) {
        next(err);
    }
}
export async function updateUser(req, res, next) {
    try {
        assertNoDangerousKeys(req.body ?? {}, 2);
        const targetId = String(req.params.id);
        if (!mongoose.isValidObjectId(targetId)) {
            throw new AppError(400, 'INVALID_ID', 'ID người dùng không hợp lệ.');
        }
        const user = await User.findById(targetId);
        if (!user) {
            throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
        }
        const body = (req.body ?? {});
        const changed = {};
        let shouldRevokeSession = false;
        if (typeof body.name === 'string') {
            const trimmed = body.name.trim();
            if (!trimmed || trimmed.length > 100) {
                throw new AppError(422, 'VALIDATION_ERROR', 'Họ tên không hợp lệ.', {
                    name: 'Họ tên phải từ 1 đến 100 ký tự.',
                });
            }
            user.name = trimmed;
            changed.name = trimmed;
        }
        if (body.role !== undefined || body.roles !== undefined) {
            const { role, roles } = normalizeRolesInput(body.role !== undefined ? body.role : user.role, body.roles !== undefined ? body.roles : undefined);
            if (req.user && req.user._id === String(user._id) && !roles.includes('admin')) {
                throw new AppError(409, 'CANNOT_DEMOTE_SELF', 'Không thể tự gỡ quyền quản trị của chính mình.');
            }
            const prevRolesKey = [...user.roles].sort().join(',');
            const nextRolesKey = [...roles].sort().join(',');
            if (user.role !== role || prevRolesKey !== nextRolesKey) {
                user.role = role;
                user.roles = roles;
                changed.role = role;
                changed.roles = roles;
                shouldRevokeSession = true;
            }
        }
        if (typeof body.canViewCost === 'boolean' && body.canViewCost !== user.canViewCost) {
            user.canViewCost = body.canViewCost;
            changed.canViewCost = body.canViewCost;
            shouldRevokeSession = true;
        }
        if (typeof body.active === 'boolean' && body.active !== user.active) {
            if (req.user && req.user._id === String(user._id) && !body.active) {
                throw new AppError(409, 'CANNOT_DEACTIVATE_SELF', 'Không thể tự khóa tài khoản của chính mình.');
            }
            user.active = body.active;
            changed.active = body.active;
            shouldRevokeSession = true;
        }
        if (typeof body.password === 'string' && body.password.length > 0) {
            if (body.password.length < 8 || Buffer.byteLength(body.password) > 72) {
                throw new AppError(422, 'VALIDATION_ERROR', 'Mật khẩu mới không hợp lệ.', {
                    password: 'Mật khẩu phải từ 8 ký tự trở lên và tối đa 72 byte.',
                });
            }
            user.passwordHash = await bcrypt.hash(body.password, 12);
            changed.passwordReset = true;
            shouldRevokeSession = true;
        }
        // Increment sessionVersion so all active tokens are immediately revoked (T01, T36)
        if (shouldRevokeSession) {
            user.sessionVersion = (user.sessionVersion || 1) + 1;
            changed.sessionVersion = user.sessionVersion;
        }
        await user.save();
        const dto = toUserDTO(user.toObject());
        await writeAuditLog({
            actorId: req.user?._id,
            action: 'user.update',
            targetType: 'user',
            targetId: dto._id,
            requestId: req.requestId,
            changedFields: changed,
        });
        res.status(200).json({ data: dto });
    }
    catch (err) {
        next(err);
    }
}
