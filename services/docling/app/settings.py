import hashlib
import os
import re
from dataclasses import dataclass

LEGACY_CALLER = "legacy"
_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")


def _int(name: str, default: int, minimum: int = 0) -> int:
    value = int(os.environ.get(name, default))
    if value < minimum:
        raise RuntimeError(f"{name} must be at least {minimum}.")
    return value


@dataclass(frozen=True)
class Caller:
    name: str
    token_sha256: str
    max_queued: int | None = None


def _parse_callers(raw: str) -> tuple[Caller, ...]:
    callers: list[Caller] = []
    for index, entry in enumerate(e.strip() for e in raw.split(",") if e.strip()):
        where = f"DOCLING_CALLERS entry {index + 1}"
        parts = entry.split(":")
        if len(parts) not in (2, 3):
            raise RuntimeError(f"{where} must be name:sha256 or name:sha256:max_queued.")
        name, digest = parts[0], parts[1].lower()
        if not _NAME.match(name) or name == LEGACY_CALLER:
            raise RuntimeError(f"{where} has a bad name. Use a-z, 0-9 and dashes, not '{LEGACY_CALLER}'.")
        if not _SHA256.match(digest):
            raise RuntimeError(f"{where} must have a sha256 hex digest of the token.")
        limit = int(parts[2]) if len(parts) == 3 else None
        if limit is not None and limit < 1:
            raise RuntimeError(f"{where} must have a max_queued of at least 1.")
        callers.append(Caller(name, digest, limit))
    return tuple(callers)


@dataclass(frozen=True)
class Settings:
    token: str = ""
    callers: tuple[Caller, ...] = ()
    max_file_bytes: int = 50 * 1024 * 1024
    max_pages: int = 150
    max_ocr_pages: int = 50
    timeout_s: float = 540
    max_queued: int = 3
    max_queued_per_caller: int = 2
    ocr: bool = True
    url_host_suffixes: tuple[str, ...] = (".convex.cloud",)
    commit: str = ""
    app_env: str = ""

    def all_callers(self) -> tuple[Caller, ...]:
        if not self.token:
            return self.callers
        digest = hashlib.sha256(self.token.encode()).hexdigest()
        legacy = Caller(LEGACY_CALLER, digest, max_queued=self.max_queued)
        return (*self.callers, legacy)

    def __post_init__(self) -> None:
        callers = self.all_callers()
        if not callers:
            raise RuntimeError("Set DOCLING_CALLERS or DOCLING_TOKEN. The service needs one caller.")
        if self.token and len(self.token) < 16:
            raise RuntimeError("DOCLING_TOKEN must have at least 16 characters.")
        if len({c.name for c in callers}) != len(callers):
            raise RuntimeError("DOCLING_CALLERS has the same name two times.")
        if len({c.token_sha256 for c in callers}) != len(callers):
            raise RuntimeError("DOCLING_CALLERS has the same token two times.")

    @staticmethod
    def from_env() -> "Settings":
        suffixes = tuple(
            s.strip()
            for s in os.environ.get("DOCLING_URL_HOST_SUFFIXES", ".convex.cloud").split(",")
            if s.strip()
        )
        return Settings(
            token=os.environ.get("DOCLING_TOKEN", ""),
            callers=_parse_callers(os.environ.get("DOCLING_CALLERS", "")),
            max_file_bytes=_int("DOCLING_MAX_FILE_BYTES", 50 * 1024 * 1024),
            max_pages=_int("DOCLING_MAX_PAGES", 150),
            max_ocr_pages=_int("DOCLING_MAX_OCR_PAGES", 50),
            timeout_s=_int("DOCLING_TIMEOUT_S", 540),
            max_queued=_int("DOCLING_MAX_QUEUED", 3, minimum=1),
            max_queued_per_caller=_int("DOCLING_MAX_QUEUED_PER_CALLER", 2, minimum=1),
            ocr=os.environ.get("DOCLING_OCR", "true").lower() != "false",
            url_host_suffixes=suffixes,
            commit=os.environ.get("SOURCE_COMMIT", ""),
            app_env=os.environ.get("APP_ENV", ""),
        )
