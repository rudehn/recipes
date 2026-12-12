"""Canonicalizes ingredient names so the grocery list merges equivalents.

Recipe ingredient lines describe preparation as much as the item itself:
"finely diced onion", "large eggs, at room temperature", "green bell pepper
(diced)". For shopping, those are all just onions, eggs, and a bell pepper.
`canonical_key` reduces a name to its purchasable essence (used for merging
and pantry matching); `clean_display` keeps the nicest human form of a name
for showing on the list.

The key is stored (ADR 2), so a change to what it makes of a name is a data
migration: see `alembic/versions/*_ingredient_keys_keep_compound_names.py`
for how the last one moved what was stored under the old keys.
"""

import re
import unicodedata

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


def clean_display(name: str) -> str:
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


def canonical_key(name: str) -> str:
    """Stable merge key: cleaned, lowercased, prep words dropped, last word
    singularized. "Large eggs, at room temperature" -> "egg"."""
    s = _fold_accents(clean_display(name)).casefold()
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


def _drop_prep_words(name: str) -> str:
    kept = _name_words(name.split())
    return " ".join(kept) if kept else name


def best_display(variants: list[str]) -> str:
    """Of all raw name variants that merged, show the shortest cleaned one
    with prep words dropped ("eggs" beats "large eggs", "finely diced onion"
    becomes "onion"); first-seen wins ties."""
    cleaned = [_drop_prep_words(clean_display(v)) for v in variants]
    return min(cleaned, key=len) if cleaned else ""
