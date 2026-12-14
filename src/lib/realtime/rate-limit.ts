/**
 * Best-effort limits for one server process. They stop a script from
 * flooding a single deployment; instances behind a load balancer each keep
 * their own counters, so a shared store is the next step at real scale.
 *
 * Limits are deliberately generous: the whole point of the app is many
 * musicians on one Wi-Fi network, which means one public IP address.
 */
interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 10 * 60 * 1_000;
const MAX_TRACKED_KEYS = 10_000;

const buckets = new Map<string, RateLimitBucket>();
const connections = new Map<string, number>();

/** Creates a room: a costly write plus a two-hour slot. */
export const CREATE_ROOM_LIMIT = 30;
/** Reads a room without a token: enough for every host behind one address. */
export const READ_ROOM_LIMIT = 240;
/** Open event streams per address: followers beyond this are an abuse pattern. */
export const EVENT_STREAM_LIMIT = 60;

function forgetExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/** Fixed-window counter; returns false once the key has spent its allowance. */
export function takeRateLimitToken(
  key: string,
  limit: number,
  now: number = Date.now(),
): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_TRACKED_KEYS) forgetExpired(now);
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/** Counts a long-lived connection; returns false past the per-key cap. */
export function acquireConnectionSlot(key: string, limit: number): boolean {
  const open = connections.get(key) ?? 0;
  if (open >= limit) return false;
  connections.set(key, open + 1);
  return true;
}

export function releaseConnectionSlot(key: string): void {
  const open = (connections.get(key) ?? 1) - 1;
  if (open > 0) connections.set(key, open);
  else connections.delete(key);
}

/** The address a request came from, as seen by the platform proxy. */
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return (
    first ||
    request.headers.get("x-real-ip") ||
    "local"
  );
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
  connections.clear();
}
