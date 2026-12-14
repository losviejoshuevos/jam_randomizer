import type {
  CreatedRoom,
  PublicRoomState,
  RoomStatePatch,
} from "./room-types";

async function responseJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`room_request_failed:${response.status}`);
  return (await response.json()) as T;
}

/** A request that hangs must not hold the host's queue forever. */
const PUBLISH_TIMEOUT_MS = 8_000;

const inflightByRoom = new Map<string, Promise<unknown>>();

function timeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(PUBLISH_TIMEOUT_MS)
    : undefined;
}

export async function createLiveRoom(
  sessionId: string,
  remainingSeconds: number,
  sessionPayload: string,
): Promise<CreatedRoom> {
  return responseJson<CreatedRoom>(
    await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, remainingSeconds, sessionPayload }),
    }),
  );
}

/**
 * Host requests for one room run one at a time. Two overlapping writes both
 * read the same revision, and followers drop the second event as a duplicate,
 * which leaves them on the older state until the next update.
 */
export function publishRoomState(
  roomId: string,
  hostToken: string,
  patch: RoomStatePatch,
): Promise<PublicRoomState> {
  const previous = inflightByRoom.get(roomId) ?? Promise.resolve();
  const request = previous
    .catch(() => undefined)
    .then(() =>
      fetch(`/api/rooms/${encodeURIComponent(roomId)}/state`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${hostToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(patch),
        signal: timeoutSignal(),
      }),
    )
    .then((response) => responseJson<PublicRoomState>(response));
  const settled = request.catch(() => undefined);
  inflightByRoom.set(roomId, settled);
  void settled.finally(() => {
    if (inflightByRoom.get(roomId) === settled) inflightByRoom.delete(roomId);
  });
  return request;
}

export async function getRoomState(roomId: string): Promise<PublicRoomState> {
  return responseJson<PublicRoomState>(
    await fetch(`/api/rooms/${encodeURIComponent(roomId)}/state`, {
      cache: "no-store",
    }),
  );
}

export interface ServerClockSync {
  offsetMs: number;
  roundTripMs: number;
}

export async function measureServerClock(samples = 3): Promise<ServerClockSync> {
  const attempts: ServerClockSync[] = [];
  for (let index = 0; index < samples; index += 1) {
    // One lost sample is a network hiccup; only losing all of them means
    // the device clock has to stand in.
    try {
      const startedAt = Date.now();
      const response = await fetch(`/api/time?sample=${startedAt}-${index}`, {
        cache: "no-store",
      });
      const { serverTimeMs } = await responseJson<{ serverTimeMs: number }>(response);
      const receivedAt = Date.now();
      attempts.push({
        offsetMs: serverTimeMs - (startedAt + receivedAt) / 2,
        roundTripMs: receivedAt - startedAt,
      });
    } catch {
      // Try the next sample.
    }
  }
  if (attempts.length === 0) throw new Error("room_clock_unavailable");
  return attempts.reduce((best, sample) =>
    sample.roundTripMs < best.roundTripMs ? sample : best,
  );
}

export function subscribeToRoom(
  roomId: string,
  onState: (state: PublicRoomState) => void,
  onExpired: () => void,
  onConnectionChange?: (connected: boolean) => void,
  onHostConnectionChange?: (connected: boolean) => void,
  onTerminated?: () => void,
): () => void {
  const source = new EventSource(
    `/api/rooms/${encodeURIComponent(roomId)}/events`,
  );
  source.onopen = () => onConnectionChange?.(true);
  source.onerror = () => onConnectionChange?.(false);
  source.addEventListener("state", (event) => {
    // A torn frame must not take the whole stream down; the next snapshot repeats the state.
    try {
      onState(JSON.parse((event as MessageEvent<string>).data) as PublicRoomState);
    } catch {
      // Ignore the unreadable frame.
    }
  });
  source.addEventListener("expired", () => {
    onExpired();
    source.close();
  });
  source.addEventListener("host-disconnected", () =>
    onHostConnectionChange?.(false),
  );
  source.addEventListener("host-connected", () =>
    onHostConnectionChange?.(true),
  );
  source.addEventListener("host-timeout", () => {
    onTerminated?.();
    source.close();
  });
  source.addEventListener("terminated", () => {
    onTerminated?.();
    source.close();
  });
  return () => source.close();
}
