import crypto from 'node:crypto';
const VN_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});
/**
 * Generates a collision-resistant human-readable document code using Vietnam calendar date
 * (`Asia/Ho_Chi_Minh`) + cryptographically random hex suffix, e.g. `BH20261202-A1B2C3`.
 */
export function generateDocCode(prefix) {
    const cleanPrefix = prefix
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '');
    const datePart = VN_DATE_FORMATTER.format(new Date()).replace(/-/g, '');
    const randHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `${cleanPrefix || 'DOC'}${datePart}-${randHex}`;
}
