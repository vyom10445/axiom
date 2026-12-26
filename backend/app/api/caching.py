"""Keep API responses out of shared caches."""

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class PrivateResponsesMiddleware:
    """Mark every response as private, unless its route said something about caching itself.

    Two people asking for the same address get different answers: their own papers. A cache
    between them and the API (a host's CDN in front of it, for one) keeps answers by address,
    so it could give one person's papers to the other. A new route is safe without anyone
    having to remember this.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        async def send_private(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message).setdefault("Cache-Control", "private, no-store")
            await send(message)

        await self.app(scope, receive, send_private if scope["type"] == "http" else send)
