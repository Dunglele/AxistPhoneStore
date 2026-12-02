import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { getReplicaSetStatus } from '../config/db.js';
import { getUsers as fetchUsers } from '../services/user.service.js';

const READY_STATE_LABELS: Record<number, string> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export async function getHealthCheck(_req: Request, res: Response): Promise<void> {
  const rs = await getReplicaSetStatus();
  const readyState = mongoose.connection.readyState;

  res.status(200).json({
    status: 'ok',
    message: 'Backend server is running smoothly',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    db: {
      state: READY_STATE_LABELS[readyState] ?? 'unknown',
      connected: rs.connected,
      replicaSet: rs.setName ?? null,
      isPrimary: rs.isPrimary,
    },
  });
}

export async function getUsers(_req: Request, res: Response): Promise<void> {
  try {
    const users = await fetchUsers(50);
    res.json({ success: true, count: users.length, data: users });
  } catch {
    res.status(500).json({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Không thể tải danh sách người dùng.',
    });
  }
}
