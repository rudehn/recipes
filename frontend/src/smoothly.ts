/**
 * How a scroll started from code moves: smoothly, or straight there for someone
 * whose device asks for less motion. A stylesheet's reduced-motion rules do not
 * reach a scroll that names its own behavior, so every one that would pass
 * "smooth" asks here instead.
 */
export function smoothly(): ScrollBehavior {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
