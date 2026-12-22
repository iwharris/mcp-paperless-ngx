"""Unit tests for HMAC preview_token issuance, binding, expiry, and confirm gating."""

from __future__ import annotations

import pytest

from paperless_mcp.approval import ApprovalError, ApprovalTokenManager

TEST_SECRET = b"0123456789abcdef0123456789abcdef"


def test_issue_and_verify_valid_token() -> None:
    mgr = ApprovalTokenManager(secret=TEST_SECRET, ttl_seconds=600)
    token, expires_at = mgr.issue(42, now=1_700_000_000.0)

    assert token.startswith("v1.42.")
    assert expires_at.endswith("Z")

    # Valid before and exactly at expiry boundary.
    mgr.verify(token, 42, now=1_700_000_100.0)
    mgr.verify(token, 42, now=1_700_000_600.0)


def test_rejects_mismatched_document_id() -> None:
    mgr = ApprovalTokenManager(secret=TEST_SECRET, ttl_seconds=600)
    token, _ = mgr.issue(42, now=1_700_000_000.0)

    with pytest.raises(ApprovalError, match="bound to document 42, not document 99"):
        mgr.verify(token, 99, now=1_700_000_010.0)


def test_rejects_expired_token() -> None:
    mgr = ApprovalTokenManager(secret=TEST_SECRET, ttl_seconds=60)
    token, _ = mgr.issue(42, now=1_700_000_000.0)

    with pytest.raises(ApprovalError, match="expired"):
        mgr.verify(token, 42, now=1_700_000_061.0)


def test_rejects_tampered_token_or_wrong_secret() -> None:
    mgr = ApprovalTokenManager(secret=TEST_SECRET, ttl_seconds=600)
    other_mgr = ApprovalTokenManager(
        secret=b"fedcba9876543210fedcba9876543210", ttl_seconds=600
    )
    token, _ = mgr.issue(42, now=1_700_000_000.0)

    parts = token.split(".")
    tampered_doc = ".".join([parts[0], "43", parts[2], parts[3], parts[4]])
    tampered_exp = ".".join([parts[0], parts[1], "9999999999", parts[3], parts[4]])

    with pytest.raises(ApprovalError, match="signature"):
        mgr.verify(tampered_doc, 43, now=1_700_000_010.0)

    with pytest.raises(ApprovalError, match="signature"):
        mgr.verify(tampered_exp, 42, now=1_700_000_010.0)

    with pytest.raises(ApprovalError, match="signature"):
        other_mgr.verify(token, 42, now=1_700_000_010.0)


def test_require_approval_always_rejects_confirm_false() -> None:
    mgr = ApprovalTokenManager(secret=TEST_SECRET, ttl_seconds=600)
    token, _ = mgr.issue(42, now=1_700_000_000.0)

    with pytest.raises(ApprovalError, match="confirm=true"):
        mgr.require_approval(
            document_id=42,
            preview_token=token,
            confirm=False,
            require_token=True,
            now=1_700_000_010.0,
        )

    # Even when require_token is disabled, confirm=False must still be rejected.
    with pytest.raises(ApprovalError, match="confirm=true"):
        mgr.require_approval(
            document_id=42,
            preview_token=None,
            confirm=False,
            require_token=False,
            now=1_700_000_010.0,
        )


def test_require_approval_rejects_missing_token_when_required() -> None:
    mgr = ApprovalTokenManager(secret=TEST_SECRET, ttl_seconds=600)

    with pytest.raises(ApprovalError, match="Missing preview_token"):
        mgr.require_approval(
            document_id=42,
            preview_token="",
            confirm=True,
            require_token=True,
        )

    # Succeeds when require_token=False and confirm=True.
    mgr.require_approval(
        document_id=42,
        preview_token="",
        confirm=True,
        require_token=False,
    )


def test_from_api_token_is_consistent_across_restarts_and_rotates_with_token() -> None:
    proc_a = ApprovalTokenManager.from_api_token("readonly-token-v1", ttl_seconds=600)
    proc_b = ApprovalTokenManager.from_api_token("readonly-token-v1", ttl_seconds=600)
    rotated = ApprovalTokenManager.from_api_token("readonly-token-v2", ttl_seconds=600)

    token, _ = proc_a.issue(861, now=1_700_000_000.0)
    # Compact token length (< 72 chars) reduces LLM transcription errors.
    assert len(token) < 72

    # Separate process instance verifies cleanly.
    proc_b.verify(token, 861, now=1_700_000_010.0)

    # Rotating the API token invalidates old preview tokens.
    with pytest.raises(ApprovalError, match="signature"):
        rotated.verify(token, 861, now=1_700_000_010.0)
