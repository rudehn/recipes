"""Addresses a user supplies must not reach the network the server sits on.

The refusal is asked about through the three things that follow such an
address: importing a page, attaching a photo by link, and the search, which
follows links other sites hand it.
"""

import asyncio
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.services.fetch import public_client
from tests.fakeweb import PUBLIC_IP
from tests.test_image_limits import PNG_BYTES, make_recipe
from tests.test_import import SAMPLE_HTML

REFUSED = "That address is on a private network, so it was not fetched."


@pytest.fixture
def local_server():
    """A real server on loopback, standing for anything on the inside."""
    hits: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(self.path)
            png = self.path.endswith(".png")
            body = PNG_BYTES if png else SAMPLE_HTML.encode()
            self.send_response(200)
            self.send_header("content-type", "image/png" if png else "text/html")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield server.server_address[1], hits
    server.shutdown()
    server.server_close()


async def import_page(client, url):
    return await client.post("/api/import/recipe", json={"url": url})


def assert_refused(resp):
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == REFUSED


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "2130706433", "0x7f000001", "127.1"])
async def test_import_does_not_reach_a_server_on_loopback(client, local_server, host):
    port, hits = local_server
    assert_refused(await import_page(client, f"http://{host}:{port}/recipe"))
    assert hits == []


async def test_photo_link_does_not_reach_a_server_on_loopback(client, local_server, images_dir):
    port, hits = local_server
    recipe_id = await make_recipe(client)
    before = set(images_dir.iterdir())
    resp = await client.post(
        f"/api/recipes/{recipe_id}/image-from-url",
        json={"url": f"http://127.0.0.1:{port}/photo.png"},
    )
    assert_refused(resp)
    assert hits == []
    assert set(images_dir.iterdir()) == before


@pytest.mark.parametrize(
    "host",
    [
        "10.0.0.1",
        "172.16.0.1",
        "192.168.0.1",
        "100.64.0.1",
        "169.254.169.254",
        "0.0.0.0",
        "224.0.0.1",
        "255.255.255.255",
        "[::1]",
        "[::]",
        "[fc00::1]",
        "[fd12:3456::1]",
        "[fe80::1]",
        "[fec0::1]",
        "[ff0e::1]",
        "[::127.0.0.1]",
        "[::ffff:127.0.0.1]",
        "[::ffff:10.0.0.1]",
        "[2002:a00:1::]",
        "[64:ff9b::a00:1]",
        "[64:ff9b:1::a00:1]",
    ],
)
async def test_import_refuses_an_address_that_is_not_public(client, web, host):
    assert_refused(await import_page(client, f"http://{host}/recipe"))
    assert web.sent == []


@pytest.mark.parametrize(
    "target",
    [
        "http://10.0.0.1/admin",
        "http://2130706433/admin",
        "http://0x7f.1/admin",
        "http://017700000001/admin",
        "http://[::ffff:a00:1]/admin",
    ],
)
async def test_a_redirect_from_public_to_private_is_refused(client, web, target):
    web.redirect("https://recipes.example/pie", target)
    assert_refused(await import_page(client, "https://recipes.example/pie"))
    assert [s.address for s in web.sent] == [PUBLIC_IP]


async def test_a_redirect_to_a_name_that_resolves_inward_is_refused(client, web, local_server):
    port, hits = local_server
    web.redirect("https://recipes.example/pie", f"http://inside.example:{port}/admin")
    web.name("inside.example", "127.0.0.1")
    assert_refused(await import_page(client, "https://recipes.example/pie"))
    assert hits == []


async def test_a_redirect_to_another_scheme_is_refused(client, web):
    web.redirect("https://recipes.example/pie", "ftp://recipes.example/pie")
    resp = await import_page(client, "https://recipes.example/pie")
    assert resp.status_code == 400, resp.text
    assert resp.json()["detail"] == "Only http and https addresses can be fetched."
    assert len(web.sent) == 1


async def test_a_name_with_any_private_address_is_refused(client, web):
    web.page("https://both.example/pie", SAMPLE_HTML)
    web.names["both.example"] = [[PUBLIC_IP, "192.168.0.1"]]
    assert_refused(await import_page(client, "https://both.example/pie"))
    assert web.sent == []


async def test_the_address_checked_is_the_one_connected_to(client, web):
    """One lookup, so there is no second answer to differ from the first."""
    web.name("turncoat.example", PUBLIC_IP)
    web.name("turncoat.example", "127.0.0.1")
    web.page("https://turncoat.example/pie", SAMPLE_HTML)

    resp = await import_page(client, "https://turncoat.example/pie")

    assert resp.status_code == 200, resp.text
    assert web.lookups == ["turncoat.example"]
    [sent] = web.sent
    assert (sent.address, sent.host, sent.sni) == (
        PUBLIC_IP,
        "turncoat.example",
        "turncoat.example",
    )


async def test_the_next_address_is_tried_when_one_does_not_answer(client, web):
    web.name("two.example", "93.184.215.1", "2606:4700::1111")
    web.page("https://two.example/pie", SAMPLE_HTML)
    web.down.add("93.184.215.1")

    resp = await import_page(client, "https://two.example/pie")

    assert resp.status_code == 200, resp.text
    assert [s.address for s in web.sent] == ["93.184.215.1", "2606:4700::1111"]


async def test_a_name_that_does_not_resolve_could_not_be_fetched(client, web):
    resp = await import_page(client, "https://nowhere.example/pie")
    assert resp.status_code == 502
    assert resp.json()["detail"].startswith("Could not fetch that page")


async def test_names_sharing_an_address_do_not_share_connections(web):
    """A connection's certificate was checked for one name only."""
    web.page("https://one.example/", "1")
    web.page("https://other.example/", "2")
    async with public_client() as client:
        await asyncio.gather(
            client.get("https://one.example/"), client.get("https://other.example/")
        )
    assert len({s.pool for s in web.sent}) == 2


async def test_a_proxy_in_the_environment_is_not_used(monkeypatch, web):
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("ALL_PROXY", "http://127.0.0.1:1")
    web.page("https://one.example/", "1")
    async with public_client() as client:
        assert not client.trust_env
        assert (await client.get("https://one.example/")).text == "1"


async def test_search_does_not_follow_a_link_inward(client, web, local_server):
    port, hits = local_server
    good = "https://www.budgetbytes.com/banana-bread/"
    web.page(
        "https://www.budgetbytes.com/wp-json/wp/v2/search",
        content=(
            f'[{{"url": "http://127.0.0.1:{port}/banana-bread", "title": "Banana bread"}},'
            f'{{"url": "{good}", "title": "Banana bread"}}]'
        ).encode(),
    )
    web.page(good, SAMPLE_HTML)

    resp = await client.post("/api/import/search", json={"query": "banana bread"})

    assert resp.status_code == 200, resp.text
    assert [r["source_url"] for r in resp.json()] == [good]
    assert hits == []
