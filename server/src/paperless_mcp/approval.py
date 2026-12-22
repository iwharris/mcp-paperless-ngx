"""Short-lived HMAC-signed preview tokens binding Stage 2 retrieval to Stage 1 metadata."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from datetime import datetime, timezone

TOKEN_VERSION = "v1"
_KEY_DERIVATION_DOMAIN = b"paperless-mcp:preview-token-key:v1"
_SIGNATURE_HEX_LEN = 32  # 128-bit truncated HMAC-SHA256 tag (NIST SP 800-107)
_NONCE_BYTES = 8  # 64-bit random nonce (16 hex chars)


class ApprovalError(ValueError):
    """Raised when Stage 2 content retrieval lacks valid user approval or preview token."""


def derive_signing_secret(api_token: str) -> bytes:
    """Derive a deterministic 32-byte domain-separated HMAC key from the API token.

    Deriving from the read-only API token ensures tokens remain verifiable across
    server restarts or concurrent stdio server instances while rotating automatically
    whenever the API token is rotated.
    """
    if not api_token:
        raise ValueError("api_token must be non-empty.")
    return hmac.new(
        api_token.encode("utf-8"),
        _KEY_DERIVATION_DOMAIN,
        hashlib.sha256,
    ).digest()


class ApprovalTokenManager:
    """Issues and verifies per-document HMAC-SHA256 preview tokens."""

    def __init__(
        self,
        *,
        secret: bytes | None = None,
        ttl_seconds: int = 600,
    ) -> None:
        if ttl_seconds <= 0:
            raise ValueError("ttl_seconds must be positive.")
        if secret is not None and len(secret) < 16:
            raise ValueError("secret must be at least 16 bytes.")
        self._secret = secret if secret is not None else secrets.token_bytes(32)
        self._ttl_seconds = ttl_seconds

    @classmethod
    def from_api_token(
        cls,
        api_token: str,
        *,
        ttl_seconds: int = 600,
    ) -> ApprovalTokenManager:
        """Create a manager whose HMAC key is derived from the server's API token."""
        return cls(secret=derive_signing_secret(api_token), ttl_seconds=ttl_seconds)

    @property
    def ttl_seconds(self) -> int:
        return self._ttl_seconds

    def _sign(self, payload: str) -> str:
        return hmac.new(
            self._secret, payload.encode("utf-8"), hashlib.sha256
        ).hexdigest()[:_SIGNATURE_HEX_LEN]

    def issue(
        self, document_id: int, *, now: float | None = None
    ) -> tuple[str, str]:
        """Issue a signed preview token bound to ``document_id``."""
        if not isinstance(document_id, int) or isinstance(document_id, bool) or document_id <= 0:
            raise ValueError("document_id must be a positive integer.")

        current = time.time() if now is None else now
        expires_epoch = int(current) + self._ttl_seconds
        nonce = secrets.token_hex(_NONCE_BYTES)
        payload = f"{TOKEN_VERSION}.{document_id}.{expires_epoch}.{nonce}"
        signature = self._sign(payload)
        token = f"{payload}.{signature}"
        expires_at = datetime.fromtimestamp(
            expires_epoch, tz=timezone.utc
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        return token, expires_at

    def verify(
        self,
        token: str | None,
        expected_document_id: int,
        *,
        now: float | None = None,
    ) -> None:
        """Validate token format, HMAC signature, document binding, and expiration."""
        if not isinstance(token, str) or not token.strip():
            raise ApprovalError(
                "Missing preview_token. Call get_document_metadata(document_id=...) first, "
                "show the document metadata to the user for explicit approval, then retry "
                "with the returned preview_token and confirm=true."
            )

        parts = token.strip().split(".")
        if len(parts) != 5:
            raise ApprovalError("Invalid preview_token format.")

        version, doc_id_str, exp_str, nonce, provided_sig = parts
        if version != TOKEN_VERSION or not nonce:
            raise ApprovalError("Invalid preview_token version or nonce.")

        payload = f"{version}.{doc_id_str}.{exp_str}.{nonce}"
        expected_sig = self._sign(payload)
        if not hmac.compare_digest(provided_sig, expected_sig):
            raise ApprovalError("Invalid preview_token signature.")

        try:
            token_doc_id = int(doc_id_str)
            expires_epoch = int(exp_str)
        except ValueError as exc:
            raise ApprovalError("Corrupted preview_token payload.") from exc

        if token_doc_id != expected_document_id:
            raise ApprovalError(
                f"preview_token is bound to document {token_doc_id}, "
                f"not document {expected_document_id}. Call get_document_metadata "
                f"for document {expected_document_id} first."
            )

        current = time.time() if now is None else now
        if current > expires_epoch:
            raise ApprovalError(
                "preview_token has expired. Call get_document_metadata again to "
                "refresh metadata and obtain a new preview_token."
            )

    def require_approval(
        self,
        *,
        document_id: int,
        preview_token: str | None,
        confirm: bool,
        require_token: bool = True,
        now: float | None = None,
    ) -> None:
        """Enforce both explicit ``confirm=True`` and (when enabled) a valid ``preview_token``."""
        if confirm is not True:
            raise ApprovalError(
                "Stage 2 document retrieval requires confirm=true after showing "
                "Stage 1 metadata to the user and receiving explicit approval."
            )
        if require_token:
            self.verify(preview_token, document_id, now=now)
