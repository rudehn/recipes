import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from .config import IMAGES_DIR
from .db import engine
from .migrations import run_migrations
from .routes import (
    cart,
    grocery,
    import_recipe,
    ingredients,
    labels,
    meal_plan,
    nutrition,
    pantry,
    pricing,
    recipe_ingredients,
    recipes,
)

# Uvicorn only installs handlers on its own loggers, so without this the app's
# own records - including what the migration step did - go nowhere.
logging.basicConfig(
    level=logging.INFO, format="%(levelname)-8s %(name)s: %(message)s"
)
log = logging.getLogger(__name__)

# How long the health check waits for the database before calling it gone.
HEALTH_TIMEOUT = 3.0


@asynccontextmanager
async def lifespan(app: FastAPI):
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    await run_migrations()
    yield
    await engine.dispose()


app = FastAPI(title="Recipes", lifespan=lifespan)

api = FastAPI(title="Recipes API")
api.include_router(recipes.router)
api.include_router(labels.router)
api.include_router(meal_plan.router)
api.include_router(pantry.router)
api.include_router(ingredients.router)
api.include_router(grocery.router)
api.include_router(import_recipe.router)
api.include_router(pricing.router)
api.include_router(cart.router)
api.include_router(nutrition.router)
api.include_router(recipe_ingredients.router)


@api.get("/health")
async def health():
    """Whether the app can do its work, which all of it needs the database
    for. The reason it cannot is for the log, not the caller."""
    try:
        async with asyncio.timeout(HEALTH_TIMEOUT), engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    except Exception as exc:
        log.warning("Health check could not reach the database: %r", exc)
        raise HTTPException(status_code=503, detail="The database is not answering.")
    return {"status": "ok"}


app.mount("/api/images", StaticFiles(directory=IMAGES_DIR, check_dir=False))
app.mount("/api", api)
