import mongoose from 'mongoose';
import { AppError } from '../contracts/types.js';

const NON_NEGATIVE_INT_RE = /^[0-9]+$/;
const SIGNED_INT_RE = /^-?[0-9]+$/;

export interface MoneyParseOptions {
  allowNegative?: boolean;
  field?: string;
}

export function parseVndBigInt(
  val: string | number | bigint,
  opts: MoneyParseOptions = {},
): bigint {
  const { allowNegative = false, field = 'amount' } = opts;

  if (typeof val === 'bigint') {
    if (!allowNegative && val < 0n) {
      throw new AppError(422, 'INVALID_MONEY', 'Số tiền VND không được âm.', {
        [field]: 'Số tiền không được âm.',
      });
    }
    return val;
  }

  if (typeof val === 'number') {
    if (!Number.isSafeInteger(val)) {
      throw new AppError(422, 'INVALID_MONEY', 'Số tiền VND phải là số nguyên hợp lệ.', {
        [field]: 'Phải là số nguyên VND, không dùng số thập phân.',
      });
    }
    if (!allowNegative && val < 0) {
      throw new AppError(422, 'INVALID_MONEY', 'Số tiền VND không được âm.', {
        [field]: 'Số tiền không được âm.',
      });
    }
    return BigInt(val);
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    const re = allowNegative ? SIGNED_INT_RE : NON_NEGATIVE_INT_RE;
    if (!re.test(trimmed)) {
      throw new AppError(
        422,
        'INVALID_MONEY',
        allowNegative
          ? 'Số tiền VND phải là chuỗi số nguyên hợp lệ.'
          : 'Số tiền VND phải là chuỗi số nguyên không âm.',
        { [field]: 'Định dạng tiền VND không hợp lệ.' },
      );
    }
    return BigInt(trimmed);
  }

  throw new AppError(422, 'INVALID_MONEY', 'Giá trị tiền tệ không hợp lệ.', {
    [field]: 'Giá trị tiền tệ không hợp lệ.',
  });
}

export function toDecimal128(
  val: string | number | bigint,
  opts: MoneyParseOptions = {},
): mongoose.Types.Decimal128 {
  const bi = parseVndBigInt(val, opts);
  return mongoose.Types.Decimal128.fromString(bi.toString());
}

export function fromDecimal128(val: unknown): string {
  if (val === null || val === undefined) return '0';
  if (typeof val === 'bigint') return val.toString();
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '0';
    return Math.trunc(val).toString();
  }

  let str: string;
  if (typeof val === 'string') {
    str = val.trim();
  } else if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.$numberDecimal === 'string') {
      str = obj.$numberDecimal.trim();
    } else if (typeof (val as { toString?: () => string }).toString === 'function') {
      str = (val as { toString: () => string }).toString().trim();
    } else {
      return '0';
    }
  } else {
    return '0';
  }

  if (!str) return '0';

  // Handle Decimal128 string representation that may include ".0" or ".00"
  if (str.includes('.')) {
    const [intPart, fracPart] = str.split('.');
    if (/^0*$/.test(fracPart ?? '')) {
      return BigInt(intPart || '0').toString();
    }
    // Truncate towards zero without float conversion if unexpected fraction exists
    return BigInt(intPart || '0').toString();
  }

  if (SIGNED_INT_RE.test(str)) {
    return BigInt(str).toString();
  }
  return '0';
}

export function addVnd(
  a: string | number | bigint,
  b: string | number | bigint,
  opts?: MoneyParseOptions,
): string {
  return (parseVndBigInt(a, opts) + parseVndBigInt(b, opts)).toString();
}

export function subVnd(
  a: string | number | bigint,
  b: string | number | bigint,
  opts: MoneyParseOptions = {},
): string {
  const result = parseVndBigInt(a, opts) - parseVndBigInt(b, opts);
  if (!opts.allowNegative && result < 0n) {
    throw new AppError(422, 'INVALID_MONEY', 'Kết quả phép trừ tiền VND không được âm.');
  }
  return result.toString();
}

export function mulVnd(
  amount: string | number | bigint,
  quantity: string | number | bigint,
  opts?: MoneyParseOptions,
): string {
  return (parseVndBigInt(amount, opts) * parseVndBigInt(quantity, opts)).toString();
}

export function cmpVnd(
  a: string | number | bigint,
  b: string | number | bigint,
): -1 | 0 | 1 {
  const ba = parseVndBigInt(a, { allowNegative: true });
  const bb = parseVndBigInt(b, { allowNegative: true });
  if (ba < bb) return -1;
  if (ba > bb) return 1;
  return 0;
}

export function maxVnd(
  a: string | number | bigint,
  b: string | number | bigint,
): string {
  const ba = parseVndBigInt(a, { allowNegative: true });
  const bb = parseVndBigInt(b, { allowNegative: true });
  return (ba >= bb ? ba : bb).toString();
}

export function minVnd(
  a: string | number | bigint,
  b: string | number | bigint,
): string {
  const ba = parseVndBigInt(a, { allowNegative: true });
  const bb = parseVndBigInt(b, { allowNegative: true });
  return (ba <= bb ? ba : bb).toString();
}

export function sumVnd(values: Array<string | number | bigint>, opts?: MoneyParseOptions): string {
  let total = 0n;
  for (const v of values) {
    total += parseVndBigInt(v, opts);
  }
  return total.toString();
}
