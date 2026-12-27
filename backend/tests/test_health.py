"""/api/health answers for the database, not only for the process.

The database is swapped for one that is not there, or one that accepts a
connection and then says nothing, which is what a stopped or wedged Postgres
looks like from here.
"""

import asyncio
import time

import pytest
from sqlalchemy.ext.asyncio import create_async_engine

from app import main


@pytest.fixture
def database(monkeypatch):
    """Point the health check at the Postgres on ``port``, and back again."""

    def at(port: int) -> None:
        url = f"postgresql+asyncpg://someone:secret@127.0.0.1:{port}/recipes"
        monkeypatch.setattr(main, "engine", create_async_engine(url))

    yield at


def assert_unavailable(resp):
    assert resp.status_code == 503, resp.text
    assert resp.json() == {"detail": "The database is not answering."}


async def test_health_is_ok_when_the_database_answers(client):
    resp = await client.get("/api/health")
    assert (resp.status_code, resp.json()) == (200, {"status": "ok"})


async def test_health_is_503_when_the_database_is_down_and_recovers(
    client, database, monkeypatch
):
    working = main.engine
    database(1)
    assert_unavailable(await client.get("/api/health"))

    monkeypatch.setattr(main, "engine", working)
    assert (await client.get("/api/health")).status_code == 200


async def test_health_does_not_wait_on_a_database_that_says_nothing(
    client, database, monkeypatch
):
    held: list[asyncio.StreamWriter] = []
    server = await asyncio.start_server(lambda _, writer: held.append(writer), "127.0.0.1", 0)
    monkeypatch.setattr(main, "HEALTH_TIMEOUT", 0.3)
    database(server.sockets[0].getsockname()[1])

    started = time.monotonic()
    resp = await client.get("/api/health")

    assert_unavailable(resp)
    assert time.monotonic() - started < 3
    for writer in held:
        writer.close()
    server.close()
