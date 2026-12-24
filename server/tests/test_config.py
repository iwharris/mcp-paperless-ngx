"""Unit tests for PaperlessConfig environment and token-file loading."""

from __future__ import annotations

from pathlib import Path

import pytest

from paperless_mcp.config import ConfigError, PaperlessConfig


def test_from_env_loads_token_file_and_hides_secret_from_repr(tmp_path: Path) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("super-secret-token-value\n", encoding="utf-8")

    cfg = PaperlessConfig.from_env(
        {
            "PAPERLESS_URL": "https://paperless.example.com/",
            "PAPERLESS_TOKEN_FILE": str(token_file),
            "PAPERLESS_VERIFY_SSL": "true",
            "PAPERLESS_REQUIRE_APPROVAL_TOKEN": "true",
            "PAPERLESS_ALLOWED_TAGS": " Taxes , Financial-Planning , ",
            "PAPERLESS_CACHE_DIR": str(tmp_path / "cache"),
            "PAPERLESS_CACHE_TTL_MINUTES": "45",
            "PAPERLESS_MAX_PDF_BYTES": "1048576",
        }
    )

    assert cfg.base_url == "https://paperless.example.com"
    assert cfg.token == "super-secret-token-value"
    assert "super-secret-token-value" not in repr(cfg)
    assert "super-secret-token-value" not in str(cfg)
    assert cfg.verify_ssl is True
    assert cfg.require_approval_token is True
    assert cfg.allowed_tags == frozenset({"taxes", "financial-planning"})
    assert cfg.cache_dir == tmp_path / "cache"
    assert cfg.cache_ttl_minutes == 45
    assert cfg.max_pdf_bytes == 1048576


def test_from_env_requires_paperless_url(tmp_path: Path) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("tok", encoding="utf-8")

    with pytest.raises(ConfigError, match="PAPERLESS_URL is required"):
        PaperlessConfig.from_env({"PAPERLESS_TOKEN_FILE": str(token_file)})


def test_from_env_rejects_invalid_or_credentialed_url(tmp_path: Path) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("tok", encoding="utf-8")

    with pytest.raises(ConfigError, match="http\\(s\\) URL"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "ftp://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(token_file),
            }
        )

    with pytest.raises(ConfigError, match="must not embed credentials"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://user:pass@paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(token_file),
            }
        )


def test_from_env_rejects_missing_or_empty_token_file(tmp_path: Path) -> None:
    missing = tmp_path / "does-not-exist"
    with pytest.raises(ConfigError, match="not found"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(missing),
            }
        )

    empty = tmp_path / "empty-token"
    empty.write_text("   \n", encoding="utf-8")
    with pytest.raises(ConfigError, match="empty"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(empty),
            }
        )


def test_from_env_rejects_bad_bool_and_non_positive_ints(tmp_path: Path) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("tok", encoding="utf-8")

    with pytest.raises(ConfigError, match="PAPERLESS_VERIFY_SSL"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(token_file),
                "PAPERLESS_VERIFY_SSL": "maybe",
            }
        )

    with pytest.raises(ConfigError, match="PAPERLESS_CACHE_TTL_MINUTES"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(token_file),
                "PAPERLESS_CACHE_TTL_MINUTES": "0",
            }
        )


def test_from_env_loads_config_env_file_with_env_precedence(tmp_path: Path) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("file-secret-token", encoding="utf-8")

    cfg_file = tmp_path / "config.env"
    cfg_file.write_text(
        "\n".join(
            [
                "# Machine-local Paperless settings",
                'PAPERLESS_URL="https://paperless.local.test/"',
                "export PAPERLESS_ALLOWED_TAGS='Taxes, Receipts'",
                "PAPERLESS_CACHE_TTL_MINUTES=30",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    # Values come from config.env; empty env string does not clobber config.env;
    # non-empty env var overrides config.env.
    cfg = PaperlessConfig.from_env(
        {
            "PAPERLESS_CONFIG_FILE": str(cfg_file),
            "PAPERLESS_TOKEN_FILE": str(token_file),
            "PAPERLESS_ALLOWED_TAGS": "",
            "PAPERLESS_CACHE_TTL_MINUTES": "90",
        }
    )

    assert cfg.base_url == "https://paperless.local.test"
    assert cfg.allowed_tags == frozenset({"taxes", "receipts"})
    assert cfg.cache_ttl_minutes == 90
    assert cfg.token == "file-secret-token"


def test_from_env_rejects_missing_explicit_or_malformed_config_env(
    tmp_path: Path,
) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("tok", encoding="utf-8")

    with pytest.raises(ConfigError, match="config file not found"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_CONFIG_FILE": str(tmp_path / "missing.env"),
                "PAPERLESS_TOKEN_FILE": str(token_file),
            }
        )

    bad_cfg = tmp_path / "bad.env"
    bad_cfg.write_text("NOT_A_KEY_VALUE_LINE\n", encoding="utf-8")
    with pytest.raises(ConfigError, match="Invalid line 1"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_CONFIG_FILE": str(bad_cfg),
                "PAPERLESS_TOKEN_FILE": str(token_file),
            }
        )


def test_from_env_parses_taxonomy_cache_ttl_and_rejects_negative(
    tmp_path: Path,
) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("tok", encoding="utf-8")

    cfg_zero = PaperlessConfig.from_env(
        {
            "PAPERLESS_URL": "https://paperless.example.com",
            "PAPERLESS_TOKEN_FILE": str(token_file),
            "PAPERLESS_TAXONOMY_CACHE_TTL_SECONDS": "0",
        }
    )
    assert cfg_zero.taxonomy_cache_ttl_seconds == 0.0

    with pytest.raises(ConfigError, match="PAPERLESS_TAXONOMY_CACHE_TTL_SECONDS"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(token_file),
                "PAPERLESS_TAXONOMY_CACHE_TTL_SECONDS": "-5",
            }
        )


def test_from_env_loads_optional_admin_token_file_and_hides_secret(
    tmp_path: Path,
) -> None:
    token_file = tmp_path / "api-token"
    token_file.write_text("readonly-tok", encoding="utf-8")
    admin_file = tmp_path / "admin-token"
    admin_file.write_text("admin-diag-secret\n", encoding="utf-8")

    cfg_basic = PaperlessConfig.from_env(
        {
            "PAPERLESS_URL": "https://paperless.example.com",
            "PAPERLESS_TOKEN_FILE": str(token_file),
        }
    )
    assert cfg_basic.has_admin_token is False
    assert cfg_basic.admin_token is None

    cfg_admin = PaperlessConfig.from_env(
        {
            "PAPERLESS_URL": "https://paperless.example.com",
            "PAPERLESS_TOKEN_FILE": str(token_file),
            "PAPERLESS_ADMIN_TOKEN_FILE": str(admin_file),
        }
    )
    assert cfg_admin.has_admin_token is True
    assert cfg_admin.admin_token == "admin-diag-secret"
    assert "admin-diag-secret" not in repr(cfg_admin)
    assert "admin-diag-secret" not in str(cfg_admin)

    with pytest.raises(ConfigError, match="PAPERLESS_ADMIN_TOKEN_FILE"):
        PaperlessConfig.from_env(
            {
                "PAPERLESS_URL": "https://paperless.example.com",
                "PAPERLESS_TOKEN_FILE": str(token_file),
                "PAPERLESS_ADMIN_TOKEN_FILE": str(tmp_path / "missing-admin-token"),
            }
        )
