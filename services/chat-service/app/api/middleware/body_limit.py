"""ASGI middleware enforcing an upper bound on HTTP request body sizes."""

import json

from starlette.types import ASGIApp, Message, Receive, Scope, Send


class RequestBodyLimitMiddleware:
    """Buffer and replay bounded HTTP request bodies before app-level parsing."""

    def __init__(self, app: ASGIApp, max_body_bytes: int) -> None:
        if max_body_bytes < 1:
            raise ValueError("max_body_bytes must be positive")
        self.app = app
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = scope.get("headers", [])
        content_lengths = [
            value for name, value in headers if name.lower() == b"content-length"
        ]
        has_transfer_encoding = any(
            name.lower() == b"transfer-encoding" for name, _ in headers
        )
        if content_lengths:
            if len(content_lengths) != 1 or has_transfer_encoding:
                await self._reject(
                    send, 400, "INVALID_CONTENT_LENGTH", "Request framing is invalid."
                )
                return
            declared_length = self._parse_content_length(content_lengths[0])
            if declared_length is None:
                await self._reject(
                    send, 400, "INVALID_CONTENT_LENGTH", "Request framing is invalid."
                )
                return
            if declared_length > self.max_body_bytes:
                await self._reject(
                    send,
                    413,
                    "REQUEST_BODY_TOO_LARGE",
                    "Request body exceeds the allowed size.",
                )
                return

        messages: list[Message] = []
        total_bytes = 0
        disconnected = False
        while True:
            message = await receive()
            message_type = message.get("type")
            if message_type == "http.disconnect":
                messages.append(message)
                disconnected = True
                break
            if message_type != "http.request":
                messages.append(message)
                continue

            body = message.get("body", b"")
            total_bytes += len(body)
            if total_bytes > self.max_body_bytes:
                await self._reject(
                    send,
                    413,
                    "REQUEST_BODY_TOO_LARGE",
                    "Request body exceeds the allowed size.",
                )
                return
            messages.append(message)
            if not message.get("more_body", False):
                break

        index = 0

        async def replay_receive() -> Message:
            nonlocal index
            if index < len(messages):
                item = messages[index]
                index += 1
                return item
            if disconnected:
                return {"type": "http.disconnect"}
            return await receive()

        await self.app(scope, replay_receive, send)

    @staticmethod
    def _parse_content_length(value: bytes) -> int | None:
        value = value.strip(b" \t")
        if not value or any(byte < 48 or byte > 57 for byte in value):
            return None
        try:
            return int(value)
        except ValueError:
            return None

    @staticmethod
    async def _reject(
        send: Send, status_code: int, error_code: str, message: str
    ) -> None:
        body = json.dumps(
            {
                "successful": False,
                "data": None,
                "error": {
                    "errorCode": error_code,
                    "errorMessage": message,
                    "fieldErrors": {},
                    "code": error_code,
                    "message": message,
                    "details": {},
                },
                "success": False,
            },
            separators=(",", ":"),
        ).encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": status_code,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode("ascii")),
                    (b"cache-control", b"no-store"),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
