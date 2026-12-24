"""Configuration loader for the read-only Paperless-ngx MCP server."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

DEFAULT_CONFIG_FILE = "~/.config/paperless-mcp/config.env"
DEFAULT_TOKEN_FILE = "~/.config/paperless-mcp/api-token"
DEFAULT_CACHE_DIR = "/tmp/paperless-mcp-cache"
DEFAULT_CACHE_TTL_MINUTES = 60
DEFAULT_APPROVAL_TTL_SECONDS = 600
DEFAULT_MAX_PDF_BYTES = 25 * 1024 * 1024  # 25 MiB
DEFAULT_TIMEOUT_SECONDS = 30.0
DEFAULT_TAXONOMY_CACHE_TTL_SECONDS = 60.0


class ConfigError(ValueError):
    """Raised when required configuration is missing or invalid."""


def _parse_bool(raw: str | None, *, default: bool, name: str) -> bool:
    if raw is None or raw.strip() == "":
        return default
    normalized = raw.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ConfigError(f"{name} must be a boolean (true/false), got {raw!r}.")


def _parse_positive_int(raw: str | None, *, default: int, name: str) -> int:
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw.strip())
    except ValueError as exc:
        raise ConfigError(f"{name} must be an integer, got {raw!r}.") from exc
    if value <= 0:
        raise ConfigError(f"{name} must be positive, got {value}.")
    return value


def _parse_positive_float(raw: str | None, *, default: float, name: str) -> float:
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw.strip())
    except ValueError as exc:
        raise ConfigError(f"{name} must be a number, got {raw!r}.") from exc
    if value <= 0:
        raise ConfigError(f"{name} must be positive, got {value}.")
    return value


def _parse_non_negative_float(raw: str | None, *, default: float, name: str) -> float:
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw.strip())
    except ValueError as exc:
        raise ConfigError(f"{name} must be a number, got {raw!r}.") from exc
    if value < 0:
        raise ConfigError(f"{name} must be >= 0, got {value}.")
    return value


def _normalize_base_url(raw: str | None) -> str:
    if raw is None or not raw.strip():
        raise ConfigError(
            "PAPERLESS_URL is required. Set it in ~/.config/paperless-mcp/config.env "
            "(e.g. PAPERLESS_URL=https://paperless.example.com) or via environment variables."
        )
    url = raw.strip().rstrip("/")
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ConfigError(
            f"PAPERLESS_URL must be an http(s) URL with a host, got {raw!r}."
        )
    if parsed.username or parsed.password:
        raise ConfigError(
            "PAPERLESS_URL must not embed credentials; use PAPERLESS_TOKEN_FILE."
        )
    return url


def _load_token_from_file(path_str: str, *, env_name: str = "PAPERLESS_TOKEN_FILE") -> str:
    token_path = Path(path_str).expanduser()
    if not token_path.exists():
        raise ConfigError(
            f"Paperless API token file not found at {token_path}. "
            f"Create it outside Git with chmod 600 and set {env_name}."
        )
    if not token_path.is_file():
        raise ConfigError(f"{env_name} is not a regular file: {token_path}")
    token = token_path.read_text(encoding="utf-8").strip()
    if not token:
        raise ConfigError(f"Paperless API token file is empty: {token_path}")
    return token


def _parse_env_file(path: Path) -> dict[str, str]:
    """Parse a simple KEY=VALUE config.env file (ignoring comments and blank lines)."""
    if not path.is_file():
        raise ConfigError(f"PAPERLESS_CONFIG_FILE is not a regular file: {path}")

    values: dict[str, str] = {}
    for line_num, raw_line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), start=1
    ):
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            raise ConfigError(
                f"Invalid line {line_num} in {path}: expected KEY=VALUE."
            )
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if not key:
            raise ConfigError(
                f"Invalid line {line_num} in {path}: empty key."
            )
        if len(val) >= 2 and val[0] == val[-1] and val[0] in {'"', "'"}:
            val = val[1:-1]
        values[key] = val
    return values


def _parse_allowed_tags(raw: str | None) -> frozenset[str]:
    if raw is None or not raw.strip():
        return frozenset()
    return frozenset(
        tag.strip().lower() for tag in raw.split(",") if tag.strip()
    )


@dataclass(frozen=True)
class PaperlessConfig:
    """Validated runtime configuration. Token is hidden from repr/str output."""

    base_url: str
    _token: str = field(repr=False)
    _admin_token: str | None = field(default=None, repr=False)
    verify_ssl: bool = True
    require_approval_token: bool = True
    approval_ttl_seconds: int = DEFAULT_APPROVAL_TTL_SECONDS
    allowed_tags: frozenset[str] = field(default_factory=frozenset)
    cache_dir: Path = field(default_factory=lambda: Path(DEFAULT_CACHE_DIR))
    cache_ttl_minutes: int = DEFAULT_CACHE_TTL_MINUTES
    max_pdf_bytes: int = DEFAULT_MAX_PDF_BYTES
    http_timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS
    taxonomy_cache_ttl_seconds: float = DEFAULT_TAXONOMY_CACHE_TTL_SECONDS

    @property
    def token(self) -> str:
        """Return the primary read-only API token without exposing it in repr()."""
        return self._token

    @property
    def admin_token(self) -> str | None:
        """Return the optional higher-privilege read-only diagnostic token, if configured."""
        return self._admin_token

    @property
    def has_admin_token(self) -> bool:
        """Whether an optional PAPERLESS_ADMIN_TOKEN_FILE is configured."""
        return self._admin_token is not None

    @classmethod
    def from_env(
        cls,
        environ: Mapping[str, str] | None = None,
        *,
        config_file: Path | str | None = None,
    ) -> PaperlessConfig:
        """Load configuration from optional ``config.env`` and environment variables.

        Non-empty environment variables take precedence over values in ``config.env``.
        When ``environ`` is passed explicitly (e.g. in tests), the default user
        ``~/.config/paperless-mcp/config.env`` is not auto-loaded unless ``config_file``
        or ``PAPERLESS_CONFIG_FILE`` is explicitly specified.
        """
        raw_env = os.environ if environ is None else environ

        explicit_cfg = (
            str(config_file).strip()
            if config_file is not None
            else raw_env.get("PAPERLESS_CONFIG_FILE", "").strip()
        )
        file_values: dict[str, str] = {}
        if explicit_cfg:
            cfg_path = Path(explicit_cfg).expanduser()
            if cfg_path.exists():
                file_values = _parse_env_file(cfg_path)
            elif config_file is not None or explicit_cfg != DEFAULT_CONFIG_FILE:
                raise ConfigError(
                    f"Paperless config file not found at {cfg_path}."
                )
        elif environ is None:
            default_cfg_path = Path(DEFAULT_CONFIG_FILE).expanduser()
            if default_cfg_path.exists():
                file_values = _parse_env_file(default_cfg_path)

        merged: dict[str, str] = dict(file_values)
        for key, value in raw_env.items():
            if value != "" or key not in merged:
                merged[key] = value

        base_url = _normalize_base_url(merged.get("PAPERLESS_URL"))

        token_file = merged.get("PAPERLESS_TOKEN_FILE", "").strip() or DEFAULT_TOKEN_FILE
        token = _load_token_from_file(token_file, env_name="PAPERLESS_TOKEN_FILE")

        admin_token_file = merged.get("PAPERLESS_ADMIN_TOKEN_FILE", "").strip()
        admin_token = (
            _load_token_from_file(
                admin_token_file, env_name="PAPERLESS_ADMIN_TOKEN_FILE"
            )
            if admin_token_file
            else None
        )

        verify_ssl = _parse_bool(
            merged.get("PAPERLESS_VERIFY_SSL"),
            default=True,
            name="PAPERLESS_VERIFY_SSL",
        )
        require_approval_token = _parse_bool(
            merged.get("PAPERLESS_REQUIRE_APPROVAL_TOKEN"),
            default=True,
            name="PAPERLESS_REQUIRE_APPROVAL_TOKEN",
        )
        approval_ttl_seconds = _parse_positive_int(
            merged.get("PAPERLESS_APPROVAL_TTL_SECONDS"),
            default=DEFAULT_APPROVAL_TTL_SECONDS,
            name="PAPERLESS_APPROVAL_TTL_SECONDS",
        )
        allowed_tags = _parse_allowed_tags(merged.get("PAPERLESS_ALLOWED_TAGS"))

        raw_cache_dir = merged.get("PAPERLESS_CACHE_DIR", "").strip() or DEFAULT_CACHE_DIR
        cache_dir = Path(raw_cache_dir).expanduser()

        cache_ttl_minutes = _parse_positive_int(
            merged.get("PAPERLESS_CACHE_TTL_MINUTES"),
            default=DEFAULT_CACHE_TTL_MINUTES,
            name="PAPERLESS_CACHE_TTL_MINUTES",
        )
        max_pdf_bytes = _parse_positive_int(
            merged.get("PAPERLESS_MAX_PDF_BYTES"),
            default=DEFAULT_MAX_PDF_BYTES,
            name="PAPERLESS_MAX_PDF_BYTES",
        )
        http_timeout_seconds = _parse_positive_float(
            merged.get("PAPERLESS_TIMEOUT_SECONDS"),
            default=DEFAULT_TIMEOUT_SECONDS,
            name="PAPERLESS_TIMEOUT_SECONDS",
        )
        taxonomy_cache_ttl_seconds = _parse_non_negative_float(
            merged.get("PAPERLESS_TAXONOMY_CACHE_TTL_SECONDS"),
            default=DEFAULT_TAXONOMY_CACHE_TTL_SECONDS,
            name="PAPERLESS_TAXONOMY_CACHE_TTL_SECONDS",
        )

        return cls(
            base_url=base_url,
            _token=token,
            _admin_token=admin_token,
            verify_ssl=verify_ssl,
            require_approval_token=require_approval_token,
            approval_ttl_seconds=approval_ttl_seconds,
            allowed_tags=allowed_tags,
            cache_dir=cache_dir,
            cache_ttl_minutes=cache_ttl_minutes,
            max_pdf_bytes=max_pdf_bytes,
            http_timeout_seconds=http_timeout_seconds,
            taxonomy_cache_ttl_seconds=taxonomy_cache_ttl_seconds,
        )
