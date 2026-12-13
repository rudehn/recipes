"""Parses a recipe web page into a RecipeDraft.

Most recipe sites embed schema.org/Recipe JSON-LD. We find the Recipe node
(handling @graph wrappers and lists), then convert its fields, including
parsing free-text ingredient lines like "1 ½ cups all-purpose flour" into
structured quantity / unit / name."""

import json
import re
from collections.abc import Collection, Iterable

from bs4 import BeautifulSoup

from ..models import MEAL_ORDER
from ..schemas import MAX_TAG_LENGTH, IngredientIn, Meal, RecipeDraft
from .amount import COUNT, amount, is_container, is_unit
from .amount import unit as canonical_unit

UNICODE_FRACTIONS = {
    "½": 0.5, "⅓": 1 / 3, "⅔": 2 / 3, "¼": 0.25, "¾": 0.75,
    "⅕": 0.2, "⅖": 0.4, "⅗": 0.6, "⅘": 0.8,
    "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875,
}

# The first word of a unit written in two: "8 fl oz", "16 fluid ounces".
_FLUID = {"fl", "fluid"}

# A package size written straight after the amount without brackets, as in
# "1 22-ounce bag frozen waffle fries" or "2 15 oz cans black beans". Noise
# on a shopping list for the same reason the bracketed form is: what you buy
# is one bag, and left in place it hides the unit and pollutes the name.
_BARE_SIZE = re.compile(
    r"^\d+(?:\.\d+)?-?(?:oz|ounce|ounces|lb|lbs|pound|pounds|g|gram|grams|ml|inch|in)\.?$",
    re.IGNORECASE,
)
_SIZE_UNIT = re.compile(r"^(?:oz|ounce|ounces|lb|lbs|pound|pounds|g|gram|grams|ml)\.?$", re.I)

# The units a package size is weighed or measured in. A size in inches - a
# tortilla, a pan - says nothing about how much to buy, and is left out of
# the amount.
_SIZE_UNITS = {
    "oz", "ounce", "ounces", "lb", "lbs", "pound", "pounds", "g", "gram", "grams", "kg", "ml", "l",
}
# "each" says the size is per container, which is how a size is read anyway:
# "2 cans (15 oz each)" is 30 oz.
_SIZE = re.compile(
    r"^\(?\s*(\d+(?:\.\d+)?)\s*-?\s*(oz|ounce|ounces|lb|lbs|pound|pounds|g|gram|grams|kg|ml|l)\.?"
    r"(?:\s+each)?\s*\)?$",
    re.IGNORECASE,
)

# Words a bracket may hold and still be only a measure: "(42 g)", "(about 1.5
# cup/200 g)", "(or 3 tablespoons)". It must hold a weight or volume unit, so
# a count like "(4 pieces)" or "(2 cans)" and a bare number like the lean/fat
# ratio in "(85/15)" are not taken for a repeated amount and stay in the name.
_WEIGHT_VOLUME_WORDS = _SIZE_UNITS | {
    "liter", "liters", "litre", "litres", "cup", "cups", "tbsp", "tablespoon",
    "tablespoons", "tbs", "tsp", "teaspoon", "teaspoons", "pint", "pints", "quart",
    "quarts", "gallon", "gallons",
}
_MEASURE_CONNECTORS = {"about", "approximately", "approx", "or", "fl"}
# A bracket with no bracket inside it, and the space before it.
_BRACKET = re.compile(r"\s*\(([^()]*)\)")

# A label a site puts before the line: "Optional: 1 avocado", "For the sauce:
# 1 cup ketchup". Read past, so the number after it is found. "Optional" is
# worth keeping and is moved to the end of the name in brackets, where the
# grocery key ignores it and the cook can still see it.
_LABEL = re.compile(r"^\s*([A-Za-z][A-Za-z ]{0,24}):\s*(?=\S)")

# Adjectives recipes slip between the amount and the unit ("2 heaping
# teaspoons minced garlic"). Only ever skipped when a real unit follows them,
# so "3 ripe bananas" still keeps "ripe" as part of the ingredient name.
UNIT_MODIFIERS = {
    "heaping", "heaped", "scant", "level", "rounded", "generous", "packed",
    "firmly", "lightly", "loosely", "large", "small", "big", "full",
}

_GLYPHS = "".join(UNICODE_FRACTIONS)

# Counts a line may spell out before a package size: "one 14-ounce can".
_NUMBER_WORDS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
}
_LEADING_NUMBER_WORD = re.compile(
    rf"^({'|'.join(_NUMBER_WORDS)})\s+(?=[\d{_GLYPHS}])", re.IGNORECASE
)

# What joins the two ends of a range, "1-2" or "1 to 2", once the dash has
# been spaced out.
_RANGE_WORDS = {"-", "–", "—", "to"}
# What adds a second measure to the first: "1/2 cup + 2 tablespoons".
_PLUS_WORDS = {"+", "plus"}

# A length of something sold by weight: "1 inch fresh ginger", "a 2-inch
# piece of ginger". Recipes measure roots and sticks this way, and none of
# them is longer than this many inches, so "8 inch tortillas" - a size, with
# its hyphen left off - is not read as eight inches of tortilla.
_INCH_WORDS = {"inch", "inches", "in."}
_PIECE_WORDS = {"piece", "pieces", "knob", "knobs", "chunk", "chunks"}
_LONGEST_PIECE = 3
_LENGTH = re.compile(
    rf"^\(?\s*(\d+(?:\.\d+)?|\d+/\d+|[{_GLYPHS}])\s*-?\s*(?:inch|inches|in)\.?\s*\)?$",
    re.IGNORECASE,
)

# A size each piece is said to be, in a note: "(with skin, 4 to 6 ounces
# each)". A range is read at its low end, as an amount's range is.
_EACH = re.compile(
    r"(\d+/\d+|\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(?:\d+/\d+|\d+(?:\.\d+)?))?\s*-?\s*"
    r"(oz|ounces?|lbs?|pounds?|g|grams?|kg|ml)\.?\s+each\b",
    re.IGNORECASE,
)

# A dash set off by spaces outside any bracket starts an aside: "lean ground
# turkey – I used 93%". Not one between two numbers, which is a range.
_ASIDE = re.compile(rf"(?<![\d{_GLYPHS}])\s+[–—-]\s+(?![\d{_GLYPHS}])")

# A bracket holding another one: "(for serving (romaine may be subbed))".
_NESTED = re.compile(r"\(([^()]*)\(([^()]*)\)([^()]*)\)")


class RecipeNotFound(Exception):
    pass


def _strip_html(text: str) -> str:
    return re.sub(r"\s+", " ", BeautifulSoup(text, "html.parser").get_text()).strip()


def _find_recipe_node(data: object) -> dict | None:
    if isinstance(data, dict):
        node_type = data.get("@type")
        types = node_type if isinstance(node_type, list) else [node_type]
        if "Recipe" in types:
            return data
        for value in data.values():
            if isinstance(value, (dict, list)):
                found = _find_recipe_node(value)
                if found:
                    return found
    elif isinstance(data, list):
        for item in data:
            found = _find_recipe_node(item)
            if found:
                return found
    return None


def _parse_iso_minutes(value: object) -> int | None:
    if not isinstance(value, str):
        return None
    match = re.fullmatch(
        r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", value.strip()
    )
    if not match or not any(match.groups()):
        return None
    days, hours, minutes, seconds = (int(g) if g else 0 for g in match.groups())
    total = days * 1440 + hours * 60 + minutes + (1 if seconds >= 30 else 0)
    return total or None


def parse_servings(value: object) -> int | None:
    """Servings from a recipeYield, which is rarely a plain number.

    Sites commonly publish a list whose first entry is a useless unit count:
    ``["1", "1 loaf (12 slices)"]`` means twelve servings, not one. We take the
    largest number on offer, since the informative figure is the bigger one and
    understating servings inflates quantities once the planner scales a recipe.
    A pasted "Serves 4-6" or "Yield: 1 loaf (12 slices)" is read the same way.
    """
    candidates = value if isinstance(value, list) else [value]
    best: int | None = None
    for candidate in candidates:
        if isinstance(candidate, bool):
            continue
        if isinstance(candidate, (int, float)):
            found = [int(candidate)]
        elif isinstance(candidate, str):
            # Drop pan dimensions ("9x13 inch") so they cannot pose as a yield.
            cleaned = re.sub(r"\d+\s*[x×]\s*\d+", " ", candidate)
            found = [int(n) for n in re.findall(r"\d+", cleaned)]
        else:
            continue
        for number in found:
            if number > 0 and (best is None or number > best):
                best = number
    return best


def _parse_image(value: object) -> str | None:
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        url = value.get("url")
        return url if isinstance(url, str) else None
    if isinstance(value, list) and value:
        return _parse_image(value[0])
    return None


def _meta_description(soup: BeautifulSoup) -> str:
    """The page's own blurb, for sites that publish an empty JSON-LD
    description (Southern Bite) but still fill in their meta tags."""
    for attrs in ({"name": "description"}, {"property": "og:description"}):
        tag = soup.find("meta", attrs=attrs)
        content = tag.get("content") if tag else None
        if isinstance(content, str) and content.strip():
            return _strip_html(content)
    return ""


# What a page's category says about which meal a recipe is for. Only
# suggestions: the form shows them for the person to keep or change.
_MEAL_OF_CATEGORY: dict[str, Meal] = {
    "breakfast": "breakfast",
    "brunch": "breakfast",
    "lunch": "lunch",
    "dinner": "dinner",
    "main course": "dinner",
    "main dish": "dinner",
    "entree": "dinner",
    "entrée": "dinner",
    "snack": "snack",
    "snacks": "snack",
    "appetizer": "snack",
    "appetizers": "snack",
}


def meals_from_categories(names: list[str]) -> list[Meal]:
    """The meals a page's category names, once each, in the Planner's order.

    `names` are as `tag_names` gives them: lower case, trimmed.
    """
    found = {_MEAL_OF_CATEGORY[name] for name in names if name in _MEAL_OF_CATEGORY}
    return [meal for meal in MEAL_ORDER if meal in found]


def tag_names(value: object) -> list[str]:
    """The names in a schema.org text field, spelled the way a tag is stored.

    recipeCategory, recipeCuisine and keywords may each be a string, a
    comma-separated string, or a list of either, as may the value of a pasted
    "Cuisine:" line; whatever else a site puts
    there - an object, a number - is not a name. A name longer than a tag can
    be is a sentence rather than a tag, and is dropped rather than cut: cut
    at the limit it would be a tag nobody would ever type.
    """
    names: list[str] = []
    for item in value if isinstance(value, list) else [value]:
        if not isinstance(item, str):
            continue
        for part in _strip_html(item).split(","):
            name = part.strip().lower()
            if name and len(name) <= MAX_TAG_LENGTH:
                names.append(name)
    return names


def _plural_variants(tag: str) -> list[str]:
    """Spellings of `tag` that differ from it only by a regular plural.

    Read off the end of the whole tag, so "side dishes" meets "side dish" as
    well as "sides" meeting "side". Irregular plurals are left alone: a rule
    for those would be a dictionary.
    """
    variants = [tag + "s", tag + "es"]
    if tag.endswith("y"):
        variants.append(tag[:-1] + "ies")
    if tag.endswith("ies"):
        variants.append(tag[:-3] + "y")
    if tag.endswith("es"):
        variants.append(tag[:-2])
    if tag.endswith("s"):
        variants.append(tag[:-1])
    return variants


def suggest_tags(
    described: Iterable[str], keywords: Iterable[str], known_tags: Collection[str]
) -> list[str]:
    """Tags for a recipe, from what its source says it is.

    `described` are the names that say what the recipe is - a page's category
    and cuisine, a pasted "Course:" line - and are suggested whatever they
    say. `keywords` are not: they are mostly written for search engines ("best
    chili recipe"), so one is suggested only when it names a tag the box
    already has, which is the one case where it is plainly the person's own
    word for the recipe. Both are names as `tag_names` spells them.

    A suggestion one plural away from a tag in the box takes the box's
    spelling, so a page filed under "Sides" does not start a second tag
    beside "side" that the filter bar would then show as two.
    """
    known = {tag.lower() for tag in known_tags}

    def spelled_as_known(tag: str) -> str:
        if tag in known:
            return tag
        return next((v for v in _plural_variants(tag) if v in known), tag)

    suggested = [spelled_as_known(tag) for tag in described]
    suggested += [word for word in keywords if word in known]
    return list(dict.fromkeys(suggested))


def _parse_instructions(value: object) -> str:
    steps: list[str] = []

    def walk(node: object) -> None:
        if isinstance(node, str):
            text = _strip_html(node)
            if text:
                steps.extend(s.strip() for s in re.split(r"\n+", text) if s.strip())
        elif isinstance(node, dict):
            if node.get("@type") == "HowToSection":
                walk(node.get("itemListElement"))
            else:
                text = node.get("text") or node.get("name")
                if isinstance(text, str) and _strip_html(text):
                    steps.append(_strip_html(text))
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(value)
    # Some sites (Half Baked Harvest) publish every step as one long run of
    # prose. Split it into sentences so the numbered list is usable. Only for a
    # lone oversized step: where a site marked up real steps, we trust them.
    if len(steps) == 1 and len(steps[0]) > 200:
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", steps[0])]
        sentences = [s for s in sentences if s]
        if len(sentences) > 1:
            steps = sentences
    return "\n".join(steps)


def _token_to_number(token: str) -> float | None:
    if token in UNICODE_FRACTIONS:
        return UNICODE_FRACTIONS[token]
    if re.fullmatch(r"\d+/\d+", token):
        num, den = token.split("/")
        return int(num) / int(den) if int(den) else None
    if re.fullmatch(r"\d+(?:\.\d+)?", token):
        return float(token)
    return None


def _is_fraction(token: str) -> bool:
    return token in UNICODE_FRACTIONS or re.fullmatch(r"\d+/\d+", token) is not None


def _read_size(text: str) -> tuple[float, str] | None:
    """A weight or volume like "15 oz", "(15 oz)" or "22-ounce", or None."""
    match = _SIZE.match(text.strip())
    return (float(match.group(1)), match.group(2).lower()) if match else None


def _size_span(tokens: list[str], index: int) -> tuple[int, str | None]:
    """Index past a package size right after the amount, and its text.

    "3 (3-ounce) packets ramen noodles" and "2 (15 oz) cans black beans" state
    the container size before the unit, and "4 5-ounce salmon fillets" the
    size of each piece. Only a parenthetical that opens immediately after the
    number counts; trailing notes like "(optional)" are part of the name.
    Whether the size is a weight, a volume or a length is the caller's to
    read.
    """
    if index >= len(tokens):
        return index, None
    if tokens[index].startswith("("):
        for end in range(index, len(tokens)):
            if tokens[end].endswith(")"):
                return end + 1, " ".join(tokens[index : end + 1])
        return index, None  # Unclosed: leave the text alone.
    # The same size without its brackets: "22-ounce" or "15 oz".
    if _BARE_SIZE.match(tokens[index]):
        return index + 1, tokens[index]
    if (
        index + 1 < len(tokens)
        and re.fullmatch(r"\d+(?:\.\d+)?", tokens[index])
        and _SIZE_UNIT.match(tokens[index + 1])
        and index + 2 < len(tokens)
        and is_unit(tokens[index + 2].rstrip(","))
    ):
        return index + 2, f"{tokens[index]} {tokens[index + 1]}"
    return index, None


def _read_length(text: str) -> float | None:
    """Inches, as in "2-inch" or "(1 inch)", or None."""
    match = _LENGTH.match(text.strip())
    return _token_to_number(match.group(1)) if match else None


def _read_number(tokens: list[str], index: int) -> tuple[float | None, int]:
    """The number at `index` - whole, fraction or mixed - and the index past it.

    A mixed number is a whole and a fraction, "1 1/2" or "1 ½". A second
    whole number is something else - "2 15 oz cans" is two cans - and is
    left where it is.
    """
    value = _token_to_number(tokens[index]) if index < len(tokens) else None
    if value is None:
        return None, index
    index += 1
    if not _is_fraction(tokens[index - 1]) and index < len(tokens) and _is_fraction(tokens[index]):
        value += _token_to_number(tokens[index]) or 0
        index += 1
    return value, index


def _range_end(tokens: list[str], index: int) -> int | None:
    """Index past the high end of a range starting at `index` - "- 2", "to 1
    1/2" - or None when there is no range there."""
    if index < len(tokens) and tokens[index].lower() in _RANGE_WORDS:
        high, after = _read_number(tokens, index + 1)
        if high is not None:
            return after
    return None


def _past_piece_word(tokens: list[str], index: int) -> int:
    """Index past "piece", "knob of" and the like, or `index` if none is there."""
    if index < len(tokens) and tokens[index].lower().rstrip(",") in _PIECE_WORDS:
        index += 1
        if index < len(tokens) and tokens[index].lower() == "of":
            index += 1
    return index


def _inch_pieces(quantity: float) -> str:
    """The note on a length, which is read as so many inch-long pieces: a
    count says that, and nutrition and pricing can weigh a count, where they
    could weigh no length. "2 inches ginger" is 2 of "ginger (inch pieces)"."""
    return "inch piece" if quantity == 1 else "inch pieces"


def _joined(tokens: list[str]) -> str:
    """A number's tokens as a recipe writes them: "1 ½" is "1½"."""
    return re.sub(rf"(\d) ([{_GLYPHS}])", r"\1\2", " ".join(tokens))


def _normalized(text: str) -> str:
    """The line respaced so each number, dash and unit is a token of its own."""
    # "one 14-ounce can" -> "1 14-ounce can".
    text = _LEADING_NUMBER_WORD.sub(lambda m: f"{_NUMBER_WORDS[m[1].lower()]} ", text)
    # "1½" -> "1 ½".
    text = re.sub(rf"(\d)([{_GLYPHS}])", r"\1 \2", text)
    # A size with a mixed number is one size: "1 1/2-inch piece" is a piece
    # one and a half inches long, not one half-inch piece.
    text = re.sub(
        rf"^(\d+)\s+(\d+/\d+|[{_GLYPHS}])-(?:inch|in)\b\.?(?=\s+(?:piece|knob|chunk)\b)",
        lambda m: f"1 {int(m[1]) + (_token_to_number(m[2]) or 0):g}-inch",
        text,
        flags=re.IGNORECASE,
    )
    # A length with no count before it is the amount: "1-inch piece ginger".
    text = re.sub(
        rf"^(\d+(?:\.\d+)?|\d+/\d+|[{_GLYPHS}])-(?:inch|in)\b\.?(?=\s+(?:piece|knob|chunk)s?\b)",
        r"\1 inch",
        text,
        flags=re.IGNORECASE,
    )
    # Ranges "1-2", "½–1", "1 ½-2" -> "1 - 2", so each end is a number.
    text = re.sub(rf"([\d{_GLYPHS}])\s*[-–—]\s*(?=[\d{_GLYPHS}])", r"\1 - ", text)
    # ...and a range that repeats its unit: "1/2 tbsp.-1 tbsp.".
    text = re.sub(
        rf"\b([A-Za-z]+)(\.?)[-–—](?=[\d{_GLYPHS}])",
        lambda m: f"{m[1]}{m[2]} - " if is_unit(m[1]) else m[0],
        text,
    )
    # Metric-style glued units: "350g flour" / "250ml milk" -> "350 g flour".
    return re.sub(r"(\d)(g|kg|ml|l|oz|lb|lbs|tsp|tbsp)\b", r"\1 \2", text, flags=re.IGNORECASE)


def _is_amount(word: str) -> bool:
    return _token_to_number(word) is not None or re.fullmatch(
        r"\d+(?:\.\d+)?(?:g|kg|ml|l|oz|lb)", word
    ) is not None


def _measure_only(text: str) -> bool:
    words = [w for w in re.split(r"[\s/,]+", text.strip().lower()) if w]
    bare = [w.rstrip(".") for w in words]
    # A glued measure like "200g" is both an amount and a weight.
    has_unit = any(
        w in _WEIGHT_VOLUME_WORDS or (re.fullmatch(r"\d+(?:\.\d+)?[a-z]+", w) and _is_amount(w))
        for w in bare
    )
    return has_unit and all(
        _is_amount(w) or w in _WEIGHT_VOLUME_WORDS or w in _MEASURE_CONNECTORS for w in bare
    )


def _read_measure(text: str) -> tuple[float, str] | None:
    """One amount and its unit, as in "1 teaspoon" or "about 1 1/2 cups".

    None for anything else, two measures included ("about 1.5 cup/200 g"):
    which of them is the amount is a guess.
    """
    words = text.split()
    while words and words[0].lower().rstrip(".") in {"about", "approximately", "approx"}:
        words = words[1:]
    if len(words) not in (2, 3) or words[-1].lower().rstrip(".") not in _WEIGHT_VOLUME_WORDS:
        return None
    numbers = [_token_to_number(word) for word in words[:-1]]
    if None in numbers or (len(numbers) == 2 and not _is_fraction(words[1])):
        return None
    return sum(numbers), words[-1].lower().rstrip(".")


def _lift_measure(name: str) -> tuple[float, str, str] | None:
    """The amount of a line that gives it only in a bracket, and the name left.

    "Kosher salt (1 teaspoon)" is a teaspoon of kosher salt. Only for one
    bracket holding one measure: with two, the cook is left to read them.
    """
    brackets = [m for m in _BRACKET.finditer(name) if _measure_only(m.group(1))]
    if len(brackets) != 1:
        return None
    measure = _read_measure(brackets[0].group(1))
    if measure is None:
        return None
    bracket = brackets[0]
    return *measure, name[: bracket.start()] + name[bracket.end() :]


def _drop_repeated_measures(name: str) -> str:
    """Drop brackets that only repeat the amount, innermost first."""
    while True:
        cleaned = _BRACKET.sub(lambda m: "" if _measure_only(m.group(1)) else m.group(0), name)
        cleaned = re.sub(r"\s*\(\s*\)", "", cleaned)
        if cleaned == name:
            return name
        name = cleaned


def _note_after_name(name: str) -> str:
    """A note before the name goes after it: "(uncooked) bacon" is bacon."""
    match = re.match(r"^\(([^()]*)\)\s*(.+)$", name)
    if not match:
        return name
    note, rest = match.group(1).strip(), match.group(2).strip()
    if rest.endswith(")") and "(" in rest:
        at = rest.rfind("(")
        return f"{rest[: at + 1]}{note}, {rest[at + 1 :]}"
    return f"{rest} ({note})"


def _aside_as_note(name: str) -> str:
    """An aside after a dash is a note: "lean ground turkey – I used 93%" is
    lean ground turkey, and left in the name it became part of what is bought.
    Only a dash outside every bracket counts."""
    for match in _ASIDE.finditer(name):
        before, after = name[: match.start()].strip(), name[match.end() :].strip()
        if before and after and before.count("(") == before.count(")"):
            return f"{before} ({after})"
    return name


def _flatten_notes(name: str) -> str:
    """A bracket inside a note becomes part of the note, innermost first:
    "(for serving (romaine may be subbed))" is "(for serving, romaine may be
    subbed)". A note holds one level of brackets, and a reader that takes
    the first closing bracket as the note's end cut nested ones in two."""
    while True:
        flat = _NESTED.sub(
            lambda m: "("
            + ", ".join(p for p in (m[1].strip(" ,;"), m[2].strip(), m[3].strip(" ,;")) if p)
            + ")",
            name,
        )
        if flat == name:
            return name
        name = flat


def _with_note(name: str, note: str) -> str:
    """`note` put in the name: first in its last bracket, else before its
    first comma, which is where the preparation starts, else at the end."""
    if name.endswith(")") and "(" in name:
        at = name.rfind("(")
        return f"{name[: at + 1]}{note}, {name[at + 1 :]}"
    head, comma, tail = name.partition(",")
    if comma and head.strip():
        return f"{head.rstrip()} ({note}),{tail}"
    return f"{name} ({note})" if name else name


def _each_size(name: str) -> tuple[float, str] | None:
    """The size a note gives each piece - "(about 8 oz each)" - or None.

    Only from one bracket that gives one: with two, which is meant is a
    guess."""
    found = [
        match
        for bracket in _BRACKET.finditer(name)
        for match in _EACH.finditer(bracket.group(1))
    ]
    if len(found) != 1:
        return None
    size = _token_to_number(found[0].group(1))
    return (size, found[0].group(2).lower()) if size else None


def _clean_name(name: str, measured: bool) -> str:
    """The name with what is not the ingredient taken out of it.

    A bracket holding only a measure repeats the line's amount, and goes,
    but only on a line that has one: on a line without, it is the only
    amount the cook has, and stays when it could not be read as the amount.
    """
    # Footnote marks point at a note the line lost: "ancho chili powder**".
    name = name.replace("*", "")
    # A note the page wrapped twice is one note: "shallots ((thinly sliced))".
    name = re.sub(r"\(\s*\(([^()]*)\)\s*\)", r"(\1)", name)
    if measured:
        name = _drop_repeated_measures(name)
    name = _flatten_notes(name)
    # Space just inside a bracket: "garlic clove (minced )".
    name = re.sub(r"\(\s+", "(", re.sub(r"\s+\)", ")", name))
    # How it is measured, not what it is: "firmly packed brown sugar".
    name = re.sub(r"^(?:(?:firmly|loosely|lightly|tightly)\s+)?packed\s+", "", name, flags=re.I)
    return _note_after_name(name.strip())


def _is_measure(unit: str | None) -> bool:
    """Whether a unit is a weight or a volume."""
    found = amount(1, unit) if unit else None
    return found is not None and found.dimension != COUNT


def parse_ingredient_line(line: str) -> IngredientIn:
    """Best-effort split of "1 ½ cups flour" into quantity/unit/name.

    A range is read at its low end and kept in the name, so the cook still
    sees it: "2-3 tbsp. oil" is 2 tbsp of "oil (2-3 tbsp)". A count of
    pieces of a stated size is the size times the count, likewise kept: "4
    5-ounce salmon fillets" is 20 ounces of "salmon fillets (4 5-ounce)".

    The line is kept on the result as `source_line`, so a better parser can
    be run over it later without importing the recipe again.
    """
    text = _strip_html(line)
    suffix = ""
    label = _LABEL.match(text)
    if label:
        if label.group(1).strip().casefold() == "optional":
            suffix = " (optional)"
        text = text[label.end() :]
    tokens = _normalized(text).split()

    quantity, index = _read_number(tokens, 0)
    # What the name keeps of the amount that the quantity cannot say.
    notes: list[str] = []
    unit: str | None = None
    # The container a package size came in, which is what a line that names
    # nothing else is about: "1 (15 oz) can" is a can, not an ingredient "oz".
    container: str | None = None
    if quantity is not None:
        low = _joined(tokens[:index])
        count = low
        # "1 - 2 cups" / "1 to 2 cups": keep the lower bound.
        if (end := _range_end(tokens, index)) is not None:
            count = f"{low}-{_joined(tokens[index + 1 : end])}"
            index = end
        ranged = count != low
        size_end, size_text = _size_span(tokens, index)
        length = _read_length(size_text) if size_text else None
        if index < len(tokens) and tokens[index].lower() in _INCH_WORDS:
            if _past_piece_word(tokens, index + 1) > index + 1 or quantity <= _LONGEST_PIECE:
                # "1 inch fresh ginger": so many inches of it.
                index = _past_piece_word(tokens, index + 1)
                notes.append(f"{count} inches" if ranged else _inch_pieces(quantity))
            else:
                # "6 inch sub rolls": the size of each, with how many unsaid.
                index += 1
                notes.append(f"{count}-inch")
                quantity = None
            ranged = False
        elif length is not None and _past_piece_word(tokens, size_end) > size_end:
            # "2 1-inch pieces ginger": a count of pieces each so long.
            quantity *= length
            index = _past_piece_word(tokens, size_end)
            ranged = False
            notes.append(_inch_pieces(quantity))
        else:
            index = size_end
            size = _read_size(size_text) if size_text else None
            unit, index = _read_unit(tokens, index)
            # "1/2 tbsp. - 1 tbsp.": a range that says its unit twice.
            if (
                unit is not None
                and not ranged
                and (end := _range_end(tokens, index)) is not None
                and end < len(tokens)
                and canonical_unit(tokens[end]) == canonical_unit(unit)
            ):
                count = f"{low}-{_joined(tokens[index + 1 : end])}"
                ranged = True
                index = end + 1
            # "1/2 cup + 2 tablespoons": one amount, written in two units.
            if _is_measure(unit) and index < len(tokens) and tokens[index].lower() in _PLUS_WORDS:
                more, after = _read_number(tokens, index + 1)
                extra, past = _read_unit(tokens, after)
                total = amount(quantity, unit)
                added = amount(more, extra) if extra else None
                if total and added and added.dimension == total.dimension:
                    quantity = round(quantity * (total.base + added.base) / total.base, 6)
                    index = past
            # The same size in brackets after its container: "1 can (15
            # ounces)". One that is not a weight, "(8 inch)", stays in the
            # name as before.
            if (
                size is None
                and is_container(unit)
                and index < len(tokens)
                and tokens[index].startswith("(")
            ):
                after, bracketed = _size_span(tokens, index)
                size = _read_size(bracketed) if bracketed else None
                if size is not None:
                    index = after
            # A package size before its container is the amount wanted: "2 (15
            # oz) cans" is 30 oz, which a package can be matched against and
            # nutrition can weigh, where "2 cans" can be neither. The container
            # word is then noise in the name.
            if size is not None and is_container(unit):
                container = unit
                quantity, unit = quantity * size[0], size[1]
            # So is a size each piece is: "4 5-ounce salmon fillets" is 20
            # ounces. How many, and how big, stay in the name for the cook.
            elif size is not None and not _is_measure(unit):
                pieces = " ".join(p for p in (count, (size_text or "").strip("()"), unit) if p)
                notes.append(pieces.removeprefix("1 ") if count == "1" else pieces)
                quantity, unit = quantity * size[0], size[1]
                ranged = False
            # "15 oz can black beans": a container after a weight is noise.
            elif (
                unit in _SIZE_UNITS
                and index < len(tokens)
                and is_container(tokens[index].rstrip(","))
            ):
                container = tokens[index].lower().rstrip(".,")
                index += 1
        if ranged:
            notes.insert(0, f"{count} {unit}" if unit else count)

    name = " ".join(tokens[index:]).strip()
    if name.lower().startswith("of "):
        name = name[3:]
    # Sites like Budget Bytes annotate prices: "lo mein noodles ($1.30)".
    name = re.sub(r"\(\s*\$[^)]*\)", "", name)
    name = _aside_as_note(name)
    if quantity is None and (lifted := _lift_measure(name)) is not None:
        quantity, unit, name = lifted
    name = _clean_name(name, measured=quantity is not None)
    # "4 salmon filets (4 to 6 ounces each)" is 16 ounces, as "4 4-ounce" is.
    if quantity is not None and unit is None and (each := _each_size(name)) is not None:
        quantity, unit = quantity * each[0], each[1]
    name = re.sub(r"\s+", " ", name).strip(" ,")
    # A range in the name was spaced out to be read; put it back together.
    name = re.sub(rf"([\d{_GLYPHS}]) - (?=[\d{_GLYPHS}])", r"\1-", name)
    for note in reversed(notes):
        name = _with_note(name, note)
    if not name and container:
        name = container
    elif not name:
        # Line was only a quantity/unit ("1 pinch"): treat the unit as the name.
        name, unit = (unit or text), None
    name = (name + suffix)[:200]
    return IngredientIn(
        name=name, quantity=quantity, unit=unit, source_line=_strip_html(line)[:300] or None
    )


def _read_unit(tokens: list[str], index: int) -> tuple[str | None, int]:
    """The unit at `index`, past any modifiers before it, and the index past
    it; or None and `index` unchanged when no unit is there."""
    # Step over any modifiers, but only commit to that if a unit follows.
    after = index
    while after < len(tokens) and tokens[after].lower().rstrip(".,") in UNIT_MODIFIERS:
        after += 1
    if after >= len(tokens):
        return None, index
    candidate = tokens[after].lower().rstrip(".,")
    following = after + 1
    if (
        candidate in _FLUID
        and following < len(tokens)
        and is_unit(f"fl {tokens[following].rstrip(',')}")
    ):
        return f"{candidate} {tokens[following].lower().rstrip('.,')}", following + 1
    if is_unit(candidate):
        return candidate, following
    return None, index


def parse_recipe_html(
    html: str, source_url: str, known_tags: Collection[str] = ()
) -> RecipeDraft:
    """The page's recipe as a draft for the form.

    `known_tags` are the tags already in the recipe box, which the suggested
    tags are spelled against (see `suggest_tags`). They are handed in rather
    than looked up, so parsing stays a function of its arguments and never
    touches the database; the routes that have a session read them.
    """
    soup = BeautifulSoup(html, "html.parser")
    recipe: dict | None = None
    for script in soup.find_all("script", type="application/ld+json"):
        raw = script.string or script.get_text()
        if not raw:
            continue
        try:
            data = json.loads(raw, strict=False)
        except json.JSONDecodeError:
            continue
        recipe = _find_recipe_node(data)
        if recipe:
            break
    if not recipe:
        raise RecipeNotFound(
            "No structured recipe found on that page (missing schema.org Recipe data)"
        )

    title = recipe.get("name")
    if not isinstance(title, str) or not title.strip():
        raise RecipeNotFound("Recipe data on that page has no title")

    raw_description = recipe.get("description")
    description = _strip_html(raw_description) if isinstance(raw_description, str) else ""
    if not description:
        description = _meta_description(soup)

    ingredients_raw = recipe.get("recipeIngredient") or recipe.get("ingredients") or []
    if isinstance(ingredients_raw, str):
        ingredients_raw = [ingredients_raw]

    prep = _parse_iso_minutes(recipe.get("prepTime"))
    cook = _parse_iso_minutes(recipe.get("cookTime"))
    if cook is None:
        total = _parse_iso_minutes(recipe.get("totalTime"))
        if total is not None:
            cook = max(total - (prep or 0), 0) or None

    return RecipeDraft(
        title=_strip_html(title)[:200],
        description=description,
        instructions=_parse_instructions(recipe.get("recipeInstructions")),
        prep_minutes=prep,
        cook_minutes=cook,
        servings=parse_servings(recipe.get("recipeYield")),
        ingredients=[
            parse_ingredient_line(line)
            for line in ingredients_raw
            if isinstance(line, str) and line.strip()
        ],
        tags=suggest_tags(
            tag_names(recipe.get("recipeCategory")) + tag_names(recipe.get("recipeCuisine")),
            tag_names(recipe.get("keywords")),
            known_tags,
        ),
        meals=meals_from_categories(tag_names(recipe.get("recipeCategory"))),
        image_url=_parse_image(recipe.get("image")),
        source_url=source_url,
    )
