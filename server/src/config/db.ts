import mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';

export const DEFAULT_MONGO_URI =
  'mongodb://127.0.0.1:27017/axist_phone_store?replicaSet=rs0';

export function getMongoUri(): string {
  return process.env.MONGO_URI || process.env.MONGODB_URI || DEFAULT_MONGO_URI;
}

export interface ReplicaSetStatus {
  connected: boolean;
  isPrimary: boolean;
  setName?: string;
  hosts?: string[];
  me?: string;
}

let connectPromise: Promise<mongoose.Connection> | null = null;

export async function connectDB(uri?: string): Promise<mongoose.Connection> {
  const mongoUri = uri || getMongoUri();
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (!connectPromise) {
    connectPromise = mongoose
      .connect(mongoUri, {
        serverSelectionTimeoutMS: 10000,
      })
      .then(() => mongoose.connection)
      .finally(() => {
        connectPromise = null;
      });
  }
  return connectPromise;
}

export async function disconnectDB(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function getReplicaSetStatus(
  db?: mongoose.mongo.Db,
): Promise<ReplicaSetStatus> {
  const targetDb = db || mongoose.connection.db;
  if (!targetDb || mongoose.connection.readyState !== 1) {
    return { connected: false, isPrimary: false };
  }
  try {
    const hello = await targetDb.admin().command({ hello: 1 });
    return {
      connected: true,
      isPrimary: Boolean(hello.isWritablePrimary || hello.ismaster),
      setName: typeof hello.setName === 'string' ? hello.setName : undefined,
      hosts: Array.isArray(hello.hosts) ? hello.hosts.map(String) : undefined,
      me: typeof hello.me === 'string' ? hello.me : undefined,
    };
  } catch {
    return { connected: true, isPrimary: false };
  }
}

export async function ensureReplicaSetPrimary(
  db?: mongoose.mongo.Db,
): Promise<ReplicaSetStatus> {
  const status = await getReplicaSetStatus(db);
  if (!status.connected) {
    throw new AppError(
      503,
      'DB_NOT_CONNECTED',
      'Cơ sở dữ liệu MongoDB chưa được kết nối.',
    );
  }
  if (!status.setName || !status.isPrimary) {
    throw new AppError(
      503,
      'DB_NOT_PRIMARY',
      'MongoDB chưa ở trạng thái Replica Set PRIMARY để hỗ trợ transaction.',
    );
  }
  return status;
}
