import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { type Releases, useReleases } from "@/hooks/releases/use-releases";
import type { AccountSession } from "@/stores/account/session";
import type { ReleaseList } from "@/types-and-constants/releases";

afterEach(() => vi.restoreAllMocks());

const list: ReleaseList = {
  links: [],
  shares: [],
  reviewLinks: [],
  usage: { links: 0, bytes: 0, shares: 0 },
};

it("keeps release requests working after Strict Mode remounts the owner", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_input, init) => {
      // Like the browser, an aborted signal fails the request before it is sent.
      init?.signal?.throwIfAborted();
      return Response.json(list);
    });
  const session = {
    kind: "authenticated",
    user: { id: "user" },
    sessionId: "session",
  } as unknown as AccountSession;
  let releases: Releases | null = null;
  function Owner() {
    releases = useReleases({ session });
    return null;
  }
  await render(
    <StrictMode>
      <Owner />
    </StrictMode>,
  );
  await expect.poll(() => releases?.state.list).toEqual(list);
  // A later request after the remount reaches the server.
  fetch.mockClear();
  await releases!.store.load();
  expect(fetch).toHaveBeenCalledTimes(1);
});
