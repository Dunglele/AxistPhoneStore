import axios from 'axios';
import type { ApiErrorPayload } from '../contracts/types';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
  withCredentials: true,
  headers: { 'X-Requested-With': 'mern-client' },
});

export function parseApiError(error: unknown): ApiErrorPayload {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as Partial<ApiErrorPayload> | undefined;
    if (data && typeof data.message === 'string') {
      return {
        code: typeof data.code === 'string' ? data.code : `HTTP_${error.response?.status ?? 500}`,
        message: data.message,
        fieldErrors: data.fieldErrors,
        requestId: data.requestId,
      };
    }
    if (error.code === 'ECONNABORTED') {
      return {
        code: 'NETWORK_TIMEOUT',
        message: 'Yêu cầu quá thời gian phản hồi. Vui lòng kiểm tra kết quả trước khi thử lại.',
      };
    }
    if (!error.response) {
      return {
        code: 'NETWORK_ERROR',
        message: 'Không thể kết nối tới máy chủ API. Vui lòng kiểm tra kết nối mạng.',
      };
    }
  }
  if (error instanceof Error) {
    return { code: 'CLIENT_ERROR', message: error.message };
  }
  return { code: 'UNKNOWN_ERROR', message: 'Đã xảy ra lỗi không xác định.' };
}

export function errorMessage(error: unknown): string {
  return parseApiError(error).message;
}

export function withIdempotency(key: string) {
  return { headers: { 'Idempotency-Key': key } };
}
