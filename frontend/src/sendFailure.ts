/**
 * What went wrong with a send, and whether the shopper can be told that nothing
 * was sent.
 *
 * Only an answer that says no is definite: 409 (no account connected), 502
 * (Kroger could not be reached, so the send was taken back) and the 4xx that
 * refuse a request before it is acted on. A 502 is ours only when it carries
 * the API's own JSON `detail`: a proxy in front of the server says 502 too,
 * with no word from the app, and says nothing about whether it got the
 * request. A dropped connection between the
 * browser and our own server says nothing about whether the server got the
 * request, and neither does a 500 or a proxy's timeout, so "Nothing was sent"
 * would be a guess; the page says it could not confirm, and reloads what it
 * knows.
 */

import { ApiError } from "./api";
import { errorMessage } from "./useLoad";

const DEFINITE = new Set([400, 404, 409, 422, 502]);

export interface SendFailure {
  message: string;
  /** Nothing was sent: the server said no. */
  definite: boolean;
}

/**
 * `retry` finishes the unconfirmed message: what pressing Send again does,
 * which differs where the send is stored under an id and where it is not.
 */
export function sendFailure(cause: unknown, retry: string): SendFailure {
  if (cause instanceof ApiError && DEFINITE.has(cause.status) && (cause.status !== 502 || cause.detailed)) {
    return {
      message: `${errorMessage(cause, "Could not reach Kroger.").replace(/\.?$/, ".")} Nothing was sent to your Kroger cart.`,
      definite: true,
    };
  }
  return {
    message: `Whether this was sent could not be confirmed: the answer did not come back. ${retry}`,
    definite: false,
  };
}
