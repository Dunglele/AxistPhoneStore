import { User } from '../models/user.model.js';
export function toUserDTO(doc) {
    const roles = Array.isArray(doc.roles) && doc.roles.length > 0 ? [...doc.roles] : [doc.role];
    const savedProductIds = Array.isArray(doc.savedProductIds)
        ? doc.savedProductIds.map((id) => String(id))
        : [];
    return {
        _id: String(doc._id),
        name: doc.name,
        email: doc.email,
        role: doc.role,
        roles,
        canViewCost: Boolean(doc.canViewCost),
        customerId: doc.customerId ? String(doc.customerId) : undefined,
        savedProductIds,
        active: doc.active !== false,
        sessionVersion: typeof doc.sessionVersion === 'number' ? doc.sessionVersion : 1,
        createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : undefined,
    };
}
const SAFE_USER_PROJECTION = '_id name email role roles canViewCost customerId savedProductIds active sessionVersion createdAt';
export async function getUsers(limit = 50) {
    const docs = await User.find()
        .select(SAFE_USER_PROJECTION)
        .sort({ _id: -1 })
        .limit(limit)
        .lean();
    return docs.map((d) => toUserDTO(d));
}
export async function getUserById(id) {
    const doc = await User.findById(id).select(SAFE_USER_PROJECTION).lean();
    if (!doc)
        return null;
    return toUserDTO(doc);
}
export const getUsersList = getUsers;
