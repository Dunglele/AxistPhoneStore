import { getUsers as fetchUsers } from '../services/user.service.js';
import type { Request, Response } from 'express';

export function getHealthCheck(req: Request, res: Response): void {
  res.json({
    status: 'ok',
    message: 'Backend server is running smoothly',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime())
  });
}

export async function getUsers(req: Request, res: Response): Promise<void> {
  try {
    const users = await fetchUsers(50);
    res.json({ success: true, count: users.length, data: users });
  } catch {
    res.status(500).json({ success: false, message: 'Server error retrieving users' });
  }
}
