import { inflateSync } from "node:zlib";

import { expect, it, vi } from "vitest";

import {
  AGENT_REVIEW_SYNC,
  shouldCheck,
} from "@/hooks/agent-reviews/use-agent-reviews";
import { encodeIndexedPng } from "@/lib/output/indexed-png";
import { fitImages } from "@/lib/output/page-images";
import {
  AgentReviewStore,
  awaitsAnswer,
} from "@/stores/agent-reviews/agent-review-store";
import { AGENT_REVIEW_LIMITS } from "@/types-and-constants/agent-review";

it("keeps configured colors exact and blends the rest", () => {
  // White, a configured red, its text edge, and an unconfigured blue.
  const colors = ["#FFFFFF", "#4D0000", "#A57F7F", "#0000F0", "#4D0000"];
  const pixels = Uint8Array.from(
    colors.flatMap((hex) => [...Buffer.from(hex.slice(1), "hex"), 255]),
  );
  for (const [size, depth] of [
    [16, 4],
    [8, 4],
    [4, 2],
  ] as const) {
    const png = Buffer.from(
      encodeIndexedPng(pixels, 5, 1, ["#4D0000", "#123456"], size),
    );
    expect(png.subarray(0, 8).toString("latin1")).toBe("\x89PNG\r\n\x1a\n");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([5, 1]);
    expect([...png.subarray(24, 26)]).toEqual([depth, 3]);
    const plte = png.readUInt32BE(33);
    expect(png.subarray(37, 41).toString()).toBe("PLTE");
    expect(plte / 3).toBeLessThanOrEqual(size);
    const at = 41 + plte + 4;
    expect(png.subarray(at + 4, at + 8).toString()).toBe("IDAT");
    const row = inflateSync(
      png.subarray(at + 8, at + 8 + png.readUInt32BE(at)),
    );
    const printed = colors.map((_, x) => {
      const bit = x * depth;
      const index =
        (row[1 + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      const entry = 41 + index * 3;
      return `#${png
        .subarray(entry, entry + 3)
        .toString("hex")
        .toUpperCase()}`;
    });
    expect([printed[0], printed[1], printed[4]]).toEqual([
      "#FFFFFF",
      "#4D0000",
      "#4D0000",
    ]);
    // The edge stays between the text and the paper.
    expect(["#FFFFFF", "#4D0000"]).not.toContain(printed[2]);
    expect(png.subarray(-8).toString("hex")).toBe("49454e44ae426082");
  }
});

it("drops tested layouts first, then closer views, and never a saved page", () => {
  const image = (kind: "page" | "top" | "bottom", page: number) => ({
    kind,
    page,
    bytes: new Uint8Array(10),
  });
  const test = (testId: string, page: number) => ({
    kind: "preview" as const,
    testId,
    page,
    bytes: new Uint8Array(10),
  });
  const images = [
    image("page", 1),
    image("top", 1),
    image("bottom", 1),
    test("dates-1", 1),
    test("spacing-1", 1),
    test("spacing-1", 2),
  ];
  const kept = (limit: number) =>
    fitImages(images, limit).map((item) =>
      item.kind === "preview" ? item.testId : item.kind,
    );
  expect(kept(60)).toHaveLength(6);
  expect(kept(59)).toEqual(["page", "top", "bottom", "dates-1"]);
  expect(kept(39)).toEqual(["page", "top", "bottom"]);
  expect(kept(29)).toEqual(["page"]);
  expect(kept(5)).toEqual(["page"]);
});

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
        images: [
          {
            kind: "page",
            page: 1,
            bytes: new Uint8Array(AGENT_REVIEW_LIMITS.packageBytes),
          },
        ],
      },
    })),
  ).rejects.toMatchObject({ code: "payload_too_large" });
  expect(fetch).not.toHaveBeenCalled();
});
