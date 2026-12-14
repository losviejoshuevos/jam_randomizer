import {
  publicRoomState,
  type CreatedRoom,
  type RoomPlaybackPhase,
  type RoomStatePatch,
  type StoredRoom,
} from "./room-types";
import { roomStore, roomTtlSeconds } from "./room-store";

const ROOM_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ROOM_ID_LENGTH = 7;

export const ROOM_ID_PATTERN = /^[2-9A-HJ-NP-Z]{7}$/;

/** A payload is one compressed card; an honest one is a few kilobytes. */
export const MAX_SESSION_ID_LENGTH = 160;
export const MAX_SESSION_PAYLOAD_LENGTH = 512 * 1024;

const ROOM_PHASES: readonly RoomPlaybackPhase[] = [
  "idle",
  "playing",
  "paused",
  "complete",
  "waiting",
  "terminated",
];

/** The client sent something the API does not accept. */
export class InvalidRoomRequestError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "InvalidRoomRequestError";
  }
}

export function isRoomId(value: string): boolean {
  return ROOM_ID_PATTERN.test(value);
}

function randomString(length: number, alphabet = ROOM_ALPHABET): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function fitsLimit(value: unknown, maximumLength: number): value is string {
  return typeof value === "string" && value.length <= maximumLength;
}

export async function createRoom(
  sessionId: string,
  remainingSeconds: number,
  sessionPayload: string,
): Promise<CreatedRoom> {
  if (!fitsLimit(sessionId, MAX_SESSION_ID_LENGTH)) {
    throw new InvalidRoomRequestError("invalid_session_id");
  }
  if (!isFiniteNumber(remainingSeconds)) {
    throw new InvalidRoomRequestError("invalid_request");
  }
  if (!fitsLimit(sessionPayload, MAX_SESSION_PAYLOAD_LENGTH)) {
    throw new InvalidRoomRequestError("payload_too_large");
  }

  const store = roomStore();
  let roomId = randomString(ROOM_ID_LENGTH);
  while (await store.get(roomId)) roomId = randomString(ROOM_ID_LENGTH);

  const hostToken = randomString(32, `${ROOM_ALPHABET.toLowerCase()}${ROOM_ALPHABET}`);
  const now = new Date();
  const room: StoredRoom = {
    roomId,
    sessionId,
    sessionPayload,
    hostTokenHash: await sha256(hostToken),
    stepIndex: 0,
    remainingSeconds: Math.max(0, remainingSeconds),
    phase: "idle",
    beatIndex: 0,
    squareBeat: 0,
    beatAnchorAt: null,
    hostSeenAt: now.toISOString(),
    revision: 1,
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + roomTtlSeconds() * 1000).toISOString(),
  };
  await store.set(room);
  return { room: publicRoomState(room), hostToken, storage: store.kind };
}

export async function updateRoom(
  roomId: string,
  hostToken: string,
  patch: RoomStatePatch,
): Promise<StoredRoom | null | "forbidden"> {
  const store = roomStore();
  const current = await store.get(roomId);
  if (!current) return null;
  if ((await sha256(hostToken)) !== current.hostTokenHash) return "forbidden";

  // The body is JSON from the network: every field is checked again here,
  // because a non-finite number would reach the followers as null.
  const phase = ROOM_PHASES.includes(patch.phase as RoomPlaybackPhase)
    ? patch.phase
    : undefined;
  const hasBeatAnchor =
    isFiniteNumber(patch.beatIndex) || isFiniteNumber(patch.squareBeat);
  const requestedLeadMs = isFiniteNumber(patch.startLeadMs)
    ? patch.startLeadMs
    : null;
  const startLeadMs =
    requestedLeadMs === null
      ? 0
      : Math.min(3_000, Math.max(0, Math.round(requestedLeadMs)));
  const requestedBeatAnchorAtMs = isFiniteNumber(patch.beatAnchorAtMs)
    ? Math.round(patch.beatAnchorAtMs)
    : null;
  // The anchor marks a musical moment: a start, a resume or a theme handoff.
  // A plain snapshot such as a pause keeps it, or followers would count the
  // pause as playing time once the host returns to the room.
  const setsBeatAnchor =
    hasBeatAnchor &&
    (requestedBeatAnchorAtMs !== null ||
      requestedLeadMs !== null ||
      phase === "playing");
  const now = new Date();
  const beatAnchorAtMs =
    requestedBeatAnchorAtMs === null
      ? now.getTime() + startLeadMs
      : Math.min(
          now.getTime() + 3_000,
          Math.max(now.getTime() - 5_000, requestedBeatAnchorAtMs),
        );
  const next: StoredRoom = {
    ...current,
    ...(fitsLimit(patch.sessionId, MAX_SESSION_ID_LENGTH)
      ? { sessionId: patch.sessionId }
      : {}),
    ...(fitsLimit(patch.sessionPayload, MAX_SESSION_PAYLOAD_LENGTH)
      ? { sessionPayload: patch.sessionPayload }
      : {}),
    ...(isFiniteNumber(patch.stepIndex)
      ? { stepIndex: Math.max(0, Math.floor(patch.stepIndex)) }
      : {}),
    ...(isFiniteNumber(patch.remainingSeconds)
      ? { remainingSeconds: Math.max(0, patch.remainingSeconds) }
      : {}),
    ...(phase ? { phase } : {}),
    ...(isFiniteNumber(patch.beatIndex)
      ? { beatIndex: Math.max(0, Math.floor(patch.beatIndex)) }
      : {}),
    ...(isFiniteNumber(patch.squareBeat)
      ? { squareBeat: Math.max(0, Math.floor(patch.squareBeat)) }
      : {}),
    ...(setsBeatAnchor
      ? { beatAnchorAt: new Date(beatAnchorAtMs).toISOString() }
      : {}),
    hostSeenAt: now.toISOString(),
    revision: current.revision + 1,
    updatedAt: now.toISOString(),
    expiresAt: new Date(
      now.getTime() + (phase === "terminated" ? 60 : roomTtlSeconds()) * 1000,
    ).toISOString(),
  };
  await store.set(next);
  return next;
}
