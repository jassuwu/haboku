/** Token bucket. Time comes from the caller so rooms stay testable and portable. */
export interface Bucket {
  tokens: number;
  at: number;
  perSec: number;
  burst: number;
}

export const makeBucket = (perSec: number, burst: number, now: number): Bucket => ({ tokens: burst, at: now, perSec, burst });

export function take(b: Bucket, now: number, n = 1): boolean {
  b.tokens = Math.min(b.burst, b.tokens + (Math.max(0, now - b.at) / 1000) * b.perSec);
  b.at = now;
  if (b.tokens < n) return false;
  b.tokens -= n;
  return true;
}
