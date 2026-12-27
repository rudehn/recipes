"""A stand-in for the internet, faked as low as it can be.

Name lookups are answered from a table, and requests are answered where httpx
would put them on the wire, so everything above that - redirects, the address
checks, the size caps - is the real code. Nothing here opens a connection,
except to a loopback address, which is passed through to whatever a test is
really listening with.
"""

import socket
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass

import httpx

PUBLIC_IP = "93.184.215.14"


@dataclass
class Sent:
    """One request as it would have gone on the wire."""

    address: str
    host: str
    url: str
    sni: str | None
    pool: int
    query: str
    headers: httpx.Headers


class FakeWeb:
    def __init__(self) -> None:
        self.names: dict[str, list[list[str]]] = {"localhost": [["127.0.0.1"]]}
        self.pages: dict[str, Callable[[], httpx.Response]] = {}
        self.down: set[str] = set()
        self.sent: list[Sent] = []
        self.lookups: list[str] = []

    def name(self, host: str, *addresses: str) -> None:
        """What ``host`` resolves to. Called again, it queues what a second
        lookup would be told."""
        self.names.setdefault(host, []).append(list(addresses))

    def page(self, url: str, text: str = "", status: int = 200, **kwargs) -> None:
        """Answer ``url``. An unknown host is given a public address."""
        parsed = httpx.URL(url)
        if parsed.host not in self.names:
            self.name(parsed.host, PUBLIC_IP)
        if "content" not in kwargs:
            kwargs["content"] = text.encode()
        content = kwargs.pop("content")
        self.pages[url] = lambda: httpx.Response(
            status, content=content() if callable(content) else content, **kwargs
        )

    def redirect(self, url: str, to: str, **kwargs) -> None:
        self.page(url, status=302, headers={"location": to}, **kwargs)

    def install(self, monkeypatch) -> None:
        real_lookup = socket.getaddrinfo
        real_send = httpx.AsyncHTTPTransport.handle_async_request

        def lookup(host, port, family=0, type=0, proto=0, flags=0):
            name = host.decode() if isinstance(host, bytes) else host
            if name in self.names:
                self.lookups.append(name)
                answers = self.names[name]
                addresses = answers.pop(0) if len(answers) > 1 else answers[0]
                return [
                    entry
                    for address in addresses
                    for entry in real_lookup(address, port, family, type, proto)
                ]
            # An address however it is spelled is read by the real resolver;
            # any other name does not exist.
            return real_lookup(host, port, family, type, proto, flags | socket.AI_NUMERICHOST)

        async def send(transport, request: httpx.Request) -> httpx.Response:
            address = request.url.host
            host = request.headers["host"]
            url = f"{request.url.scheme}://{host}{request.url.raw_path.decode()}"
            url = url.split("?")[0]
            self.sent.append(
                Sent(
                    address,
                    host,
                    url,
                    request.extensions.get("sni_hostname"),
                    id(transport),
                    request.url.query.decode(),
                    request.headers,
                )
            )
            if address in ("127.0.0.1", "localhost"):
                return await real_send(transport, request)
            if address in self.down:
                raise httpx.ConnectError("no route to host", request=request)
            answer = self.pages.get(url)
            return answer() if answer else httpx.Response(404, content=b"gone")

        monkeypatch.setattr(socket, "getaddrinfo", lookup)
        monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", send)


class Body:
    """A response body that counts how much of it was actually taken."""

    def __init__(self, chunk: bytes, chunks: int):
        self.chunk = chunk
        self.chunks = chunks
        self.taken = 0

    async def __call__(self) -> AsyncIterator[bytes]:
        for _ in range(self.chunks):
            self.taken += 1
            yield self.chunk
