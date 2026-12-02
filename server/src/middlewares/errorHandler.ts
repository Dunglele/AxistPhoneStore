import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';

interface MongoLikeError {
  code?: number;
  status?: number;
  statusCode?: number;
  message?: string;
  keyValue?: Record<string, unknown>;
  keyPattern?: Record<string, unknown>;
  errInfo?: unknown;
  name?: string;
}

function sanitizeMessage(msg: string): string {
  // Never leak MongoDB connection URIs or internal credentials
  if (/mongodb(\+srv)?:\/\//i.test(msg)) {
    return 'Lỗi kết nối cơ sở dữ liệu.';
  }
  return msg;
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId || 'req_unknown';

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      code: err.code,
      message: sanitizeMessage(err.message),
      fieldErrors: err.fieldErrors,
      requestId,
    });
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const fieldErrors: Record<string, string> = {};
    for (const [key, val] of Object.entries(err.errors)) {
      fieldErrors[key] = sanitizeMessage(val.message);
    }
    res.status(422).json({
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu đầu vào không hợp lệ.',
      fieldErrors,
      requestId,
    });
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({
      code: 'INVALID_ID',
      message: `Giá trị không hợp lệ cho trường "${err.path}".`,
      fieldErrors: { [err.path]: 'Định dạng không hợp lệ.' },
      requestId,
    });
    return;
  }

  const obj = (typeof err === 'object' && err !== null ? err : {}) as MongoLikeError;

  // Duplicate key error from MongoDB unique index
  if (obj.code === 11000) {
    const duplicateFields = Object.keys(obj.keyPattern || obj.keyValue || {});
    const fieldErrors: Record<string, string> = {};
    for (const field of duplicateFields) {
      fieldErrors[field] = 'Giá trị đã tồn tại trong hệ thống.';
    }
    const fieldLabel = duplicateFields.length > 0 ? ` (${duplicateFields.join(', ')})` : '';
    res.status(409).json({
      code: 'DUPLICATE_KEY',
      message: `Dữ liệu bị trùng lặp với bản ghi đã tồn tại${fieldLabel}.`,
      fieldErrors: duplicateFields.length > 0 ? fieldErrors : undefined,
      requestId,
    });
    return;
  }

  // MongoDB native $jsonSchema document validation failure
  if (obj.code === 121) {
    res.status(422).json({
      code: 'DOCUMENT_VALIDATION_FAILED',
      message: 'Dữ liệu không thỏa mãn ràng buộc lược đồ cơ sở dữ liệu.',
      requestId,
    });
    return;
  }

  // MongoDB transient transaction / write conflict after bounded retries
  const errLabels =
    'errorLabels' in obj && Array.isArray((obj as { errorLabels?: unknown }).errorLabels)
      ? ((obj as { errorLabels: string[] }).errorLabels)
      : [];
  if (
    obj.code === 112 ||
    obj.code === 251 ||
    errLabels.includes('TransientTransactionError')
  ) {
    res.status(409).json({
      code: 'CONCURRENT_CONFLICT',
      message: 'Giao dịch xảy ra xung đột đồng thời trên dữ liệu. Vui lòng thử lại.',
      requestId,
    });
    return;
  }

  // Express malformed JSON SyntaxError
  if (err instanceof SyntaxError && obj.status === 400) {
    res.status(400).json({
      code: 'INVALID_JSON',
      message: 'Nội dung JSON không hợp lệ.',
      requestId,
    });
    return;
  }

  const statusCode =
    typeof obj.statusCode === 'number'
      ? obj.statusCode
      : typeof obj.status === 'number'
        ? obj.status
        : 500;

  if (statusCode >= 500) {
    console.error(`[${requestId}] Unhandled server error:`, err);
    res.status(500).json({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
      requestId,
    });
    return;
  }

  res.status(statusCode).json({
    code: `HTTP_${statusCode}`,
    message: sanitizeMessage(obj.message || 'Yêu cầu không hợp lệ.'),
    requestId,
  });
}
