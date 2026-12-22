"""A send covers meals, not a trip

`cart_sent_lines` was one row per ingredient, kept until "Start a new trip",
which nobody pressed, so a send from October still held chicken back in
December. A send now has its own row, and its lines know the meals they were
for (ADR 15).

Old lines have no meals, so the migration keeps only what the newest send
could still be holding: the lines whose own send day shops for the same week,
W, as the newest one does. A Sunday send and a Tuesday top-up both shop for
the week after the Sunday, so both are kept, as one send for W per day. They
have no uses, so they cover that ingredient on any list that shares a day
with W. Everything older is dropped. A staple the kept lines name is put
back in stock, since sending it did that. A staple is matched to a line by
the ingredient key of its name, as the app does (with the owner's merges),
using a copy of the key function as it is today.

W is the one the marks migration used.

Revision ID: b2d4f6a8c0e1
Revises: a1c3e5f7b9d2
Create Date: 2026-12-21
"""

import re
import unicodedata
import uuid
from collections.abc import Sequence
from datetime import date, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "b2d4f6a8c0e1"
down_revision: str | None = "a1c3e5f7b9d2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _moment(value: datetime | str) -> datetime:
    """A stored timestamp as a datetime.

    SQLite hands back the text it stored; Postgres hands back a datetime.
    """
    return datetime.fromisoformat(value) if isinstance(value, str) else value


def _shopped_week(sent: date) -> tuple[date, date]:
    """Monday to Sunday of the week a send on this day was shopping for."""
    monday = sent - timedelta(days=sent.weekday())
    if sent.weekday() >= 4:
        monday += timedelta(days=7)
    return monday, monday + timedelta(days=6)


# ---------------------------------------------------------------------------
# `services.canonical.canonical_key` as it was when this revision was written,
# frozen: a migration must mean the same thing whatever the function becomes.
# ---------------------------------------------------------------------------

_INNERMOST_PAREN_RE = re.compile(r"\([^()]*\)")


def _fold_accents(s: str) -> str:
    """Accented letters reduced to their base, for keying only.

    The key is tokenized on ``[a-z0-9-]``, which does not merely leave an
    accented letter alone - it splits on it. "jalapeño" became the key
    "jalape-o", which merges with nothing and searches for nothing. Display
    keeps the accents; only the merge key is folded.
    """
    return "".join(
        c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)
    )


def _drop_parentheticals(s: str) -> str:
    """Remove parenthesised asides, innermost first so nested ones go too.

    One pass of ``\\([^)]*\\)`` cannot do this. Budget Bytes writes
    "onion (small dice, (265 g, 2 cups) $0.72)", where a single pass stops at
    the first closing bracket and leaves "onion $0.72)" behind - which then
    reaches the grocery list as the item's name, and canonicalizes to the key
    "onion-0-72" rather than "onion".
    """
    while True:
        shorter = _INNERMOST_PAREN_RE.sub(" ", s)
        if shorter == s:
            return s
        s = shorter

# Preparation / size words that don't change what you buy, unless they are
# part of the item's name: see NAMES_WITH_PREP_WORDS.
PREP_WORDS = {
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
}

# Names a prep word is part of, as singular words. A prep word inside one of
# these is the item, not its preparation: "hot" is how the water is in "hot
# water" and which sauce it is in "hot sauce". Dropped there, "hot sauce"
# keyed as "sauce" and a staple of hot sauce covered every sauce, and
# "crushed red pepper" (the flakes) keyed as "red pepper" (the bell pepper).
#
# Named rather than guessed from the words around them, because nothing in
# "crushed red pepper" and "finely diced red onion" tells the two apart. When
# in doubt a name goes here: two keys for one thing are one merge for the
# owner to make (ADR 10), while one key for two things cannot be split.
NAMES_WITH_PREP_WORDS: frozenset[tuple[str, ...]] = frozenset({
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
_LONGEST_NAME = max(len(n) for n in NAMES_WITH_PREP_WORDS)


def _name_words(words: list[str]) -> list[str]:
    """The words of a name with its preparation dropped, keeping prep words
    that are part of a name in NAMES_WITH_PREP_WORDS. Compared singular, so
    "hot dogs" is the name "hot dog"."""
    singular = [_singularize(w.casefold()) for w in words]
    kept = [w.casefold() not in PREP_WORDS for w in words]
    for start in range(len(words)):
        for length in range(2, min(_LONGEST_NAME, len(words) - start) + 1):
            if tuple(singular[start : start + length]) in NAMES_WITH_PREP_WORDS:
                kept[start : start + length] = [True] * length
    return [w for w, keep in zip(words, kept, strict=True) if keep]


# Words that describe an ingredient without being one. When the part of a
# name before a comma is made only of these, the comma is not separating the
# name from a prep note but splitting the name itself: "boneless, skinless
# chicken breasts" is one name, and keeping only "boneless" lost the chicken.
DESCRIPTORS = {
    "boneless", "skinless", "bone-in", "fresh", "frozen", "canned", "dried",
    "ground", "whole", "lean", "extra-lean", "firm", "soft", "unsalted",
    "salted", "sweet", "mild", "plain", "organic", "low-sodium", "reduced-fat",
    "fat-free", "nonfat", "light", "heavy", "thick", "thin", "extra",
}

# Trailing qualifiers that aren't part of the item name.
_TRAILING_PHRASES = (
    "or to taste", "to taste", "for serving", "for garnish", "for dusting",
    "for greasing", "as needed", "if needed", "if desired", "or more",
    "plus more",
)

# Plural stripping exceptions: words that end in s but are singular.
_SINGULAR_S = {
    "hummus", "couscous", "asparagus", "molasses", "swiss", "grits", "pastis",
}

# Plurals no suffix rule gets right. "-ies" is usually "-y" (berries, anchovies)
# and "-ves" usually "-ve" (olives, cloves, chives), so the ones that are not
# are named: keyed by the rules, "thai basil leaves" was "thai-basil-leave"
# and "chilies" was "chily", which met neither "bay leaf" nor "chili".
_IRREGULAR_PLURALS = {
    "leaves": "leaf", "loaves": "loaf", "halves": "half", "knives": "knife",
    "chilies": "chili", "chillies": "chilli",
    "pies": "pie", "cookies": "cookie", "brownies": "brownie",
    "veggies": "veggie", "smoothies": "smoothie", "hoagies": "hoagie",
    "calories": "calorie", "goodies": "goodie", "pierogies": "pierogi",
    "potpies": "potpie", "rotinis": "rotini",
}


def _singularize(word: str) -> str:
    if word in _IRREGULAR_PLURALS:
        return _IRREGULAR_PLURALS[word]
    if len(word) <= 3 or word in _SINGULAR_S or word.endswith(("ss", "us")):
        return word
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith(("oes", "ches", "shes", "sses", "xes")):
        return word[:-2]
    if word.endswith("s"):
        return word[:-1]
    return word


def _clean_display(name: str) -> str:
    """Human-facing cleanup: drop parentheticals, prices, and the trailing
    prep clause after a comma, but keep casing and plurality."""
    s = _drop_parentheticals(name)
    head, _, tail = s.partition(",")
    head_words = [w for w in re.split(r"[^a-z0-9-]+", head.casefold()) if w]
    if tail and head_words and all(w in DESCRIPTORS or w in PREP_WORDS for w in head_words):
        # The comma split the name, not the prep note.
        s = f"{head.strip()} {tail.strip()}"
    else:
        s = head
    s = re.sub(r"^\s*optional[:,]?\s+", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\s+", " ", s).strip(" .,;")
    return s or name.strip()


def _words(s: str) -> list[str]:
    """The words of a cleaned name. A dash inside a word stays
    ("half-and-half"); one against its edge does not ("oil- to taste")."""
    return [w for t in re.split(r"[^a-z0-9-]+", s) if (w := t.strip("-"))]


def _canonical_key(name: str) -> str:
    """Stable merge key: cleaned, lowercased, prep words dropped, last word
    singularized. "Large eggs, at room temperature" -> "egg"."""
    s = _fold_accents(_clean_display(name)).casefold()
    for phrase in _TRAILING_PHRASES:
        if s.endswith(phrase):
            s = s[: -len(phrase)].rstrip(" ,")
    tokens = _words(s)
    kept = _name_words(tokens)
    if kept:
        tokens = kept
    if not tokens:
        return ""
    tokens[-1] = _singularize(tokens[-1])
    return "-".join(tokens)


# ---------------------------------------------------------------------------


def upgrade() -> None:
    bind = op.get_bind()
    old = list(
        bind.execute(
            sa.text("SELECT key, upc, description, quantity, sent_at FROM cart_sent_lines")
        )
    )
    op.drop_table("cart_sent_lines")

    sends = op.create_table(
        "cart_sends",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("start", sa.Date(), nullable=False),
        sa.Column("end", sa.Date(), nullable=False),
        sa.Column("modality", sa.String(length=16), nullable=False),
        sa.Column("state", sa.String(length=16), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("result", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    lines = op.create_table(
        "cart_sent_lines",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("send_id", sa.String(length=36), nullable=False),
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("upc", sa.String(length=32), nullable=False),
        sa.Column("description", sa.String(length=300), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("received", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("restocked", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("spare_dimension", sa.String(length=16), nullable=True),
        sa.Column("spare_base", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["send_id"], ["cart_sends.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cart_sent_lines_key"), "cart_sent_lines", ["key"])
    op.create_table(
        "cart_sent_uses",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("line_id", sa.Integer(), nullable=False),
        sa.Column("meal_key", sa.String(length=40), nullable=False),
        sa.Column("plan_date", sa.Date(), nullable=False),
        sa.Column("recipe_id", sa.Integer(), nullable=False),
        sa.Column("unit", sa.String(length=40), nullable=True),
        sa.Column("quantity", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["line_id"], ["cart_sent_lines.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cart_sent_uses_meal_key"), "cart_sent_uses", ["meal_key"])
    op.create_index(op.f("ix_cart_sent_uses_plan_date"), "cart_sent_uses", ["plan_date"])

    if not old:
        return
    newest = max(_moment(row.sent_at) for row in old)
    start, end = _shopped_week(newest.date())
    kept = [row for row in old if _shopped_week(_moment(row.sent_at).date()) == (start, end)]
    # One send per day, each covering W.
    ids: dict[date, str] = {}
    when: dict[date, datetime] = {}
    for row in kept:
        moment = _moment(row.sent_at)
        ids.setdefault(moment.date(), str(uuid.uuid4()))
        when[moment.date()] = max(when.get(moment.date(), moment), moment)
    op.bulk_insert(
        sends,
        [
            {
                "id": ids[day],
                "start": start,
                "end": end,
                "modality": "PICKUP",
                "state": "sent",
                "sent_at": when[day],
                "result": None,
            }
            for day in sorted(ids)
        ],
    )
    op.bulk_insert(
        lines,
        [
            {
                "send_id": ids[_moment(row.sent_at).date()],
                "key": row.key,
                "upc": row.upc,
                "description": row.description,
                "quantity": row.quantity,
                "received": True,
                "restocked": False,
                "spare_dimension": None,
                "spare_base": None,
            }
            for row in kept
        ],
    )

    keys = {row.key for row in kept}
    merged = bind.execute(sa.text("SELECT from_key, to_key FROM ingredient_merges"))
    merges = {row[0]: row[1] for row in merged}
    for staple_id, name in list(bind.execute(sa.text("SELECT id, name FROM pantry_items"))):
        key = _canonical_key(name)
        if key and merges.get(key, key) in keys:
            bind.execute(
                sa.text("UPDATE pantry_items SET in_stock = :stocked WHERE id = :id"),
                {"stocked": True, "id": staple_id},
            )


def downgrade() -> None:
    bind = op.get_bind()
    # One row per key, the latest send's, as the older table had.
    rows = list(
        bind.execute(
            sa.text(
                "SELECT l.key, l.upc, l.description, l.quantity, s.sent_at"
                " FROM cart_sent_lines l JOIN cart_sends s ON s.id = l.send_id"
                " ORDER BY s.sent_at, l.id"
            )
        )
    )
    latest = {row.key: row for row in rows}
    op.drop_index(op.f("ix_cart_sent_uses_plan_date"), "cart_sent_uses")
    op.drop_index(op.f("ix_cart_sent_uses_meal_key"), "cart_sent_uses")
    op.drop_table("cart_sent_uses")
    op.drop_index(op.f("ix_cart_sent_lines_key"), "cart_sent_lines")
    op.drop_table("cart_sent_lines")
    op.drop_table("cart_sends")
    old = op.create_table(
        "cart_sent_lines",
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("upc", sa.String(length=32), nullable=False),
        sa.Column("description", sa.String(length=300), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )
    if latest:
        op.bulk_insert(
            old,
            [
                {
                    "key": row.key,
                    "upc": row.upc,
                    "description": row.description,
                    "quantity": row.quantity,
                    "sent_at": _moment(row.sent_at),
                }
                for row in latest.values()
            ],
        )
