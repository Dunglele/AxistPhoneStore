import bcrypt from 'bcryptjs';
import { User } from '../models/user.model.js';
import { Customer } from '../models/core.models.js';
import { issueToken } from '../config/session.js';
import { AppError } from '../contracts/types.js';
import { toUserDTO } from './user.service.js';
import type { UserDTO } from './user.service.js';
import { normalizeEmail } from '../utils/sanitize.js';

// Precomputed 12-round bcrypt hash constant for constant-time comparison on unknown user
const DUMMY_HASH = '$2b$12$29KBqVmSTgDWx5KlespVgumNt2B.x7kbhflZRvnqprab6KH4Ukqia';

export { issueToken };

export interface RegisterUserInput {
  name: string;
  email: string;
  password: string;
}

export interface AuthenticateUserInput {
  email: string;
  password: string;
}

export interface AuthSessionResult {
  user: UserDTO;
  token: string;
}

export async function registerUser({
  name,
  email,
  password,
}: RegisterUserInput): Promise<AuthSessionResult> {
  const address = normalizeEmail(email);
  const trimmedName = name.trim();
  const passwordHash = await bcrypt.hash(password, 12);

  // Link existing customer profile by email or create a new Customer document
  let customer = await Customer.findOne({ emailNormalized: address });
  if (!customer) {
    customer = await Customer.create({
      fullName: trimmedName,
      emailNormalized: address,
      addresses: [],
    });
  }

  try {
    // Public signup ALWAYS assigns 'customer' role; never trusts client-supplied roles
    const user = await User.create({
      name: trimmedName,
      email: address,
      passwordHash,
      role: 'customer',
      roles: ['customer'],
      canViewCost: false,
      customerId: customer._id,
      active: true,
      sessionVersion: 1,
    });
    const dto = toUserDTO(user.toObject());
    const token = issueToken(dto._id, dto.sessionVersion);
    return { user: dto, token };
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code: number }).code === 11000) {
      throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'Email này đã được sử dụng cho một tài khoản khác.', {
        email: 'Email đã tồn tại.',
      });
    }
    throw err;
  }
}

export async function authenticateUser({
  email,
  password,
}: AuthenticateUserInput): Promise<AuthSessionResult> {
  const address = normalizeEmail(email);
  const user = await User.findOne({ email: address }).select('+passwordHash');

  // Always run bcrypt.compare in constant time to prevent user enumeration
  const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  // Generic error for unknown user, wrong password, OR deactivated account
  if (!user || !matches || !user.active) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }

  const dto = toUserDTO(user.toObject());
  const token = issueToken(dto._id, dto.sessionVersion);
  return { user: dto, token };
}
