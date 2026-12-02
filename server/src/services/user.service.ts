import { User } from '../models/user.model.js';

export async function getUsers(limit: number = 50) {
  return User.find().select('_id name email role').sort({ _id: -1 }).limit(limit).lean();
}

export async function getUserById(id: string) {
  return User.findById(id).select('name email role').lean();
}

export const getUsersList = getUsers;
