import { describe, expect, it } from "vitest";

import { ApiError, NetworkError } from "./api";
import { sendFailure } from "./sendFailure";

describe("sendFailure", () => {
  it.each([409, 502, 422])("is definite on a %i: the server answered and nothing was sent", (status) => {
    const failure = sendFailure(new ApiError(status, "Could not reach Kroger", true), "again");
    expect(failure.definite).toBe(true);
    expect(failure.message).toBe("Could not reach Kroger. Nothing was sent to your Kroger cart.");
  });

  it("is not definite on a 502 that is not the API's own, such as a proxy's", () => {
    const failure = sendFailure(new ApiError(502, "Bad Gateway"), "again");
    expect(failure.definite).toBe(false);
    expect(failure.message).not.toMatch(/nothing was sent/i);
  });

  it("is not definite when the connection to our own server dropped", () => {
    const failure = sendFailure(new NetworkError(new TypeError("Failed to fetch")), "again");
    expect(failure.definite).toBe(false);
    expect(failure.message).toMatch(/could not be confirmed/i);
    expect(failure.message).not.toMatch(/nothing was sent/i);
    expect(failure.message).toContain("again");
  });

  it("is not definite on an answer that does not say what happened", () => {
    const failure = sendFailure(new ApiError(500, "Internal Server Error"), "again");
    expect(failure.definite).toBe(false);
    expect(failure.message).not.toMatch(/nothing was sent/i);
  });
});
