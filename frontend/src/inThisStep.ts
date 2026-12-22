import type { Ingredient } from "./api";

/** The words of some text, lowercased, as the step and the keys are compared. */
const words = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * A word and the plurals it may be written as: onion, onions; dish, dishes;
 * leaf, leaves; knife, knives; berry, berries.
 */
function forms(word: string): string[] {
  const all = [word, `${word}s`, `${word}es`];
  if (word.endsWith("f")) all.push(`${word.slice(0, -1)}ves`);
  if (word.endsWith("fe")) all.push(`${word.slice(0, -2)}ves`);
  if (/[^aeiou]y$/.test(word)) all.push(`${word.slice(0, -1)}ies`);
  return all;
}

/**
 * Where `phrase` appears in `text` as whole words, its last word allowing a
 * plural, and none of its words already taken by another line: the index of
 * each place it starts.
 */
function places(text: string[], phrase: string[], taken: boolean[]): number[] {
  const last = new Set(forms(phrase[phrase.length - 1]));
  const head = phrase.slice(0, -1);
  const found: number[] = [];
  for (let i = 0; i + phrase.length <= text.length; i++) {
    if (taken.slice(i, i + phrase.length).some(Boolean)) continue;
    if (head.every((w, k) => text[i + k] === w) && last.has(text[i + head.length])) found.push(i);
  }
  return found;
}

/**
 * The words of a line's key. The server's key is the cleaned name, singular,
 * with a dash between its words ("93-lean-ground-turkey"); a line read back
 * has one, and a line without one is matched by its own name.
 */
const keyWords = (line: Ingredient) =>
  (line.key ? line.key.split("-") : words(line.name)).filter(Boolean);

/** A last word shorter than this is too common to find a line by alone ("oil"). */
const SHORTEST_HEAD = 4;

/**
 * The lines a step names, in the recipe's order.
 *
 * A line is named when its whole key is in the step, or, for a key of two
 * words or more, its last word is ("add your turkey" names the ground
 * turkey). A word a whole key uses names that line only, the longest keys
 * claiming theirs first: "the garlic powder" is the garlic powder, not the
 * fresh garlic, and "the lemon juice" is not the lime juice too. The step's
 * text is only read, never changed (ADR 10).
 */
export function inThisStep(step: string, lines: Ingredient[]): Ingredient[] {
  const text = words(step);
  const taken = text.map(() => false);
  const named = new Set<Ingredient>();
  const take = (line: Ingredient, phrase: string[]) => {
    const found = places(text, phrase, taken);
    for (const i of found) for (let k = 0; k < phrase.length; k++) taken[i + k] = true;
    if (found.length > 0) named.add(line);
  };

  const keyed = lines
    .map((line) => ({ line, key: keyWords(line) }))
    .filter(({ key }) => key.length > 0)
    .sort((a, b) => b.key.length - a.key.length);
  for (const { line, key } of keyed) take(line, key);
  // A last word left over can stand for more than one line: "the sauce" with
  // both soy sauce and fish sauce in the recipe is likely both, mixed.
  for (const { line, key } of keyed) {
    const last = key[key.length - 1];
    if (named.has(line) || key.length < 2 || last.length < SHORTEST_HEAD) continue;
    if (places(text, [last], taken).length > 0) named.add(line);
  }
  return lines.filter((line) => named.has(line));
}
