"""Unit tests for isolated temporary PDF download cache, permissions, TTL pruning, and size cap."""

from __future__ import annotations

import hashlib
import os
import stat
from collections.abc import AsyncIterator
from pathlib import Path

import pytest

from paperless_mcp.downloads import DownloadError, DownloadLimitError, PdfDownloadCache


async def _chunks(*parts: bytes) -> AsyncIterator[bytes]:
    for part in parts:
        yield part


async def test_save_pdf_sets_0600_permissions_and_computes_sha256(tmp_path: Path) -> None:
    cache_dir = tmp_path / "pdf-cache"
    cache = PdfDownloadCache(cache_dir, ttl_minutes=30, max_bytes=1024)

    payload = b"%PDF-1.7\nhello paperless\n%%EOF\n"
    cached = await cache.save_async_stream(
        _chunks(payload[:10], payload[10:]), now=1_700_000_000.0
    )

    dest = Path(cached.path)
    assert dest.exists()
    assert dest.parent == cache_dir
    assert dest.suffix == ".pdf"
    assert dest.read_bytes() == payload
    assert cached.size_bytes == len(payload)
    assert cached.sha256 == hashlib.sha256(payload).hexdigest()
    assert cached.expires_at == "2023-11-14T22:43:20Z"

    dir_mode = stat.S_IMODE(cache_dir.stat().st_mode)
    file_mode = stat.S_IMODE(dest.stat().st_mode)
    assert dir_mode == 0o700
    assert file_mode == 0o600


async def test_prune_expired_removes_only_stale_pdfs(tmp_path: Path) -> None:
    cache_dir = tmp_path / "pdf-cache"
    cache_dir.mkdir()
    cache = PdfDownloadCache(cache_dir, ttl_minutes=10, max_bytes=1024)

    now = 1_700_001_000.0
    stale_pdf = cache_dir / "old.pdf"
    fresh_pdf = cache_dir / "fresh.pdf"
    other_file = cache_dir / "keep.txt"
    stale_pdf.write_bytes(b"%PDF-old")
    fresh_pdf.write_bytes(b"%PDF-fresh")
    other_file.write_text("leave me alone", encoding="utf-8")

    os.utime(stale_pdf, (now - 700, now - 700))
    os.utime(fresh_pdf, (now - 100, now - 100))
    os.utime(other_file, (now - 700, now - 700))

    removed = cache.prune_expired(now=now)
    assert removed == 1
    assert not stale_pdf.exists()
    assert fresh_pdf.exists()
    assert other_file.exists()


async def test_enforces_max_bytes_and_cleans_up_partial_file(tmp_path: Path) -> None:
    cache_dir = tmp_path / "pdf-cache"
    cache = PdfDownloadCache(cache_dir, ttl_minutes=60, max_bytes=16)

    with pytest.raises(DownloadLimitError, match="maximum allowed size"):
        await cache.save_async_stream(_chunks(b"0123456789", b"abcdefghij"))

    # Partial file must be cleaned up.
    assert list(cache_dir.glob("*.pdf")) == []


async def test_rejects_empty_download(tmp_path: Path) -> None:
    cache_dir = tmp_path / "pdf-cache"
    cache = PdfDownloadCache(cache_dir, ttl_minutes=60, max_bytes=1024)

    with pytest.raises(DownloadError, match="empty"):
        await cache.save_async_stream(_chunks(b"", b""))

    assert list(cache_dir.glob("*.pdf")) == []
