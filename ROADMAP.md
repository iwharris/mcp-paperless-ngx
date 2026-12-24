# Roadmap, To-Dos & Feature Requests

Tracking setup items and potential future enhancements for `mcp-paperless-ngx`.

## To-Dos (Live Verification)

- [x] Create dedicated read-only Paperless-ngx user with View-only permissions.
- [x] Save API token outside Git at `~/.config/paperless-mcp/api-token` (`chmod 600`).
- [x] Verify live connectivity in Antigravity with `paperless_health` and `list_tags`.
- [x] Run end-to-end Stage 1 → explicit approval → Stage 2 verification for both `get_document_ocr` and `fetch_document_pdf`.
- [x] Verify Paperless object-level view permissions and default permissions for Tags, Correspondents, and Document Types.

## Feature Requests

### Interactive MCP App UI (`ui://paperless-ngx/app.html`)

The Paperless-ngx web UI remains the primary interface for managing documents. The built-in Antigravity MCP App UI focuses on human-in-the-loop agent workflows — `search_documents` stays headless for quiet multi-query discovery, while `open_paperless_browser` renders a curated shortlist (`document_ids`) or full browser in the side pane (`+` menu) and sidebar:

- [x] **One-click Stage 1 → Stage 2 approval picker:** Renders curated shortlists or archive searches as an interactive table with checkboxes, **Approve for OCR** / **Approve for PDF** buttons, and **Attach to Next Message** context pills.
- [x] **Zero-context-leak human triage (`visibility: ["app"]`):** `app_preview_document` lets the user preview metadata and an OCR snippet inside the iframe before exposing any text to the LLM.
- [x] **Deep-link bridge:** **Open ↗** button links directly to `<PAPERLESS_URL>/documents/<id>/details` via `app.openLink()`.
- [x] **Visual thumbnail in human-only preview:** Renders `/api/documents/{id}/thumb/` as a base64 `data:` image inside the iframe preview card for scanned documents (hidden from the LLM).

### Server, Guardrails & Developer Experience

- [x] **CI workflow:** GitHub Actions workflow running `uv run pytest`, `node --test server/tests/test_hook.mjs`, manifest checks, and UI bundle freshness checks on pushes and pull requests.
- [x] **Taxonomy TTL cache:** In-memory monotonic TTL cache (`PAPERLESS_TAXONOMY_CACHE_TTL_SECONDS`, default `60s`) for tag/correspondent/document-type lookup maps.
- [x] **Optional privileged read-only introspection:** `inspect_paperless_config` (including `failed_tasks`) and `inspect_object_permissions` with graceful HTTP 403 degradation and optional `PAPERLESS_ADMIN_TOKEN_FILE` isolated from Stage 2 document retrieval.
- [x] **Richer search filters:** Supports `exclude_tags` (`tags__id__none`) and `any_tags` (`tags__id__in`) alongside AND `tags`.
- [ ] **Token-file permission check in `paperless_health`:** Emit a non-fatal warning if `PAPERLESS_TOKEN_FILE` is looser than `0600`.
- [ ] **Optional single-use `preview_token` mode:** Track consumed nonces in memory if one-shot replay prevention is desired beyond the 10-minute HMAC TTL.
- [ ] **Optional read-only custom fields / notes inspection:** Expose custom fields or document notes under Stage 2 approval if needed for tax/financial workflows.
