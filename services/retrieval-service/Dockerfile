FROM python:3.13.7-slim-bookworm AS builder

COPY --from=ghcr.io/astral-sh/uv:0.11.19 /uv /uvx /bin/
WORKDIR /build

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/build/.venv

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY app/ ./app/
RUN uv sync --locked --no-dev --no-install-project

FROM python:3.13.7-slim-bookworm AS runtime

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONHASHSEED=random

RUN groupadd --system --gid 10001 retrieval \
    && useradd --system --uid 10001 --gid retrieval --home-dir /nonexistent \
       --shell /usr/sbin/nologin retrieval

WORKDIR /app
COPY --from=builder --chown=10001:10001 /build/.venv /app/.venv
COPY --from=builder --chown=10001:10001 /build/app /app/app

USER 10001:10001
EXPOSE 8002
ENTRYPOINT ["/app/.venv/bin/python", "-m", "app.server"]
