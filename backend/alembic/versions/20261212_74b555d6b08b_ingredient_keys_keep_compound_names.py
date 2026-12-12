"""Ingredient keys keep compound names, and irregular plurals

`canonical_key` dropped "hot" from "hot sauce", "medium" from "medium grain
rice" and "crushed" from "crushed red pepper", as if they were preparation,
and read "chilies" as "chily" and "leaves" as "leave". It now keeps a prep
word that is part of a name and knows those plurals, so many names key
differently: "hot sauce" is "hot-sauce" rather than "sauce", and "thai basil
leaves" is "thai-basil-leaf" rather than "thai-basil-leave".

Keys are stored (ADR 2): products and foods the owner picked, merges and
turned-down suggestions, this trip's marks and cart lines. This moves each
from the key its names had to the key they have now, so nothing the owner
decided is orphaned.

Both key functions are frozen here as they were and are at this revision, so
this migration means the same thing whatever `canonical_key` becomes later.

How a stored key moves:

- The names in recipes and the pantry say where: every name keyed K before
  and K' now moves K to K'.
- A key some name still has stays. "red-pepper" was "red pepper" and
  "crushed red pepper"; the first still keys there, so what was picked for it
  stays, and "crushed-red-pepper" starts fresh - it is what the old key got
  wrong.
- A key no name has any more moves to every key its names have now.
- A key no name has at all (a merge target whose recipes are gone) moves by
  its last word alone where that word was a misread plural: "leave" to
  "leaf". A dropped prep word cannot be put back without the name.
- A moved key that is now merged away moves on to its merge's target, as
  merging moves things.

Hand-picked products move; an automatic one on a moved key is dropped, since
it answered a search for the old key's words, and is searched again under the
new ones. Where two rows land on one key, a hand-picked product beats an
automatic one, then the row that was already there, then the newer. A merge
target that now has several keys goes to the first of them. A merge that now joins
a key to itself is deleted, and a dismissal of a pair that is now one key.

Downgrade runs the same moves with the two functions swapped.

Revision ID: 74b555d6b08b
Revises: f7a2c5d9b4e8
Create Date: 2026-12-12
"""

import re
import unicodedata
from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from itertools import product

import sqlalchemy as sa
from alembic import op

revision: str = "74b555d6b08b"
down_revision: str | None = "f7a2c5d9b4e8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# --- The key, frozen: what both versions share ---------------------------

_INNERMOST_PAREN_RE = re.compile(r"\([^()]*\)")
_WORD_RE = re.compile(r"[a-z0-9]+")

_PREP_WORDS = frozenset({
    "diced", "chopped", "minced", "sliced", "shredded", "grated", "melted",
    "softened", "beaten", "mashed", "peeled", "seeded", "crushed", "cubed",
    "julienned", "trimmed", "halved", "quartered", "divided", "packed",
    "sifted", "rinsed", "drained", "cooked", "crumbled", "toasted", "warmed",
    "chilled", "thawed", "zested", "juiced", "pitted", "stemmed", "deveined",
    "finely", "coarsely", "roughly", "thinly", "thickly", "lightly",
    "freshly", "very", "firmly", "loosely", "tightly",
    "large", "medium", "small", "jumbo", "extra-large", "xl",
    "ripe", "overripe", "raw", "cold", "warm", "hot", "cooled",
    "optional",
})

_DESCRIPTORS = frozenset({
    "boneless", "skinless", "bone-in", "fresh", "frozen", "canned", "dried",
    "ground", "whole", "lean", "extra-lean", "firm", "soft", "unsalted",
    "salted", "sweet", "mild", "plain", "organic", "low-sodium", "reduced-fat",
    "fat-free", "nonfat", "light", "heavy", "thick", "thin", "extra",
})

_TRAILING_PHRASES = (
    "or to taste", "to taste", "for serving", "for garnish", "for dusting",
    "for greasing", "as needed", "if needed", "if desired", "or more",
    "plus more",
)

_STATE_WORDS = ("cooked",)


def _fold_accents(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)
    )


def _drop_parentheticals(s: str) -> str:
    while True:
        shorter = _INNERMOST_PAREN_RE.sub(" ", s)
        if shorter == s:
            return s
        s = shorter


def _clean_display(name: str) -> str:
    s = _drop_parentheticals(name)
    head, _, tail = s.partition(",")
    head_words = [w for w in re.split(r"[^a-z0-9-]+", head.casefold()) if w]
    if tail and head_words and all(w in _DESCRIPTORS or w in _PREP_WORDS for w in head_words):
        s = f"{head.strip()} {tail.strip()}"
    else:
        s = head
    s = re.sub(r"^\s*optional[:,]?\s+", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+", " ", s).strip(" .,;")
    return s or name.strip()


@dataclass(frozen=True)
class _Keyer:
    """One version of `canonical_key` and `nutrition_key`."""

    singularize: Callable[[str], str]
    name_words: Callable[[list[str]], list[str]]
    # The old keys kept a dash at a word's edge ("oil- to taste" was
    # "hot-chili-oil-"); the new ones drop it.
    trims_dashes: bool

    def key(self, name: str) -> str:
        s = _fold_accents(_clean_display(name)).casefold()
        for phrase in _TRAILING_PHRASES:
            if s.endswith(phrase):
                s = s[: -len(phrase)].rstrip(" ,")
        tokens = re.split(r"[^a-z0-9-]+", s)
        if self.trims_dashes:
            tokens = [t.strip("-") for t in tokens]
        tokens = [t for t in tokens if t]
        kept = self.name_words(tokens)
        if kept:
            tokens = kept
        if not tokens:
            return ""
        tokens[-1] = self.singularize(tokens[-1])
        return "-".join(tokens)

    def nutrition_key(self, name: str) -> str:
        key = self.key(name)
        said = {self.singularize(w) for w in _WORD_RE.findall(_fold_accents(name).casefold())}
        state = [w for w in _STATE_WORDS if w in said and w not in key.split("-")]
        return "-".join([*state, key]) if key else ""


# --- Before this revision -------------------------------------------------

_OLD_SINGULAR_S = frozenset({"hummus", "couscous", "asparagus", "molasses", "swiss", "grits"})


def _old_singularize(word: str) -> str:
    if len(word) <= 3 or word in _OLD_SINGULAR_S or word.endswith(("ss", "us", "is")):
        return word
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith(("oes", "ches", "shes", "sses", "xes")):
        return word[:-2]
    if word.endswith("s"):
        return word[:-1]
    return word


def _old_name_words(words: list[str]) -> list[str]:
    return [w for w in words if w not in _PREP_WORDS]


OLD = _Keyer(_old_singularize, _old_name_words, trims_dashes=False)


# --- From this revision ---------------------------------------------------

_NEW_SINGULAR_S = _OLD_SINGULAR_S | {"pastis"}

_IRREGULAR_PLURALS = {
    "leaves": "leaf", "loaves": "loaf", "halves": "half", "knives": "knife",
    "chilies": "chili", "chillies": "chilli",
    "pies": "pie", "cookies": "cookie", "brownies": "brownie",
    "veggies": "veggie", "smoothies": "smoothie", "hoagies": "hoagie",
    "calories": "calorie", "goodies": "goodie", "pierogies": "pierogi",
    "potpies": "potpie", "rotinis": "rotini",
}

_NAMES_WITH_PREP_WORDS = frozenset({
    ("hot", "sauce"), ("hot", "dog"), ("hot", "pepper"), ("hot", "chili"),
    ("hot", "chile"), ("hot", "paprika"), ("hot", "sausage"),
    ("hot", "italian", "sausage"), ("hot", "chocolate"), ("hot", "cocoa"),
    ("hot", "fudge"), ("hot", "salsa"), ("hot", "honey"), ("hot", "mustard"),
    ("hot", "giardiniera"), ("hot", "curry"),
    ("cold", "brew"), ("cold", "cut"),
    ("small", "curd"), ("large", "curd"), ("medium", "grain"), ("jumbo", "shell"),
    ("crushed", "red", "pepper"), ("crushed", "tomato"), ("crushed", "pineapple"),
    ("shredded", "coconut"), ("shredded", "wheat"), ("raw", "sugar"),
})
_LONGEST_NAME = max(len(n) for n in _NAMES_WITH_PREP_WORDS)


def _new_singularize(word: str) -> str:
    if word in _IRREGULAR_PLURALS:
        return _IRREGULAR_PLURALS[word]
    if len(word) <= 3 or word in _NEW_SINGULAR_S or word.endswith(("ss", "us")):
        return word
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith(("oes", "ches", "shes", "sses", "xes")):
        return word[:-2]
    if word.endswith("s"):
        return word[:-1]
    return word


def _new_name_words(words: list[str]) -> list[str]:
    singular = [_new_singularize(w) for w in words]
    kept = [w not in _PREP_WORDS for w in words]
    for start in range(len(words)):
        for length in range(2, min(_LONGEST_NAME, len(words) - start) + 1):
            if tuple(singular[start : start + length]) in _NAMES_WITH_PREP_WORDS:
                kept[start : start + length] = [True] * length
    return [w for w, keep in zip(words, kept, strict=True) if keep]


NEW = _Keyer(_new_singularize, _new_name_words, trims_dashes=True)

# A misread plural's last word, as it was keyed and as it is: "leave" to "leaf".
# Only these can be moved without a name to say where.
_OLD_TO_NEW_WORDS = {
    OLD.singularize(p): NEW.singularize(p)
    for p in _IRREGULAR_PLURALS
    if OLD.singularize(p) != NEW.singularize(p)
}


# --- Moving stored keys ---------------------------------------------------


class _Moves:
    """Where each stored key goes, from the names that make keys."""

    def __init__(
        self, names: Iterable[str], before: _Keyer, after: _Keyer, last_words: dict[str, str]
    ):
        self.targets: dict[str, set[str]] = defaultdict(set)
        for name in names:
            was, now = before.key(name), after.key(name)
            if was and now:
                self.targets[was].add(now)
        self.last_words = last_words
        self.merges: dict[str, str] = {}

    def renamed(self, key: str) -> list[str]:
        """Where `key` goes by its names alone, before merges."""
        if key in self.targets:
            now = self.targets[key]
            return [key] if key in now else sorted(now)
        words = key.split("-")
        if words[-1] in self.last_words:
            return ["-".join([*words[:-1], self.last_words[words[-1]]])]
        return [key]

    def moved(self, key: str) -> list[str]:
        """Where a stored ingredient key goes. Unmoved keys are left alone,
        merged away or not: this migration fixes what it moves, nothing else."""
        renamed = self.renamed(key)
        if renamed == [key]:
            return renamed
        return sorted({self.merges.get(k, k) for k in renamed})

    def moved_food(self, key: str) -> list[str]:
        """`moved` for a nutrition key: state words stay in front."""
        words = key.split("-")
        state = []
        while len(words) > 1 and words[0] in _STATE_WORDS:
            state.append(words.pop(0))
        return ["-".join([*state, k]) for k in self.moved("-".join(words))]


def _reflect(conn: sa.Connection, name: str) -> sa.Table:
    return sa.Table(name, sa.MetaData(), autoload_with=conn)


def _latest(value: datetime | str | None) -> tuple[int, str]:
    """A sortable form of a timestamp, None oldest. Compared as text, which
    orders ISO timestamps from either database correctly."""
    return (0, "") if value is None else (1, str(value))


def _rewrite(
    conn: sa.Connection,
    table: sa.Table,
    pk: tuple[str, ...],
    remap: Callable[[dict], list[dict]],
    rank: Callable[[dict, bool], tuple],
) -> None:
    """Move every row where `remap` sends it, one row per key winning by `rank`.

    `remap` returns the row's new versions, none to drop it; `rank` orders the
    candidates for one key, highest kept, told whether the row was already
    there unmoved.
    """
    rows = [dict(r) for r in conn.execute(sa.select(table)).mappings()]
    before = {tuple(r[c] for c in pk): r for r in rows}
    candidates: dict[tuple, list[tuple[dict, bool]]] = defaultdict(list)
    for row in rows:
        for new in remap(row):
            key = tuple(new[c] for c in pk)
            candidates[key].append((new, before.get(key) is row and new == row))
    after = {key: max(found, key=lambda c: rank(*c))[0] for key, found in candidates.items()}

    def where(key: tuple):
        return sa.and_(*(table.c[c] == v for c, v in zip(pk, key, strict=True)))

    for key, row in before.items():
        if after.get(key) != row:
            conn.execute(sa.delete(table).where(where(key)))
    for key, row in after.items():
        if before.get(key) != row:
            conn.execute(sa.insert(table).values(**row))


def _with(row: dict, **values) -> dict:
    return {**row, **values}


def _rekey(conn: sa.Connection, before: _Keyer, after: _Keyer, last_words: dict[str, str]) -> None:
    names = [
        *conn.execute(sa.text("SELECT name FROM ingredients")).scalars(),
        *conn.execute(sa.text("SELECT name FROM pantry_items")).scalars(),
    ]
    moves = _Moves(names, before, after, last_words)

    # Merges first: a moved key that is now merged away follows its merge.
    merges = _reflect(conn, "ingredient_merges")
    stored = [dict(r) for r in conn.execute(sa.select(merges)).mappings()]
    joined: dict[str, tuple[str, dict]] = {}
    for row in stored:
        target = moves.renamed(row["to_key"])[0]
        for source in moves.renamed(row["from_key"]):
            if source in joined and _latest(joined[source][1]["merged_at"]) >= _latest(
                row["merged_at"]
            ):
                continue
            joined[source] = (target, row)
    # One step, as `IngredientMerge` requires: a target that is itself merged
    # away now points at where that goes. A merge that comes back round to
    # its own key means nothing and goes.
    final: dict[str, str] = {}
    for source, (target, _) in joined.items():
        seen = {source}
        while target in joined and target not in seen:
            seen.add(target)
            target = joined[target][0]
        if target not in seen:
            final[source] = target
    moves.merges = final

    def remap_merge(row: dict) -> list[dict]:
        return [
            _with(row, from_key=source, to_key=final[source])
            for source in moves.renamed(row["from_key"])
            # The row that won this key, read again by `_rewrite`.
            if source in final and joined[source][1]["from_key"] == row["from_key"]
        ]

    _rewrite(
        conn,
        merges,
        ("from_key",),
        remap_merge,
        lambda r, kept: (kept, _latest(r["merged_at"])),
    )

    products = _reflect(conn, "ingredient_product_matches")

    def remap_product(row: dict) -> list[dict]:
        moved = moves.moved(row["canonical_key"])
        if moved != [row["canonical_key"]] and not row["user_confirmed"]:
            # An automatic pick is Kroger's answer to a search for the key's
            # words; under new words it is searched again on its next use.
            return []
        return [_with(row, canonical_key=k) for k in moved]

    _rewrite(
        conn,
        products,
        ("canonical_key", "location_id"),
        remap_product,
        lambda r, kept: (bool(r["user_confirmed"]), kept, _latest(r["resolved_at"])),
    )

    foods = _reflect(conn, "ingredient_food_matches")
    _rewrite(
        conn,
        foods,
        ("key",),
        lambda r: [_with(r, key=k) for k in moves.moved_food(r["key"])],
        lambda r, kept: (kept, _latest(r["chosen_at"])),
    )

    for name, stamp in (("grocery_checks", "updated_at"), ("cart_sent_lines", "sent_at")):
        table = _reflect(conn, name)
        _rewrite(
            conn,
            table,
            ("key",),
            lambda r: [_with(r, key=k) for k in moves.moved(r["key"])],
            lambda r, kept, stamp=stamp: (kept, _latest(r[stamp])),
        )

    dismissals = _reflect(conn, "ingredient_merge_dismissals")

    def remap_dismissal(row: dict) -> list[dict]:
        pairs = product(moves.moved(row["key_a"]), moves.moved(row["key_b"]))
        return [
            _with(row, key_a=min(a, b), key_b=max(a, b)) for a, b in pairs if a != b
        ]

    _rewrite(
        conn,
        dismissals,
        ("key_a", "key_b"),
        remap_dismissal,
        lambda r, kept: (kept, _latest(r["dismissed_at"])),
    )


def upgrade() -> None:
    _rekey(op.get_bind(), OLD, NEW, _OLD_TO_NEW_WORDS)


def downgrade() -> None:
    _rekey(op.get_bind(), NEW, OLD, {v: k for k, v in _OLD_TO_NEW_WORDS.items()})
