import uvicorn

from app.core.config import get_settings
from app.observability.logging import configure_logging


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    uvicorn.run(
        "app.main:app",
        host=settings.retrieval_http_host,
        port=settings.retrieval_http_port,
        workers=1,
        http="h11",
        h11_max_incomplete_event_size=settings.retrieval_http_h11_max_incomplete_event_size,
        limit_concurrency=settings.retrieval_http_max_concurrency,
        backlog=settings.retrieval_http_backlog,
        timeout_keep_alive=settings.retrieval_http_keepalive_seconds,
        timeout_graceful_shutdown=settings.retrieval_http_graceful_shutdown_seconds,
        proxy_headers=False,
        access_log=False,
        server_header=False,
        date_header=False,
        use_colors=False,
        log_config=None,
        lifespan="on",
    )


if __name__ == "__main__":
    main()
