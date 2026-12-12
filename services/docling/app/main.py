import asyncio
import hmac
import logging
import time
from contextlib import asynccontextmanager
from typing import Annotated
from urllib.parse import urlparse

import httpx
import pypdfium2
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .convert import Converter, build_converter, scanned_pages, to_response
from .settings import Settings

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


def create_app(settings: Settings | None = None, converter: Converter | None = None) -> FastAPI:
    cfg = settings or Settings.from_env()
    state: dict[str, Converter] = {}
    slots = asyncio.Semaphore(1)
    waiting = 0

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        state["convert"] = converter or build_converter(cfg.ocr)
        yield

    app = FastAPI(title="docling-service", lifespan=lifespan)

    def auth(creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> None:
        ok = creds is not None and hmac.compare_digest(creds.credentials.encode(), cfg.token.encode())
        if not ok:
            raise HTTPException(401, "Invalid or missing token.", headers={"WWW-Authenticate": "Bearer"})

    @app.get("/health")
    async def health() -> dict[str, object]:
        return {"status": "ok", "ready": "convert" in state, "commit": cfg.commit, "env": cfg.app_env}

    @app.post("/parse", dependencies=[Depends(auth)])
    async def parse(
        file: Annotated[UploadFile | None, File()] = None,
        url: Annotated[str | None, Form()] = None,
    ) -> dict:
        nonlocal waiting
        if (file is None) == (url is None):
            raise HTTPException(400, "Send exactly one of file or url.")
        if file is not None:
            data = await file.read(cfg.max_file_bytes + 1)
        else:
            data = await _download(url or "", cfg)
        _check_pdf(data, cfg)
        scanned = scanned_pages(data)
        if cfg.ocr and len(scanned) > cfg.max_ocr_pages:
            raise HTTPException(
                413, f"PDF has {len(scanned)} scanned pages. OCR limit is {cfg.max_ocr_pages}."
            )
        if waiting >= cfg.max_queued:
            raise HTTPException(503, "Service is busy.", headers={"Retry-After": "10"})
        waiting += 1
        started = time.monotonic()
        try:
            async with slots:
                try:
                    converted = await asyncio.wait_for(
                        asyncio.to_thread(state["convert"], data), timeout=cfg.timeout_s
                    )
                except TimeoutError as e:
                    raise HTTPException(504, "Parse timed out.") from e
        finally:
            waiting -= 1
        out = to_response(converted.doc, frozenset(scanned), converted.ocr_scores)
        log.info(
            "parse pages=%d scanned=%d ocr=%s bytes=%d ms=%d",
            out["page_count"],
            len(scanned),
            cfg.ocr,
            len(data),
            (time.monotonic() - started) * 1000,
        )
        return out

    return app
