# Roadmap, To-Dos & Feature Requests

Tracking setup items and potential future enhancements for `mcp-paperless-ngx`.

## To-Dos (Live Verification)

- [x] Create dedicated read-only Paperless-ngx user with View-only permissions.
- [x] Save API token outside Git at `~/.config/paperless-mcp/api-token` (`chmod 600`).
- [x] Verify live connectivity in Antigravity with `paperless_health` and `list_tags`.
- [x] Run end-to-end Stage 1 → explicit approval → Stage 2 verification for both `get_document_ocr` and `fetch_document_pdf`.
- [ ] Decide whether to configure `PAPERLESS_ALLOWED_TAGS` in `~/.config/paperless-mcp/config.env` (and/or refine Paperless object-level view permissions on tags/correspondents).

## Feature Requests

### Interactive MCP App UI (`ui://paperless-ngx/app.html`)

The Paperless-ngx web UI remains the primary interface for managing documents. The built-in Antigravity MCP App UI focuses on human-in-the-loop agent workflows (inline in chat on `search_documents`, and openable from the side pane "+" menu or sidebar via `open_paperless_browser`):

- [x] **One-click Stage 1 → Stage 2 approval picker:** Renders `search_documents` results as an interactive table with checkboxes, **Approve for OCR** / **Approve for PDF** buttons, and **Attach to Next Message** context pills.
- [x] **Zero-context-leak human triage (`visibility: ["app"]`):** `app_preview_document` lets the user preview metadata and an OCR snippet inside the iframe before exposing any text to the LLM.
- [x] **Deep-link bridge:** **Open ↗** button links directly to `<PAPERLESS_URL>/documents/<id>/details` via `app.openLink()`.

### Server, Guardrails & Developer Experience

- [ ] **Optional single-use `preview_token` mode:** Track consumed nonces in memory if one-shot replay prevention is desired beyond the 10-minute HMAC TTL.
- [ ] **Optional read-only custom fields / notes inspection:** Expose custom fields or document notes under Stage 2 approval if needed for tax/financial workflows.
- [ ] **CI workflow:** Add a GitHub Actions workflow running `uv run pytest` and `node --test server/tests/test_hook.mjs` on pushes and pull requests.
