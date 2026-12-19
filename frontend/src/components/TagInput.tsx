import { Combobox } from "@rudehn/ui";
import { useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

/** The longest tag the server keeps. See RecipeIn.normalized_tags. */
const MAX_TAG_LENGTH = 50;

/** Enough to choose from at a glance; past this, another letter narrows it. */
const MAX_SUGGESTIONS = 8;

/**
 * A tag spelled the way the server stores it - trimmed and lowercased - so
 * the chip on screen is the tag that will be saved, and "Quick" typed beside
 * an existing "quick" is recognised as the same tag before it is sent.
 */
function normalizeTag(text: string): string {
  return text.trim().toLowerCase().slice(0, MAX_TAG_LENGTH);
}

/** The tags worth offering for `typed`: those starting with it, then those containing it. */
function suggest(typed: string, suggestions: readonly string[], chosen: readonly string[]) {
  const open = suggestions.filter((s) => !chosen.includes(s) && s.includes(typed));
  const starting = open.filter((s) => s.startsWith(typed));
  const containing = open.filter((s) => !s.startsWith(typed));
  return [...starting, ...containing].slice(0, MAX_SUGGESTIONS);
}

/**
 * Tags as chips, typed or picked from the ones the recipe box already uses.
 *
 * Enter, a comma or Tab turns the typing into a chip; so does leaving the
 * field, because a tag typed on the way to Save is a tag the person meant.
 * The comma is read from the text rather than the key, since a phone's
 * keyboard does not reliably say which key it pressed - and that way a
 * pasted "quick, vegetarian" becomes two chips as well.
 *
 * The design system's Combobox draws the field and its list: typing narrows
 * the suggestions, the arrow keys move through them, and a suggestion is only
 * taken when moved to or tapped. One is never taken on the person's behalf,
 * so "din" typed and entered is "din" rather than whichever tag happened to
 * start with it. Tapping the field opens them all, which on a phone is
 * quicker than typing.
 */
export function TagInput({
  label,
  tags,
  onChange,
  suggestions,
}: {
  /** The text field's accessible name: the form shows it as the legend of the Fieldset it sits in. */
  label: string;
  tags: readonly string[];
  onChange: (tags: string[]) => void;
  /** Tags already in the recipe box. */
  suggestions: readonly string[];
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  // What a screen reader is told after a chip comes or goes, since the field
  // itself only ever empties.
  const [announcement, setAnnouncement] = useState("");
  // The suggestion highlighted, and whether the arrow keys moved to it rather than the mouse
  // resting on it. The Combobox takes either on Enter, but neither on Tab or when focus leaves.
  const highlighted = useRef<{ tag: string; byKeys: boolean } | null>(null);
  // An arrow key was pressed and the highlight it moves has not been reported yet.
  const arrowed = useRef(false);
  // A press outside closes the list, and with it the highlight, before focus leaves; what
  // leaving then adds is kept here for that blur (null when nothing was highlighted).
  const leavingWith = useRef<string | null>(null);
  const dismissed = useRef(false);
  // The Combobox then adds the letters typed as well, which the suggestion replaces.
  const tookSuggestion = useRef(false);

  const options = suggest(normalizeTag(text), suggestions, tags);

  /** Every way of adding or removing ends here, so each one is announced. */
  function change(next: string[]) {
    leavingWith.current = null;
    const added = next.filter((t) => !tags.includes(t));
    const removed = tags.filter((t) => !next.includes(t));
    if (added.length === 0 && removed.length === 0) return;
    onChange(next);
    setAnnouncement(
      added.length > 0 ? `Added ${added.join(", ")}` : `Removed ${removed.join(", ")}`,
    );
  }

  function add(names: string[]) {
    const next = [...tags];
    for (const name of names.map(normalizeTag)) {
      if (name && !next.includes(name)) next.push(name);
    }
    change(next);
  }

  function handleInputValueChange(value: string) {
    const parts = value.split(",");
    const rest = parts.pop() ?? "";
    if (parts.length > 0) add(parts);
    setText(rest.trimStart());
  }

  /** What leaving takes: a suggestion moved to with the keys, else the typing. */
  function leavingTake(): string | null {
    const now = highlighted.current;
    return now && (now.byKeys ? now.tag : text);
  }

  function handleOpenChange(next: boolean) {
    // Escape drops the suggestion moved to: it is not taken when focus leaves later.
    leavingWith.current = next || dismissed.current ? null : leavingTake();
    setOpen(next);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    dismissed.current = e.key === "Escape";
    arrowed.current = e.key === "ArrowDown" || e.key === "ArrowUp";
    // Enter is how a tag is added, so with nothing to add a second press must
    // not save a recipe half-written. With a suggestion moved to it is the
    // Combobox's to take, and mid-composition the key is the keyboard's own.
    if (e.key === "Enter" && !e.nativeEvent.isComposing && !highlighted.current && text === "") {
      e.preventDefault();
    }
  }

  function handleBlur(e: FocusEvent<HTMLInputElement>) {
    // While anything is highlighted the Combobox leaves the typing alone, so it is added here.
    const taken = leavingTake() ?? leavingWith.current;
    leavingWith.current = null;
    // Focus moving to a chip's x, or into the list, is not leaving the field.
    const list = document.getElementById(e.currentTarget.getAttribute("aria-controls") ?? "");
    const into = e.relatedTarget as Node | null;
    if (taken !== null && !e.currentTarget.parentElement?.contains(into) && !list?.contains(into)) {
      add([taken]);
      setText("");
      tookSuggestion.current = true;
      queueMicrotask(() => {
        tookSuggestion.current = false;
      });
    }
  }

  return (
    <>
      <Combobox<string>
        multiple
        aria-label={label}
        listLabel="Tags already in your recipe box"
        placeholder="Add a tag…"
        items={options}
        // The suggestions are narrowed above, best match first.
        filter={null}
        emptyMessage={null}
        value={[...tags]}
        onValueChange={change}
        itemToString={(tag) => tag}
        // A chip is cut short at the field's width; its title has the whole tag.
        chipLabel={(tag) => <span title={tag}>{tag}</span>}
        inputValue={text}
        onInputValueChange={handleInputValueChange}
        keepInputOnClose
        open={open}
        onOpenChange={handleOpenChange}
        onItemHighlighted={(tag) => {
          highlighted.current = tag === null ? null : { tag, byKeys: arrowed.current };
          arrowed.current = false;
        }}
        onCreate={(typed) => {
          if (!tookSuggestion.current) add([typed]);
        }}
        createOnBlur
        // Typed text always goes through onCreate, which knows when a suggestion
        // moved to is taking its place; a match picked by the Combobox would not.
        createOnExactMatch
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onClick={() => setOpen(true)}
        maxLength={MAX_TAG_LENGTH}
        // Tags are stored lowercased, so a capital the keyboard adds on its
        // own would only be taken away again.
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="enter"
      />
      {/* Base UI hides the rest of the page while the list is open, sparing only
          elements with aria-live; the role alone does not count. */}
      <span className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </span>
    </>
  );
}
