from __future__ import annotations

import uvicorn

from services.voice_server.config import Settings


def main() -> None:
    settings = Settings.from_env()
    settings.prepare()
    uvicorn.run(
        "services.voice_server.app:create_app",
        factory=True,
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level.lower(),
        timeout_keep_alive=settings.keep_alive_seconds,
        access_log=False,
    )


if __name__ == "__main__":
    main()
