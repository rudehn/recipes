import { afterEach, describe, expect, it, vi } from "vitest";

import { newSendId } from "./sendId";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe("newSendId", () => {
  it("uses the browser's own when it has one", () => {
    vi.stubGlobal("crypto", { randomUUID: () => "11111111-2222-4333-8444-555555555555" });
    expect(newSendId()).toBe("11111111-2222-4333-8444-555555555555");
  });

  it("still makes a version 4 id where randomUUID is missing, as over plain http on a LAN", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.forEach((_, i) => (bytes[i] = 255 - i));
        return bytes;
      },
    });
    expect(newSendId()).toMatch(UUID);
  });

  it("makes a different id each time", () => {
    expect(newSendId()).not.toBe(newSendId());
  });
});
