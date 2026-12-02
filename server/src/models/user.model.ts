import mongoose from 'mongoose';
import { ALL_ROLES } from '../contracts/types.js';
import type { UserRole } from '../contracts/types.js';

export interface IUser extends mongoose.Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  roles: UserRole[];
  canViewCost: boolean;
  customerId?: mongoose.Types.ObjectId;
  savedProductIds: mongoose.Types.ObjectId[];
  active: boolean;
  sessionVersion: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const userSchema = new mongoose.Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ALL_ROLES, default: 'customer', required: true },
    roles: {
      type: [{ type: String, enum: ALL_ROLES }],
      default: ['customer'],
      required: true,
    },
    canViewCost: { type: Boolean, default: false, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    savedProductIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
      default: [],
    },
    active: { type: Boolean, default: true, required: true },
    sessionVersion: { type: Number, default: 1, min: 1, required: true },
  },
  { collection: 'users', timestamps: true },
);

export const User = mongoose.model<IUser>('User', userSchema);
