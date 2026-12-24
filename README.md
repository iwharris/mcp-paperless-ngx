# `mcp-paperless-ngx` (Read-Only Antigravity Plugin)

A standalone, strictly read-only **Paperless-ngx** MCP server and global Antigravity plugin implementing **two-stage document discovery** (metadata search first, explicit user approval with a short-lived HMAC `preview_token` before reading OCR text or temporary PDFs).

## Four-Layer Defense in Depth

1. **Paperless-ngx Server Permissions:** Use a dedicated read-only Paperless-ngx user (view permissions only, optionally scoped to specific groups/tags). Store the token and local settings outside Git under `~/.config/paperless-mcp/` (`chmod 600`).
2. **MCP Server Programmatic Gates (`server/`):**
   - Strictly `GET`-only `httpx` client (`follow_redirects=False`).
   - Stage 1 (`search_documents`, `get_document_metadata`) explicitly strips OCR `content`.
   - Stage 2 (`get_document_ocr`, `fetch_document_pdf`) requires `confirm=true` and a valid HMAC-SHA256 `preview_token` bound to `(document_id, expires_at)`.
   - Optional `PAPERLESS_ALLOWED_TAGS` enforces tag allowlisting on both search and direct ID lookup.
   - Temporary PDF downloads live in `/tmp/paperless-mcp-cache/<uuid>.pdf` (mode `0600`) with automatic TTL pruning and a 25 MiB cap.
3. **Antigravity `PreToolUse` Hook (`hooks.json` + `scripts/enforce-readonly.mjs`):** Fail-closed Node guard that blocks any Paperless tool outside the explicit 8-tool read-only allowlist.
4. **Behavioral Rules & Skill (`rules/AGENTS.md` + `skills/paperless-lookup/SKILL.md`):** Mandates presenting Stage 1 candidate tables before approval, treating all document data as untrusted, and keeping raw PDFs/OCR out of Git repositories.

## MCP Tools

| Tool | Stage | Description |
| :--- | :---: | :--- |
| `paperless_health` | 1 | Connectivity probe, API version, document count, active tag allowlist, admin-token status |
| `inspect_paperless_config` | 1 | Read-only snapshot of Paperless status, users (sanitized), groups, workflows, storage paths, custom fields, mail rules, and recent `failed_tasks`; degrades gracefully on HTTP 403 |
| `inspect_object_permissions` | 1 | Queries `?full_perms=true` on documents, tags, correspondents, document types, storage paths, or workflows to diagnose ownership and sharing gaps |
| `list_tags` | 1 | List tags with IDs and document counts (filtered by `PAPERLESS_ALLOWED_TAGS`) |
| `list_correspondents` | 1 | List correspondents with IDs and document counts |
| `list_document_types` | 1 | List document types with IDs and document counts |
| `search_documents` | 1 | Headless metadata-only search (`query`, `tags`, `any_tags`, `exclude_tags`, `correspondent`, `document_type`, `created_after/before`, `added_after`, `ordering`; strips OCR `content`) |
| `open_paperless_browser` | 1 | Opens/updates the interactive approval UI in the side pane or sidebar (`aux_pane` / `global`); accepts curated `document_ids` (+ `title`/`reason`) or search filters |
| `get_document_metadata` | 1 | Single-document metadata + short-lived HMAC `preview_token` |
| `get_document_ocr` | 2 | Paginated OCR text (requires `confirm=true` + valid `preview_token`) |
| `fetch_document_pdf` | 2 | Downloads PDF to `/tmp/paperless-mcp-cache/<uuid>.pdf` (`0600`) for visual inspection |

*(Plus three `visibility: ["app"]` UI-only tools hidden from the LLM: `app_search_documents`, `app_list_filters`, and `app_preview_document` for human-only triage inside the iframe.)*

## Installation & Local Setup

All user-specific configuration and credentials live outside Git in `~/.config/paperless-mcp/`, so `mcp_config.json` in this repository is completely generic and safe to clone or symlink directly.

### 1. Create a Read-Only Paperless-ngx User & Token

In Paperless-ngx Admin, create a dedicated user (e.g., `antigravity-readonly`) or read-only group with **View-only** permissions (`Document: View`, `Tag: View`, `Correspondent: View`, `DocumentType: View` — no Add, Change, or Delete), generate an API token, and save it outside Git:

```bash
mkdir -p ~/.config/paperless-mcp && chmod 700 ~/.config/paperless-mcp
read -rs "PAPERLESS_TOKEN?Paste Paperless read-only token: " && echo
printf '%s' "$PAPERLESS_TOKEN" > ~/.config/paperless-mcp/api-token
unset PAPERLESS_TOKEN
chmod 600 ~/.config/paperless-mcp/api-token
```

#### Troubleshooting Raw IDs (`tag:55`, `correspondent:21`, `document_type:1`)

In Paperless-ngx, group-level **View** allows calling the `/api/tags/`, `/api/correspondents/`, and `/api/document_types/` endpoints, but **object-level ownership** still filters which items are returned. If search results show raw IDs like `tag:55` or `correspondent:21` instead of names:

- **Existing items:** In the Paperless-ngx Web UI, open **Tags**, **Correspondents**, and **Document Types**, select the items, click **Permissions**, and either add your read-only group under **View → Groups** (keeps you as Owner) or set **Owner** to **Not assigned**.
- **New Tags, Correspondents & Document Types going forward:** Under your main user's **Settings → Permissions → Default Permissions**, add your read-only group under **View → Groups** (or leave **Default Owner** unset).
- **New Documents (consumption/uploads):** Consumed documents have no owner by default; if you want automatic group scoping on ingest, configure a **Workflow** (**Workflows → Add Workflow**, action **Assignment → Permissions**).

### 2. Configure `~/.config/paperless-mcp/config.env`

Create a local `config.env` pointing to your Paperless-ngx URL (and optional tag allowlist):

```bash
cat > ~/.config/paperless-mcp/config.env <<'EOF'
PAPERLESS_URL=https://paperless.example.com
# Optional comma-separated tag allowlist (empty = defer to Paperless user permissions)
# PAPERLESS_ALLOWED_TAGS=taxes,financial-planning
# Optional higher-privilege read-only token used ONLY by inspect_paperless_config
# and inspect_object_permissions (never used for Stage 2 OCR/PDF document retrieval):
# PAPERLESS_ADMIN_TOKEN_FILE=~/.config/paperless-mcp/admin-token
# PAPERLESS_VERIFY_SSL=true
EOF
chmod 600 ~/.config/paperless-mcp/config.env
```

*(Any non-empty environment variable set directly in `mcp_config.json` overrides values from `config.env`.)*

### 3. Install Globally as an Antigravity Plugin

Clone directly into Antigravity's global plugins directory (or sync from a local dev checkout with `./scripts/install-local.sh`):

```bash
# Direct install (recommended for end users):
git clone https://github.com/iwharris/mcp-paperless-ngx.git ~/.gemini/config/plugins/paperless-ngx

# Or sync from a local dev checkout (avoids symlinks):
./scripts/install-local.sh
```

> **Why copy/clone instead of symlinking?** Antigravity resolves symlinks before enforcing workspace file-access boundaries. A symlink pointing to `~/projects/...` blocks agents in other workspaces from reading `skills/paperless-lookup/SKILL.md`. Installing as a real directory under `~/.gemini/config/plugins/paperless-ngx` lets every workspace read the skill cleanly.

Requires `uv` and `node` installed locally. Enable **paperless-ngx** in Antigravity **Plugins / Customizations** if not already active.

## Running Tests

### Python Server Tests (`pytest`)

```bash
cd server
uv run pytest
```

### Node `PreToolUse` Hook Tests (`node --test`)

```bash
node --test server/tests/test_hook.mjs
```

### Rebuilding the Interactive MCP App UI

The compiled single-file HTML bundle (`server/src/paperless_mcp/ui/app.html`) is checked into the repo so users don't need `npm install` to run the plugin. To rebuild after editing `ui/src/`:

```bash
npm install --prefix ui
npm run build --prefix ui
```

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for live verification to-dos and tracked feature requests (including an optional future interactive MCP App UI).

## License

MIT — see [LICENSE](./LICENSE).
