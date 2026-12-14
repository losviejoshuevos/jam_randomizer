import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as createRoomRoute } from "@/app/api/rooms/route";
import {
  GET as getStateRoute,
  POST as postStateRoute,
} from "@/app/api/rooms/[roomId]/state/route";
import { GET as getEventsRoute } from "@/app/api/rooms/[roomId]/events/route";
import {
  createRoom,
  InvalidRoomRequestError,
  isRoomId,
  MAX_SESSION_PAYLOAD_LENGTH,
  updateRoom,
} from "@/lib/realtime/room-service";
import { resetRoomStoreForTests } from "@/lib/realtime/room-store";
import {
  acquireConnectionSlot,
  resetRateLimitsForTests,
  releaseConnectionSlot,
  takeRateLimitToken,
  CREATE_ROOM_LIMIT,
} from "@/lib/realtime/rate-limit";
import {
  measureServerClock,
  publishRoomState,
  subscribeToRoom,
} from "@/lib/realtime/room-client";
import type { PublicRoomState } from "@/lib/realtime/room-types";

const ROOM_OPTIONS = {
  headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.7" },
};

function roomRequest(path: string, body?: unknown, init?: RequestInit) {
  return new Request(`http://localhost${path}`, {
    ...ROOM_OPTIONS,
    ...init,
    method: body === undefined ? "GET" : "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("temporary room service: anchor and input hygiene", () => {
  beforeEach(() => {
    resetRoomStoreForTests();
    resetRateLimitsForTests();
  });

  it("keeps the grid anchor through a pause and sets a new one on a resume", async () => {
    const created = await createRoom("session-one", 120, "payload-one");
    const { roomId } = created.room;
    const { hostToken } = created;

    const playing = await updateRoom(roomId, hostToken, {
      phase: "playing",
      stepIndex: 0,
      remainingSeconds: 120,
      beatIndex: 0,
      squareBeat: 0,
      startLeadMs: 1_500,
    });
    const anchor = playing !== "forbidden" && playing ? playing.beatAnchorAt : null;
    expect(anchor).not.toBeNull();

    // The pause snapshot carries beat fields but must not become the anchor:
    // the host stores the time left at the pause and subtracts nothing else.
    const paused = await updateRoom(roomId, hostToken, {
      phase: "paused",
      stepIndex: 0,
      remainingSeconds: 61,
      beatIndex: 2,
      squareBeat: 6,
    });
    expect(paused).toMatchObject({
      phase: "paused",
      remainingSeconds: 61,
      beatIndex: 2,
      squareBeat: 6,
      beatAnchorAt: anchor,
      revision: 3,
    });

    const heartbeat = await updateRoom(roomId, hostToken, { heartbeat: true });
    expect(heartbeat).toMatchObject({ beatAnchorAt: anchor, revision: 4 });

    const resumed = await updateRoom(roomId, hostToken, {
      phase: "playing",
      stepIndex: 0,
      remainingSeconds: 61,
      beatIndex: 3,
      squareBeat: 7,
      startLeadMs: 1_000,
    });
    expect(resumed).not.toMatchObject({ beatAnchorAt: anchor });
  });

  it("anchors a playing handoff even when the host clock was not synchronized", async () => {
    const created = await createRoom("session-one", 120, "payload-one");
    const before = Date.now();
    const handoff = await updateRoom(created.room.roomId, created.hostToken, {
      phase: "playing",
      stepIndex: 1,
      remainingSeconds: 90,
      beatIndex: 0,
      squareBeat: 0,
    });
    const anchorAt = handoff && handoff !== "forbidden" ? Date.parse(handoff.beatAnchorAt ?? "") : 0;
    expect(anchorAt).toBeGreaterThanOrEqual(before);
    expect(anchorAt).toBeLessThanOrEqual(Date.now());
  });

  it("ignores unknown phases, non-finite numbers and oversized fields", async () => {
    const created = await createRoom("session-one", 120, "payload-one");
    const updated = await updateRoom(created.room.roomId, created.hostToken, {
      phase: "DROP TABLE rooms" as never,
      stepIndex: Number.NaN,
      remainingSeconds: Number.POSITIVE_INFINITY,
      beatIndex: 1.9,
      squareBeat: -3,
      sessionId: "x".repeat(200),
      sessionPayload: "y".repeat(MAX_SESSION_PAYLOAD_LENGTH + 1),
    });

    expect(updated).toMatchObject({
      phase: "idle",
      stepIndex: 0,
      remainingSeconds: 120,
      beatIndex: 1,
      squareBeat: 0,
      sessionId: "session-one",
      sessionPayload: "payload-one",
      beatAnchorAt: null,
    });
  });

  it("refuses oversized session data when creating a room", async () => {
    await expect(
      createRoom("s".repeat(200), 120, "payload"),
    ).rejects.toBeInstanceOf(InvalidRoomRequestError);
    await expect(
      createRoom("session", Number.NaN, "payload"),
    ).rejects.toBeInstanceOf(InvalidRoomRequestError);
    await expect(
      createRoom("session", 120, "p".repeat(MAX_SESSION_PAYLOAD_LENGTH + 1)),
    ).rejects.toMatchObject({ code: "payload_too_large" });
    expect(isRoomId("ABCDEFG")).toBe(true);
    expect(isRoomId("abc-defg")).toBe(false);
    expect(isRoomId("../../etc/passwd")).toBe(false);
  });
});

describe("per-process request limits", () => {
  beforeEach(() => resetRateLimitsForTests());

  it("spends a fixed allowance per window and then starts over", () => {
    const now = 1_700_000_000_000;
    expect(takeRateLimitToken("create", 2, now)).toBe(true);
    expect(takeRateLimitToken("create", 2, now + 1)).toBe(true);
    expect(takeRateLimitToken("create", 2, now + 2)).toBe(false);
    expect(takeRateLimitToken("create", 2, now + 2)).toBe(false);
    expect(takeRateLimitToken("create", 2, now + 10 * 60 * 1_000)).toBe(true);
    // Another address has its own allowance.
    expect(takeRateLimitToken("create:other", 2, now + 2)).toBe(true);
  });

  it("counts open streams and gives the slot back when the stream closes", () => {
    expect(acquireConnectionSlot("ip", 2)).toBe(true);
    expect(acquireConnectionSlot("ip", 2)).toBe(true);
    expect(acquireConnectionSlot("ip", 2)).toBe(false);
    releaseConnectionSlot("ip");
    expect(acquireConnectionSlot("ip", 2)).toBe(true);
    releaseConnectionSlot("ip");
    releaseConnectionSlot("ip");
    expect(acquireConnectionSlot("ip", 2)).toBe(true);
  });
});

describe("room API routes", () => {
  beforeEach(() => {
    resetRoomStoreForTests();
    resetRateLimitsForTests();
    delete process.env.LIVE_ROOMS_ENABLED;
    delete process.env.NEXT_PUBLIC_LIVE_ROOMS_ENABLED;
  });

  afterEach(() => resetRoomStoreForTests());

  it("creates a room and hides the host secret behind the token check", async () => {
    const response = await createRoomRoute(
      roomRequest("/api/rooms", {
        sessionId: "session-one",
        remainingSeconds: 120,
        sessionPayload: "payload-one",
      }),
    );
    expect(response.status).toBe(201);
    const created = (await response.json()) as {
      room: PublicRoomState;
      hostToken: string;
    };
    expect(isRoomId(created.room.roomId)).toBe(true);
    expect(created.room).not.toHaveProperty("hostTokenHash");

    const statePath = `/api/rooms/${created.room.roomId}/state`;
    const anonymous = await postStateRoute(
      roomRequest(statePath, { phase: "playing" }),
      { params: Promise.resolve({ roomId: created.room.roomId }) },
    );
    expect(anonymous.status).toBe(401);

    const reader = await getStateRoute(
      roomRequest(statePath),
      { params: Promise.resolve({ roomId: created.room.roomId }) },
    );
    expect(reader.status).toBe(200);
    expect(reader.headers.get("cache-control")).toBe("no-store");
    expect(await reader.json()).not.toHaveProperty("hostTokenHash");

    const host = await postStateRoute(
      roomRequest(statePath, { phase: "paused", beatIndex: 1, squareBeat: 5 }, {
        headers: {
          ...ROOM_OPTIONS.headers,
          Authorization: `Bearer ${created.hostToken}`,
        },
      }),
      { params: Promise.resolve({ roomId: created.room.roomId }) },
    );
    expect(host.status).toBe(200);
    expect(host.headers.get("cache-control")).toBe("no-store");
    expect(await host.json()).toMatchObject({ phase: "paused" });
  });

  it("rejects malformed, oversized and flooded room creation", async () => {
    const invalid = await createRoomRoute(
      roomRequest("/api/rooms", { sessionId: "session" }),
    );
    expect(invalid.status).toBe(400);

    const hugePayload = "p".repeat(MAX_SESSION_PAYLOAD_LENGTH + 1);
    const declared = await createRoomRoute(
      roomRequest(
        "/api/rooms",
        { sessionId: "s", remainingSeconds: 1, sessionPayload: hugePayload },
        { headers: { ...ROOM_OPTIONS.headers, "content-length": String(hugePayload.length * 2) } },
      ),
    );
    expect(declared.status).toBe(413);

    let lastStatus = 201;
    for (let index = 0; index < CREATE_ROOM_LIMIT + 1; index += 1) {
      const response = await createRoomRoute(
        roomRequest("/api/rooms", {
          sessionId: "s",
          remainingSeconds: 1,
          sessionPayload: "p",
        }),
      );
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });

  it("does not touch the store for a malformed room id", async () => {
    const context = { params: Promise.resolve({ roomId: "not%20a%20room" }) };
    const read = await getStateRoute(roomRequest("/api/rooms/x/state"), context);
    expect(read.status).toBe(404);
    const written = await postStateRoute(
      roomRequest("/api/rooms/x/state", { phase: "playing" }, {
        headers: { ...ROOM_OPTIONS.headers, Authorization: "Bearer token" },
      }),
      context,
    );
    expect(written.status).toBe(404);
    const events = await getEventsRoute(
      new Request("http://localhost/api/rooms/x/events", {
        signal: new AbortController().signal,
        headers: ROOM_OPTIONS.headers,
      }),
      context,
    );
    expect(events.status).toBe(404);
  });

  it("frees the stream slot when a follower disconnects", async () => {
    const created = await createRoom("session-one", 120, "payload-one");
    const open = async () => {
      const abortController = new AbortController();
      const response = await getEventsRoute(
        new Request("http://localhost/api/rooms/x/events", {
          signal: abortController.signal,
          headers: { ...ROOM_OPTIONS.headers, "x-forwarded-for": "198.51.100.9" },
        }),
        { params: Promise.resolve({ roomId: created.room.roomId }) },
      );
      return { response, abortController };
    };

    const first = await open();
    expect(first.response.status).toBe(200);
    const reader = first.response.body!.getReader();
    await reader.read();
    first.abortController.abort();
    await reader.cancel().catch(() => undefined);

    // The address may open its full allowance again after the disconnect.
    for (let index = 0; index < 60; index += 1) {
      const stream = await open();
      expect(stream.response.status).toBe(200);
    }
    const extra = await open();
    expect(extra.response.status).toBe(429);
  }, 15_000);
});

describe("host room client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends host updates one at a time per room", async () => {
    const fetchMock = vi.fn<
      () => Promise<Response>
    >();
    vi.stubGlobal("fetch", fetchMock);
    let releaseFirst!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => { releaseFirst = resolve; }),
    );
    fetchMock.mockImplementationOnce(async () => Response.json({ revision: 2 }));

    const first = publishRoomState("ROOM0001", "token", { phase: "playing" });
    const second = publishRoomState("ROOM0001", "token", { heartbeat: true });
    // The second request waits: two parallel writes would publish one revision twice.
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    releaseFirst(Response.json({ revision: 1 }));
    await expect(first).resolves.toMatchObject({ revision: 1 });
    await expect(second).resolves.toMatchObject({ revision: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, secondInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(String(secondInit.body))).toEqual({ heartbeat: true });
  });

  it("keeps the queue moving after a failed request", async () => {
    const fetchMock = vi.fn<() => Promise<Response>>();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementationOnce(async () => new Response("no", { status: 500 }));
    fetchMock.mockImplementationOnce(async () => Response.json({ revision: 3 }));

    const failed = publishRoomState("ROOM0002", "token", { phase: "playing" });
    const next = publishRoomState("ROOM0002", "token", { phase: "paused" });
    await expect(failed).rejects.toThrow("room_request_failed:500");
    await expect(next).resolves.toMatchObject({ revision: 3 });
  });

  it("synchronizes the server clock when a sample is lost", async () => {
    const fetchMock = vi.fn<() => Promise<Response>>();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementationOnce(async () => { throw new TypeError("offline"); });
    let serverTimeMs = 10_000;
    fetchMock.mockImplementation(async () => {
      // The device clock runs 250 ms ahead of the server.
      serverTimeMs += 100;
      return Response.json({ serverTimeMs });
    });

    const clock = await measureServerClock(3);
    expect(clock.roundTripMs).toBeGreaterThanOrEqual(0);
    expect(clock.offsetMs).toBeLessThan(0);

    fetchMock.mockImplementation(async () => { throw new TypeError("offline"); });
    await expect(measureServerClock(2)).rejects.toThrow("room_clock_unavailable");
  });

  it("survives an unreadable event frame", () => {
    const listeners = new Map<string, (event: { data: string }) => void>();
    const source = {
      onopen: null,
      onerror: null,
      addEventListener: (type: string, listener: (event: { data: string }) => void) => {
        listeners.set(type, listener);
      },
      close: vi.fn(),
    };
    vi.stubGlobal(
      "EventSource",
      class {
        onopen: null = null;
        onerror: null = null;
        addEventListener(type: string, listener: (event: { data: string }) => void) {
          listeners.set(type, listener);
        }
        close = source.close;
      },
    );
    const received: PublicRoomState[] = [];
    subscribeToRoom(
      "ROOM0003",
      (state) => received.push(state),
      () => undefined,
    );

    expect(() => listeners.get("state")?.({ data: "{not json" })).not.toThrow();
    listeners.get("state")?.({ data: JSON.stringify({ roomId: "ROOM0003" }) });
    expect(received).toEqual([{ roomId: "ROOM0003" }]);
  });
});
