"""Isolated temporary PDF cache with 0600 permissions, size cap, and TTL pruning."""

from __future__ import annotations

import hashlib
import os
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path


class DownloadError(RuntimeError):
    """Raised when downloading or caching a document fails."""


class DownloadLimitError(DownloadError):
    """Raised when a downloaded PDF exceeds the configured maximum byte size."""


@dataclass(frozen=True)
class CachedPdf:
    """Metadata describing a temporarily cached PDF file."""

    path: str
    size_bytes: int
    sha256: str
    expires_at: str


class PdfDownloadCache:
    """Manages temporary downloaded PDFs outside all Git repositories."""

    def __init__(
        self,
        cache_dir: Path,
        *,
        ttl_minutes: int = 60,
        max_bytes: int = 25 * 1024 * 1024,
    ) -> None:
        if ttl_minutes <= 0:
            raise ValueError("ttl_minutes must be positive.")
        if max_bytes <= 0:
            raise ValueError("max_bytes must be positive.")
        self._cache_dir = Path(cache_dir)
        self._ttl_seconds = ttl_minutes * 60
        self._max_bytes = max_bytes

    @property
    def cache_dir(self) -> Path:
        return self._cache_dir

    @property
    def max_bytes(self) -> int:
        return self._max_bytes

    def ensure_dir(self) -> Path:
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        os.chmod(self._cache_dir, 0o700)
        return self._cache_dir

    def prune_expired(self, *, now: float | None = None) -> int:
        """Delete cached ``.pdf`` files older than TTL. Returns count removed."""
        if not self._cache_dir.exists():
            return 0
        current = time.time() if now is None else now
        cutoff = current - self._ttl_seconds
        removed = 0
        for entry in self._cache_dir.iterdir():
            if entry.is_symlink() or not entry.is_file() or entry.suffix.lower() != ".pdf":
                continue
            try:
                stat = entry.stat()
            except FileNotFoundError:
                continue
            if stat.st_mtime < cutoff:
                try:
                    entry.unlink()
                    removed += 1
                except FileNotFoundError:
                    continue
        return removed

    async def save_async_stream(
        self,
        chunks: AsyncIterator[bytes],
        *,
        now: float | None = None,
    ) -> CachedPdf:
        """Stream PDF bytes to a unique 0600 file, enforcing max_bytes and pruning expired files."""
        self.ensure_dir()
        self.prune_expired(now=now)

        dest = self._cache_dir / f"{uuid.uuid4().hex}.pdf"
        hasher = hashlib.sha256()
        total_bytes = 0
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        fd = os.open(dest, flags, 0o600)
        try:
            with os.fdopen(fd, "wb") as handle:
                # Guarantee mode 0600 even under permissive umasks
                os.chmod(dest, 0o600)
                async for chunk in chunks:
                    if not chunk:
                        continue
                    total_bytes += len(chunk)
                    if total_bytes > self._max_bytes:
                        raise DownloadLimitError(
                            f"PDF exceeds maximum allowed size of {self._max_bytes} bytes."
                        )
                    hasher.update(chunk)
                    handle.write(chunk)
            if total_bytes == 0:
                raise DownloadError("Paperless-ngx returned an empty PDF response.")
        except Exception:
            try:
                dest.unlink(missing_ok=True)
            except OSError:
                pass
            raise

        current = time.time() if now is None else now
        expires_epoch = int(current) + self._ttl_seconds
        expires_at = datetime.fromtimestamp(
            expires_epoch, tz=timezone.utc
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        return CachedPdf(
            path=str(dest),
            size_bytes=total_bytes,
            sha256=hasher.hexdigest(),
            expires_at=expires_at,
        )
