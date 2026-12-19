/**
 * `useLoad` for data that belongs to something: a week, a recipe.
 *
 * `useLoad` keeps its last answer up while the next one is asked for, which is
 * right for a reload and wrong when what is asked about has changed: last
 * week's plan is not this week's. Here an answer is remembered with the key it
 * was asked for, and is nobody's once the key has moved on.
 */

import { useCallback } from "react";

import { useLoad, type Load } from "./useLoad";

/** `load` must keep its identity between renders, or it is asked again on each one. */
export function useLoadFor<K, T>(
  key: K,
  load: (key: K) => Promise<T>,
): Pick<Load<T>, "data" | "error" | "loading" | "reload"> {
  const { data, error, loading, reload } = useLoad(
    useCallback(async () => ({ key, answer: await load(key) }), [key, load]),
  );
  return { data: data && data.key === key ? data.answer : null, error, loading, reload };
}
