import os
from dataclasses import dataclass


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


@dataclass(frozen=True)
class Settings:
    token: str
    max_file_bytes: int = 50 * 1024 * 1024
    max_pages: int = 150
    timeout_s: float = 540
    max_concurrent: int = 1
    max_queued: int = 4
    ocr: bool = True
    url_host_suffixes: tuple[str, ...] = (".convex.cloud",)

    @staticmethod
    def from_env() -> "Settings":
        token = os.environ.get("DOCLING_TOKEN", "")
        if len(token) < 16:
            raise RuntimeError("DOCLING_TOKEN must be set and have at least 16 characters.")
        suffixes = tuple(
            s.strip()
            for s in os.environ.get("DOCLING_URL_HOST_SUFFIXES", ".convex.cloud").split(",")
            if s.strip()
        )
        return Settings(
            token=token,
            max_file_bytes=_int("DOCLING_MAX_FILE_BYTES", 50 * 1024 * 1024),
            max_pages=_int("DOCLING_MAX_PAGES", 150),
            timeout_s=_int("DOCLING_TIMEOUT_S", 540),
            max_concurrent=_int("DOCLING_MAX_CONCURRENT", 1),
            max_queued=_int("DOCLING_MAX_QUEUED", 4),
            ocr=os.environ.get("DOCLING_OCR", "true").lower() != "false",
            url_host_suffixes=suffixes,
        )
