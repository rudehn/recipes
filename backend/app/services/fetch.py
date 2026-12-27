"""Fetching from addresses we did not choose.

The page to import, the photo to attach and the links a search turns up are
all named by someone else, and the server can reach things that they cannot:
itself, and whatever else is on its network. So every such fetch goes through
``public_client``, which only connects to public addresses.

Several large recipe sites (AllRecipes among them) sit behind a bot wall that
returns 403 and a JavaScript challenge page unless the request carries the
headers a browser only sends when navigating to a page. A User-Agent alone is
not enough: the wall looks for `Sec-Fetch-*` / `Upgrade-Insecure-Requests`,
which HTTP clients omit and browsers always send on a top-level navigation.
Sending them is what we are actually doing - fetching one page a user asked
for - so this describes the request honestly rather than disguising it.
"""

import asyncio
import ipaddress
import socket
from typing import Any

import httpx

from ..config import MAX_PAGE_BYTES
from .images import BodyTooLarge, declared_length_exceeds, read_capped

BROWSER_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": (
        "text/html,application/xhtml+xml,application/xml;q=0.9,"
        "application/json,*/*;q=0.8"
    ),
    "Accept-Language": "en-US,en;q=0.9",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
}

# How long an address gets to accept a connection while there is another left
# to try. The last one gets the request's whole connect timeout.
FALLBACK_CONNECT_TIMEOUT = 5.0

# IPv6 ranges that carry an IPv4 address in their low 32 bits and deliver to
# it: NAT64's well-known prefix.
_NAT64 = ipaddress.ip_network("64:ff9b::/96")
# The long-deprecated "IPv4-compatible" addresses, which some Python versions
# report as public.
_IPV4_COMPATIBLE = ipaddress.ip_network("::/96")


class RefusedAddress(httpx.RequestError):
    """The address is one we will not connect to. An ``httpx`` error, so code
    that shrugs off a failed fetch shrugs this off too; code that reports one
    catches this first, to say why."""


def _is_public(text: str) -> bool:
    """Whether ``text``, an address a lookup returned, is out on the internet.

    An IPv6 address that only wraps an IPv4 one is judged by the address
    inside, which is where the packets end up."""
    address: ipaddress.IPv4Address | ipaddress.IPv6Address = ipaddress.ip_address(text)
    if isinstance(address, ipaddress.IPv6Address):
        inner = address.ipv4_mapped or address.sixtofour
        if inner is None and address in _NAT64:
            inner = ipaddress.IPv4Address(address.packed[-4:])
        if inner is not None:
            address = inner
        elif address in _IPV4_COMPATIBLE or address.is_site_local:
            return False
    return address.is_global and not address.is_multicast


async def _public_addresses(request: httpx.Request) -> list[str]:
    """Every address of the request's host, provided they are all public.

    A name with one public and one private address is refused outright: which
    of them a connection would land on is not something to leave to chance."""
    host = request.url.raw_host.decode("ascii")
    try:
        found = await asyncio.get_running_loop().getaddrinfo(
            host, request.url.port, type=socket.SOCK_STREAM
        )
    except (OSError, UnicodeError) as exc:
        raise httpx.ConnectError(f"Could not look up {host}: {exc}", request=request)
    addresses = list(dict.fromkeys(str(entry[4][0]) for entry in found))
    if not addresses:
        raise httpx.ConnectError(f"Could not look up {host}", request=request)
    if not all(_is_public(address) for address in addresses):
        raise RefusedAddress(
            "That address is on a private network, so it was not fetched.", request=request
        )
    return addresses


class PublicOnlyTransport(httpx.AsyncBaseTransport):
    """Sends each request, redirect hops included, only to a public address.

    The name is looked up here and the connection made to the address that was
    checked, so a name server cannot give one answer to the check and another
    to the connection. The ``Host`` header still carries the name, and so does
    ``sni_hostname``, which is what the certificate is checked against.

    Connections are pooled by the address in the URL, and two names can share
    an address while a certificate is only checked for the one that opened the
    connection. So each name has a pool of its own."""

    def __init__(self) -> None:
        self._pools: dict[tuple[str, bytes, int | None], httpx.AsyncHTTPTransport] = {}

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        url = request.url
        if url.scheme not in ("http", "https"):
            raise RefusedAddress("Only http and https addresses can be fetched.", request=request)
        addresses = await _public_addresses(request)
        key = (url.scheme, url.raw_host, url.port)
        if key not in self._pools:
            self._pools[key] = httpx.AsyncHTTPTransport(trust_env=False)
        response = await self._send(self._pools[key], request, addresses)
        if response.has_redirect_location:
            # httpx reads a redirect's body whole before following it, past
            # any cap the caller reads under. Nothing wants that body.
            await response.aclose()
            headers = response.headers.copy()
            for name in ("content-encoding", "content-length", "transfer-encoding"):
                headers.pop(name, None)
            return httpx.Response(response.status_code, headers=headers, content=b"")
        return response

    async def _send(
        self,
        pool: httpx.AsyncHTTPTransport,
        request: httpx.Request,
        addresses: list[str],
    ) -> httpx.Response:
        """To the first of ``addresses`` that accepts a connection. Only a
        failure to connect moves on, so nothing is ever sent twice."""
        *others, last = addresses
        for address in others:
            try:
                return await pool.handle_async_request(
                    _aimed_at(request, address, FALLBACK_CONNECT_TIMEOUT)
                )
            except (httpx.ConnectError, httpx.ConnectTimeout):
                continue
        return await pool.handle_async_request(_aimed_at(request, last))

    async def aclose(self) -> None:
        for pool in self._pools.values():
            await pool.aclose()


def _aimed_at(
    request: httpx.Request, address: str, connect_limit: float | None = None
) -> httpx.Request:
    """``request``, to be connected to ``address``. A copy: redirects are
    resolved against the original, which keeps the name."""
    extensions = dict(request.extensions)
    extensions["sni_hostname"] = request.url.raw_host.decode("ascii")
    timeout = dict(extensions.get("timeout", {}))
    if connect_limit is not None:
        timeout["connect"] = min(timeout.get("connect") or connect_limit, connect_limit)
        extensions["timeout"] = timeout
    return httpx.Request(
        request.method,
        request.url.copy_with(host=address),
        headers=request.headers,
        stream=request.stream,
        extensions=extensions,
    )


def public_client(**settings: Any) -> httpx.AsyncClient:
    """A client for addresses someone else chose. ``trust_env`` is off so a
    proxy in the environment cannot carry a request round the checks."""
    return httpx.AsyncClient(
        transport=PublicOnlyTransport(), trust_env=False, follow_redirects=True, **settings
    )


async def read_body(response: httpx.Response, limit: int) -> bytes:
    """A streamed response's body, decompressed, raising BodyTooLarge past
    ``limit``.

    A body compressed more than once is turned away unread: the count is taken
    a chunk at a time, and each layer multiplies what one chunk expands to."""
    if len(response.headers.get_list("content-encoding", split_commas=True)) > 1:
        raise httpx.DecodingError("The response was compressed more than once")
    if declared_length_exceeds(response.headers.get("content-length"), limit):
        raise BodyTooLarge
    return await read_capped(response.aiter_bytes(), limit)


async def get_page(client: httpx.AsyncClient, url: str, **settings: Any) -> httpx.Response:
    """``client.get`` for a page or a search answer: the same response, already
    checked for an error status, its body read under MAX_PAGE_BYTES."""
    async with client.stream("GET", url, **settings) as response:
        response.raise_for_status()
        body = await read_body(response, MAX_PAGE_BYTES)
    headers = response.headers.copy()
    for name in ("content-encoding", "content-length", "transfer-encoding"):
        headers.pop(name, None)
    return httpx.Response(
        response.status_code, headers=headers, content=body, request=response.request
    )
