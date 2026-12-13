import asyncio
import hashlib
import hmac
import json
import logging
import time
from contextlib import asynccontextmanager
from typing import Annotated
from urllib.parse import urlparse

import httpx
import pypdfium2
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .convert import Converter, build_converter, scanned_pages, to_response
from .settings import Caller, Settings

log = logging.getLogger("docling")
bearer = HTTPBearer(auto_error=False)


async def _download(url: str, settings: Settings) -> bytes:
    parsed = urlparse(url)
    host = parsed.hostname or ""
    if parsed.scheme != "https" or not any(host.endswith(s) for s in settings.url_host_suffixes):
        raise HTTPException(400, "URL host is not allowed.")
    chunks: list[bytes] = []
    size = 0
    async with httpx.AsyncClient(timeout=30, follow_redirects=False) as client:
        async with client.stream("GET", url) as r:
            if r.status_code != 200:
                raise HTTPException(502, f"Download failed with status {r.status_code}.")
            async for chunk in r.aiter_bytes():
                size += len(chunk)
                if size > settings.max_file_bytes:
                    raise HTTPException(413, "File is too large.")
                chunks.append(chunk)
    return b"".join(chunks)


def _check_pdf(data: bytes, settings: Settings) -> None:
    if len(data) > settings.max_file_bytes:
        raise HTTPException(413, "File is too large.")
    if not data.startswith(b"%PDF"):
        raise HTTPException(415, "File is not a PDF.")
    try:
        pages = len(pypdfium2.PdfDocument(data))
    except Exception as e:
        raise HTTPException(422, "PDF cannot be read.") from e
    if pages > settings.max_pages:
        raise HTTPException(413, f"PDF has {pages} pages. Limit is {settings.max_pages}.")


class Rejected(HTTPException):
    def __init__(self, reason: str, status: int, detail: str, headers: dict[str, str] | None = None):
        super().__init__(status, detail, headers=headers)
        self.reason = reason


def _find_caller(callers: tuple[Caller, ...], token: str) -> Caller | None:
    digest = hashlib.sha256(token.encode()).hexdigest().encode()
    found: Caller | None = None
    for caller in callers:
        if hmac.compare_digest(digest, caller.token_sha256.encode()):
            found = caller
    return found


def create_app(settings: Settings | None = None, converter: Converter | None = None) -> FastAPI:
    cfg = settings or Settings.from_env()
    callers = cfg.all_callers()
    state: dict[str, Converter] = {}
    slots = asyncio.Semaphore(1)
    queued: dict[str, int] = {}

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        state["convert"] = converter or build_converter(cfg.ocr)
        yield

    app = FastAPI(title="docling-service", lifespan=lifespan)

    def authenticate(creds: HTTPAuthorizationCredentials | None) -> Caller:
        caller = _find_caller(callers, creds.credentials) if creds is not None else None
        if caller is None:
            raise Rejected("auth", 401, "Invalid or missing token.", {"WWW-Authenticate": "Bearer"})
        return caller

    def admit(caller: Caller, event: dict[str, object]) -> None:
        depth = sum(queued.values())
        mine = queued.get(caller.name, 0)
        event["queue_depth"] = depth
        event["caller_queue_depth"] = mine
        if depth >= cfg.max_queued:
            raise Rejected("global_limit", 503, "Service is busy.", {"Retry-After": "10"})
        if mine >= (caller.max_queued or cfg.max_queued_per_caller):
            raise Rejected("caller_limit", 429, "Caller queue is full.", {"Retry-After": "10"})

    @app.get("/health")
    async def health() -> dict[str, object]:
        return {"status": "ok", "ready": "convert" in state, "commit": cfg.commit, "env": cfg.app_env}

    async def run(caller: Caller, file: UploadFile | None, url: str | None, event: dict[str, object]) -> dict:
        if (file is None) == (url is None):
            raise HTTPException(400, "Send exactly one of file or url.")
        if file is not None:
            data = await file.read(cfg.max_file_bytes + 1)
        else:
            data = await _download(url or "", cfg)
        event["bytes"] = len(data)
        _check_pdf(data, cfg)
        scanned = scanned_pages(data)
        event["scanned"] = len(scanned)
        if cfg.ocr and len(scanned) > cfg.max_ocr_pages:
            raise HTTPException(
                413, f"PDF has {len(scanned)} scanned pages. OCR limit is {cfg.max_ocr_pages}."
            )
        admit(caller, event)
        queued[caller.name] = queued.get(caller.name, 0) + 1
        try:
            async with slots:
                try:
                    converted = await asyncio.wait_for(
                        asyncio.to_thread(state["convert"], data), timeout=cfg.timeout_s
                    )
                except TimeoutError as e:
                    raise Rejected("timeout", 504, "Parse timed out.") from e
        finally:
            queued[caller.name] -= 1
        out = to_response(converted.doc, frozenset(scanned), converted.ocr_scores)
        event["pages"] = out["page_count"]
        return out

    @app.post("/parse")
    async def parse(
        creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
        file: Annotated[UploadFile | None, File()] = None,
        url: Annotated[str | None, Form()] = None,
        claimed: Annotated[str | None, Header(alias="X-Docling-Caller")] = None,
    ) -> dict:
        started = time.monotonic()
        event: dict[str, object] = {"event": "parse", "caller": None, "ocr": cfg.ocr, "rejected": None}
        try:
            caller = authenticate(creds)
            event["caller"] = caller.name
            if claimed is not None and claimed != caller.name:
                raise Rejected("caller_mismatch", 403, "Token does not belong to this caller.")
            out = await run(caller, file, url, event)
            event["status"] = 200
            return out
        except HTTPException as e:
            event["status"] = e.status_code
            event["rejected"] = getattr(e, "reason", f"http_{e.status_code}")
            raise
        except Exception:
            event["status"] = 500
            event["rejected"] = "error"
            raise
        finally:
            event["ms"] = int((time.monotonic() - started) * 1000)
            log.info(json.dumps(event))

    return app
