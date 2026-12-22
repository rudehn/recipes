import type { Ingredient } from "./api";

/** The words of some text, lowercased, as the step and the keys are compared. */
const words = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** A word and the plurals it may be written as: onion, onions; dish, dishes. */
const forms = (word: string) => [word, `${word}s`, `${word}es`];

/** Whether `phrase` appears in `text` as whole words, its last word allowing a plural. */
function says(text: string[], phrase: string[]): boolean {
  const last = new Set(forms(phrase[phrase.length - 1]));
  const head = phrase.slice(0, -1);
  for (let i = 0; i + phrase.length <= text.length; i++) {
    if (head.every((w, k) => text[i + k] === w) && last.has(text[i + head.length])) return true;
  }
  return false;
}

/**
 * The words of a line's key. The server's key is the cleaned name, singular,
 * with a dash between its words ("93-lean-ground-turkey"); a line read back
 * has one, and a line without one is matched by its own name.
 */
const keyWords = (line: Ingredient) => (line.key ? line.key.split("-") : words(line.name));

/** A last word shorter than this is too common to find a line by alone ("oil"). */
const SHORTEST_HEAD = 4;

/**
 * The lines a step names, in the recipe's order: a line whose whole key is in
 * the step, or, for a key of two words or more, whose last word is ("add your
 * turkey" names the ground turkey). The step's text is only read, never
 * changed (ADR 10).
 */
export function inThisStep(step: string, lines: Ingredient[]): Ingredient[] {
  const text = words(step);
  return lines.filter((line) => {
    const key = keyWords(line).filter(Boolean);
    if (key.length === 0) return false;
    if (says(text, key)) return true;
    const last = key[key.length - 1];
    return key.length > 1 && last.length >= SHORTEST_HEAD && says(text, [last]);
  });
}
