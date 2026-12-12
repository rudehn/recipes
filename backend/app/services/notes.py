"""Notes the owner keeps on ingredients.

A note is keyed by the ingredient's key after merges, so every line that is
the ingredient shows it, whatever the recipe calls it. Reads take keys that
are already resolved; the write resolves its own, since a page opened before
a merge still names the merged-away key.
"""

from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import IngredientNote
from .identity import Identity

# The longest note the page takes: a few sentences of advice, not a recipe.
MAX_LENGTH = 2000


async def notes_for(session: AsyncSession, keys: Iterable[str]) -> dict[str, str]:
    """The notes kept on these ingredients, by key. Keys without one are absent."""
    wanted = set(keys)
    if not wanted:
        return {}
    rows = await session.execute(
        select(IngredientNote.key, IngredientNote.text).where(IngredientNote.key.in_(wanted))
    )
    return dict(rows.tuples().all())


async def set_note(session: AsyncSession, key: str, text: str) -> None:
    """Keep `text` as the ingredient's note, or remove the note when it is blank."""
    key = (await Identity.of(session)).resolve(key)
    text = text.strip()
    row = await session.get(IngredientNote, key)
    if not text:
        if row is not None:
            await session.delete(row)
    elif row is None:
        session.add(IngredientNote(key=key, text=text))
    else:
        row.text = text
    await session.commit()


async def move(session: AsyncSession, from_key: str, to_key: str) -> None:
    """Carry a merged-away ingredient's note to the one it now means.

    Where both have one, neither is the right one to drop: the merged-away
    note goes after the target's, for the owner to tidy. The caller commits.
    """
    old = await session.get(IngredientNote, from_key)
    if old is None:
        return
    new = await session.get(IngredientNote, to_key)
    if new is None:
        session.add(IngredientNote(key=to_key, text=old.text))
    else:
        new.text = f"{new.text}\n\n{old.text}"
    await session.delete(old)
