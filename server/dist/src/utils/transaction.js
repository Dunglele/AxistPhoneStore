import mongoose from 'mongoose';
const MAX_TRANSACTION_RETRIES = 25;
function hasErrorLabel(err, label) {
    if (!err || typeof err !== 'object')
        return false;
    const mongoErr = err;
    if (typeof mongoErr.hasErrorLabel === 'function') {
        return mongoErr.hasErrorLabel(label);
    }
    if (Array.isArray(mongoErr.errorLabels)) {
        return mongoErr.errorLabels.includes(label);
    }
    return false;
}
function isTransientTransactionError(err) {
    if (hasErrorLabel(err, 'TransientTransactionError') ||
        hasErrorLabel(err, 'UnknownTransactionCommitResult')) {
        return true;
    }
    if (err && typeof err === 'object' && 'code' in err) {
        const code = err.code;
        // 112: WriteConflict, 50: MaxTimeMSExpired / LockTimeout, 251: NoSuchTransaction
        if (code === 112 || code === 251) {
            return true;
        }
    }
    return false;
}
function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}
/**
 * Runs a multi-document MongoDB transaction with snapshot isolation, majority write concern,
 * primary read preference, and bounded retries for transient transaction errors.
 *
 * IMPORTANT: Callers MUST execute all database operations sequentially inside `fn` using
 * the provided `session` (never parallel `Promise.all` within a MongoDB transaction).
 */
export async function runInTransaction(fn) {
    const session = await mongoose.startSession();
    const txOptions = {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
    };
    try {
        let lastError;
        for (let attempt = 1; attempt <= MAX_TRANSACTION_RETRIES; attempt += 1) {
            session.startTransaction(txOptions);
            try {
                const result = await fn(session);
                // Commit with bounded retry for UnknownTransactionCommitResult
                let commitAttempt = 0;
                while (true) {
                    try {
                        await session.commitTransaction();
                        break;
                    }
                    catch (commitErr) {
                        commitAttempt += 1;
                        if (hasErrorLabel(commitErr, 'UnknownTransactionCommitResult') &&
                            commitAttempt < MAX_TRANSACTION_RETRIES) {
                            await sleep(25 * commitAttempt);
                            continue;
                        }
                        throw commitErr;
                    }
                }
                return result;
            }
            catch (err) {
                lastError = err;
                if (session.inTransaction()) {
                    try {
                        await session.abortTransaction();
                    }
                    catch {
                        // Ignore secondary abort errors when server already aborted the transaction
                    }
                }
                if (isTransientTransactionError(err) && attempt < MAX_TRANSACTION_RETRIES) {
                    const baseMs = Math.min(250, 20 * attempt);
                    const jitterMs = Math.floor(Math.random() * 40);
                    await sleep(baseMs + jitterMs);
                    continue;
                }
                throw err;
            }
        }
        throw lastError;
    }
    finally {
        await session.endSession();
    }
}
/**
 * Adds `months` calendar months to `date` in UTC, clamping end-of-month dates properly
 * (e.g., Jan 31 + 1 month => Feb 28/29; Mar 31 + 1 month => Apr 30).
 */
export function addCalendarMonths(date, months) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const day = date.getUTCDate();
    const totalMonths = year * 12 + month + months;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = ((totalMonths % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, lastDayOfTargetMonth);
    return new Date(Date.UTC(targetYear, targetMonth, clampedDay, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
}
