import { NextResponse } from "next/server";
import {
  createRoom,
  InvalidRoomRequestError,
  MAX_SESSION_PAYLOAD_LENGTH,
  MAX_SESSION_ID_LENGTH,
} from "@/lib/realtime/room-service";
import { liveRoomsEnabled } from "@/lib/realtime/live-rooms-config";
import {
  clientAddress,
  CREATE_ROOM_LIMIT,
  takeRateLimitToken,
} from "@/lib/realtime/rate-limit";

export const runtime = "nodejs";

/** Checked before the body is read: a size test after parsing comes too late. */
const MAX_BODY_BYTES = MAX_SESSION_PAYLOAD_LENGTH * 2;

export async function POST(request: Request) {
  if (!liveRoomsEnabled()) {
    return NextResponse.json({ error: "live_rooms_disabled" }, { status: 503 });
  }
  if (
    !takeRateLimitToken(
      `rooms:create:${clientAddress(request)}`,
      CREATE_ROOM_LIMIT,
    )
  ) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  const body: unknown = await request.json().catch(() => null);
  const candidate = body as {
    sessionId?: unknown;
    remainingSeconds?: unknown;
    sessionPayload?: unknown;
  } | null;
  if (
    !candidate ||
    typeof candidate.sessionId !== "string" ||
    typeof candidate.remainingSeconds !== "number" ||
    typeof candidate.sessionPayload !== "string"
  ) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  if (
    candidate.sessionPayload.length > MAX_SESSION_PAYLOAD_LENGTH ||
    candidate.sessionId.length > MAX_SESSION_ID_LENGTH
  ) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }
  try {
    return NextResponse.json(
      await createRoom(
        candidate.sessionId,
        candidate.remainingSeconds,
        candidate.sessionPayload,
      ),
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof InvalidRoomRequestError) {
      return NextResponse.json(
        { error: error.code },
        { status: error.code === "payload_too_large" ? 413 : 400 },
      );
    }
    if (error instanceof Error && error.name === "RoomStoreConfigurationError") {
      return NextResponse.json({ error: "redis_not_configured" }, { status: 503 });
    }
    throw error;
  }
}
