import bcrypt from 'bcryptjs';
import { User } from '../models/user.model.js';
import { issueToken } from '../config/session.js';

// Precomputed 12-round bcrypt hash constant for constant-time comparison on unknown user
// Eliminates cold-start startup delay from top-level await bcrypt.hash()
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

export interface AuthUserSummary {
  _id: unknown;
  name: string;
  email: string;
  role: string;
}

export interface AuthSessionResult {
  user: AuthUserSummary;
  token: string;
}

export async function registerUser({ name, email, password }: RegisterUserInput): Promise<AuthSessionResult> {
  const address = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const user = await User.create({
      name: name.trim(),
      email: address,
      passwordHash
    });
    const token = issueToken(String(user._id));
    return {
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      },
      token
    };
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code: number }).code === 11000) {
      const error = Object.assign(new Error('An account already uses that email.'), { statusCode: 409, code: 11000 });
      throw error;
    }
    throw err;
  }
}

export async function authenticateUser({ email, password }: AuthenticateUserInput): Promise<AuthSessionResult> {
  const address = email.trim().toLowerCase();
  const user = await User.findOne({ email: address }).select('+passwordHash');

  const matches = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !matches) {
    const error = Object.assign(new Error('Invalid email or password.'), { statusCode: 401 });
    throw error;
  }

  const token = issueToken(String(user._id));
  return {
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role
    },
    token
  };
}
