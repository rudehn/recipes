/**
 * `useLoad` for data that belongs to something: a day, a recipe.
 *
 * `useLoad` keeps its last answer, or its last failure, up while the next one
 * is asked for, which is right for a reload and wrong when what is asked about
 * has changed: last week's plan is not this week's, and nor is its failure.
 * Here both belong to the key they were asked for, and a key with neither yet
 * is loading, from the first render that has it.
 */

import { useCallback } from "react";

import { useLoad, type Load, type LoadOptions } from "./useLoad";

/** `load` must keep its identity between renders, or it is asked again on each one. */
export function useLoadFor<K, T>(
  key: K,
  load: (key: K) => Promise<T>,
  options?: LoadOptions,
): Pick<Load<T>, "data" | "error" | "loading" | "reload"> {
  const ask = useCallback(async () => ({ key, answer: await load(key) }), [key, load]);
  const { data, error, loading, settledBy, reload } = useLoad(ask, options);
  const settled = settledBy === ask;
  return {
    data: data && data.key === key ? data.answer : null,
    error: settled ? error : null,
    loading: loading || !settled,
    reload,
  };
}
