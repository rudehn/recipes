/** "7 of 8 ready", and the servings cooked for when there are any. */
export function readyLine(ready: number, total: number, servings: number | null): string {
  const line = `${ready} of ${total} ready`;
  return servings === null ? line : `${line} · serves ${servings}`;
}
