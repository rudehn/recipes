"""The cap on a fetched page, counted after decompression.

As with photos (test_image_limits), the point is that an oversized body is
abandoned rather than read whole, so these assert on how much was taken.
"""

import gzip
import json

from app.config import MAX_PAGE_BYTES
from app.services.images import CHUNK_BYTES
from tests.fakeweb import Body
from tests.test_import import SAMPLE_HTML

URL = "https://recipes.example/pie"
TOO_LARGE = "That page is too large to read."
CHUNK = b"x" * CHUNK_BYTES


async def import_page(client):
    return await client.post("/api/import/recipe", json={"url": URL})


def assert_too_large(resp):
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"] == TOO_LARGE


async def test_a_page_stops_being_read_once_past_the_cap(client, web):
    body = Body(CHUNK, (MAX_PAGE_BYTES // CHUNK_BYTES) * 10)
    web.page(URL, content=body)
    assert_too_large(await import_page(client))
    assert body.taken * CHUNK_BYTES <= MAX_PAGE_BYTES + CHUNK_BYTES


async def test_a_declared_oversize_page_is_not_read(client, web):
    body = Body(CHUNK, 1000)
    web.page(URL, content=body, headers={"content-length": str(MAX_PAGE_BYTES + 1)})
    assert_too_large(await import_page(client))
    assert body.taken == 0


async def test_the_cap_counts_what_a_page_decompresses_to(client, web):
    packed = gzip.compress(b"x" * (MAX_PAGE_BYTES + 1))
    assert len(packed) < MAX_PAGE_BYTES // 100
    web.page(URL, content=Body(packed, 1), headers={"content-encoding": "gzip"})
    assert_too_large(await import_page(client))


async def test_a_page_compressed_twice_over_is_not_unpacked(client, web):
    """Each layer multiplies what one chunk can expand to."""
    body = Body(gzip.compress(gzip.compress(SAMPLE_HTML.encode())), 1)
    web.page(URL, content=body, headers={"content-encoding": "gzip, gzip"})
    assert (await import_page(client)).status_code == 502
    assert body.taken == 0


async def test_a_compressed_page_under_the_cap_is_read(client, web):
    packed = gzip.compress(SAMPLE_HTML.encode())
    web.page(URL, content=Body(packed, 1), headers={"content-encoding": "gzip"})
    resp = await import_page(client)
    assert resp.status_code == 200, resp.text
    assert resp.json()["title"] == "Classic Banana Bread"


async def test_a_redirects_own_body_is_never_read(client, web):
    """httpx reads a redirect's body whole before following it."""
    body = Body(CHUNK, 1000)
    web.redirect(URL, "https://recipes.example/moved", content=body)
    web.page("https://recipes.example/moved", SAMPLE_HTML)
    resp = await import_page(client)
    assert resp.status_code == 200, resp.text
    assert body.taken == 0


async def test_search_drops_an_oversized_page_and_search_answer(client, web):
    good = "https://www.budgetbytes.com/banana-bread/"
    huge = "https://www.budgetbytes.com/huge-banana-bread/"
    hits = [{"url": u, "title": "Banana bread"} for u in (huge, good)]
    web.page(
        "https://www.budgetbytes.com/wp-json/wp/v2/search", content=json.dumps(hits).encode()
    )
    endless = Body(CHUNK, 100_000)
    web.page("https://cookieandkate.com/wp-json/wp/v2/search", content=endless)
    web.page(good, SAMPLE_HTML)
    web.page(huge, content=Body(CHUNK, (MAX_PAGE_BYTES // CHUNK_BYTES) * 10))

    resp = await client.post("/api/import/search", json={"query": "banana bread"})

    assert resp.status_code == 200, resp.text
    assert [r["source_url"] for r in resp.json()] == [good]
    assert endless.taken * CHUNK_BYTES <= MAX_PAGE_BYTES + CHUNK_BYTES
