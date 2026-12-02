import { User } from '../models/user.model.js';
import type { UserRole } from '../contracts/types.js';

export interface UserDTO {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  roles: UserRole[];
  canViewCost: boolean;
  customerId?: string;
  savedProductIds: string[];
  active: boolean;
  sessionVersion: number;
  createdAt?: string;
}

interface RawUserLike {
  _id: unknown;
  name: string;
  email: string;
  role: UserRole;
  roles?: UserRole[];
  canViewCost?: boolean;
  customerId?: unknown;
  savedProductIds?: unknown[];
  active?: boolean;
  sessionVersion?: number;
  createdAt?: Date;
}

export function toUserDTO(doc: RawUserLike): UserDTO {
  const roles: UserRole[] =
    Array.isArray(doc.roles) && doc.roles.length > 0 ? [...doc.roles] : [doc.role];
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

const SAFE_USER_PROJECTION =
  '_id name email role roles canViewCost customerId savedProductIds active sessionVersion createdAt';

export async function getUsers(limit = 50): Promise<UserDTO[]> {
  const docs = await User.find()
    .select(SAFE_USER_PROJECTION)
    .sort({ _id: -1 })
    .limit(limit)
    .lean();
  return docs.map((d) => toUserDTO(d as RawUserLike));
}

export async function getUserById(id: string): Promise<UserDTO | null> {
  const doc = await User.findById(id).select(SAFE_USER_PROJECTION).lean();
  if (!doc) return null;
  return toUserDTO(doc as RawUserLike);
}

export const getUsersList = getUsers;
