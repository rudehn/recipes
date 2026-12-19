/**
 * `useLoad` for data that belongs to something: a day, a recipe.
 *
 * `useLoad` keeps its last answer, or its last failure, up while the next one
 * is asked for, which is right for a reload and wrong when what is asked about
 * has changed: last week's plan is not this week's, and nor is its failure.
 * Here both belong to the key they were asked for, and a key with neither yet
 * is loading, from the first render that has it.
 */

import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, SetStateAction } from "react";

import { useLoad, type Load, type LoadOptions } from "./useLoad";

/** `load` must keep its identity between renders, or it is asked again on each one. */
export function useLoadFor<K, T>(
  key: K,
  load: (key: K) => Promise<T>,
  options?: LoadOptions,
): Pick<Load<T>, "data" | "error" | "loading" | "reload" | "setData"> {
  const ask = useCallback(async () => ({ key, answer: await load(key) }), [key, load]);
  const { data, setData: setKeyed, error, loading, settledBy, reload } = useLoad(ask, options);
  const settled = settledBy === ask;

  // A write can answer after what is asked about has changed, and what it has
  // to say is then about something no longer on screen.
  const shown = useRef(key);
  useEffect(() => {
    shown.current = key;
  });
  const setData = useCallback<Dispatch<SetStateAction<T | null>>>(
    (update) => {
      if (shown.current !== key) return;
      setKeyed((prev) => {
        const held = prev && prev.key === key ? prev.answer : null;
        const answer =
          typeof update === "function" ? (update as (held: T | null) => T | null)(held) : update;
        return answer === null ? null : { key, answer: answer as Awaited<T> };
      });
    },
    [key, setKeyed],
  );
  return {
    data: data && data.key === key ? data.answer : null,
    error: settled ? error : null,
    loading: loading || !settled,
    reload,
    setData,
  };
}
