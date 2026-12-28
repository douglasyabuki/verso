import { inflateSync } from "node:zlib";

import { expect, it, vi } from "vitest";

import {
  AGENT_REVIEW_SYNC,
  shouldCheck,
} from "@/hooks/agent-reviews/use-agent-reviews";
import { encodeGrayPng } from "@/lib/output/gray-png";
import {
  AgentReviewStore,
  awaitsAnswer,
} from "@/stores/agent-reviews/agent-review-store";
import { AGENT_REVIEW_LIMITS } from "@/types-and-constants/agent-review";

it.each([
  { shades: 8, depth: 4, row: [0x0f, 0x69, 0xf0] },
  { shades: 4, depth: 2, row: [0b00_11_01_10, 0b11_00_00_00] },
] as const)(
  "encodes $shades evenly spread grays with a matching header",
  ({ shades, depth, row }) => {
    // Black, white, two middle grays, and white fill an odd-width row.
    const grays =
      shades === 8 ? [0, 255, 0x77, 0x92, 255] : [0, 255, 85, 170, 255];
    const pixels = Uint8Array.from(
      grays.flatMap((gray) => [gray, gray, gray, 255]),
    );
    const png = Buffer.from(encodeGrayPng(pixels, 5, 1, shades));
    expect(png.subarray(0, 8).toString("latin1")).toBe("\x89PNG\r\n\x1a\n");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([5, 1]);
    expect([...png.subarray(24, 26)]).toEqual([depth, 0]);
    const size = png.readUInt32BE(33);
    expect(png.subarray(37, 41).toString()).toBe("IDAT");
    expect([...inflateSync(png.subarray(41, 41 + size))]).toEqual([0, ...row]);
    expect(png.subarray(-8).toString("hex")).toBe("49454e44ae426082");
  },
);

it("keeps one page image below the agents' per-image text limit", () => {
  expect(Math.ceil(AGENT_REVIEW_LIMITS.pageBytes / 3) * 4).toBeLessThan(
    100_000,
  );
});

it("checks for suggestions only while the tab is visible and a review can be answered", () => {
  const timer = {
    reason: "timer",
    visible: true,
    waiting: true,
    sinceCheck: AGENT_REVIEW_SYNC.waitingMs,
    sinceInput: 0,
  } as const;
  expect(shouldCheck(timer)).toBe(true);
  expect(shouldCheck({ ...timer, visible: false })).toBe(false);
  expect(shouldCheck({ ...timer, waiting: false })).toBe(false);
  expect(shouldCheck({ ...timer, sinceInput: AGENT_REVIEW_SYNC.idleMs })).toBe(
    false,
  );
  const focus = { ...timer, reason: "focus", sinceCheck: 5_000 } as const;
  expect(shouldCheck(focus)).toBe(true);
  expect(shouldCheck({ ...focus, sinceCheck: 4_999 })).toBe(false);
  expect(shouldCheck({ ...focus, waiting: false })).toBe(false);
  expect(shouldCheck({ ...focus, waiting: false, sinceCheck: 60_000 })).toBe(
    true,
  );
});

it("expects an answer until expiry, and corrections for ten minutes after one", () => {
  const review = { expiresAt: "2026-12-28T12:00:00.000Z", proposal: null };
  const answered = {
    ...review,
    proposal: { receivedAt: "2026-12-28T10:00:00.000Z" },
  };
  const at = (time: string, value: object) =>
    awaitsAnswer(value as never, Date.parse(`2026-12-28T${time}Z`));
  expect(at("11:59:59", review)).toBe(true);
  expect(at("12:00:00", review)).toBe(false);
  expect(at("10:09:59", answered)).toBe(true);
  expect(at("10:10:00", answered)).toBe(false);
});

const scope = {
  appId: "app",
  collectionId: "collection",
  workspaceId: "workspace",
  generation: 1,
  revision: 1,
  resumeId: "resume",
  goal: { kind: "none" as const },
};

it("retries an unanswered send unchanged and prepares a refused one again", async () => {
  const answers = [
    () => Promise.reject(new TypeError("network")),
    async () =>
      Response.json({ code: "conflict", message: "Changed." }, { status: 409 }),
    async () =>
      Response.json({
        connections: { connectorUrl: null, apps: [], reviews: [] },
        sentId: "sent",
        replayed: false,
      }),
  ];
  const operations: string[] = [];
  let ids = 0;
  const store = new AgentReviewStore(
    { sessionId: "session" },
    {
      createId: () => `operation${++ids}`,
      fetch: (_, init) => {
        const metadata = (init!.body as FormData).get("metadata") as string;
        operations.push(JSON.parse(metadata).operationId);
        return answers.shift()!();
      },
    },
  );
  const prepare = vi.fn(async () => ({ scope, review: "{}", pdf: null }));
  await expect(store.send("key", prepare)).rejects.toMatchObject({
    code: "offline",
  });
  await expect(store.send("key", prepare)).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(store.send("key", prepare)).resolves.toMatchObject({
    sentId: "sent",
  });
  expect(operations).toEqual(["operation1", "operation1", "operation2"]);
  expect(prepare).toHaveBeenCalledTimes(2);
});

it("refuses a package above the limit before sending it", async () => {
  const fetch = vi.fn();
  const store = new AgentReviewStore({ sessionId: "session" }, { fetch });
  await expect(
    store.send("key", async () => ({
      scope,
      review: "{}",
      pdf: {
        fingerprint: "f",
        pages: [new Uint8Array(AGENT_REVIEW_LIMITS.packageBytes)],
      },
    })),
  ).rejects.toMatchObject({ code: "payload_too_large" });
  expect(fetch).not.toHaveBeenCalled();
});
