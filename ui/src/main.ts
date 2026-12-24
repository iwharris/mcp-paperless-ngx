import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

interface DocMeta {
  id: number;
  title?: string | null;
  created?: string | null;
  added?: string | null;
  modified?: string | null;
  correspondent?: string | null;
  document_type?: string | null;
  tags?: string[];
  page_count?: number | null;
  original_file_name?: string | null;
  archive_serial_number?: number | null;
}

interface TaxonomyItem {
  id: number;
  name: string;
  document_count: number;
}

interface SearchPayload {
  count: number;
  page: number;
  limit: number;
  results: DocMeta[];
  base_url?: string;
  allowed_tags?: string[];
  curated?: boolean;
  view_title?: string | null;
  view_reason?: string | null;
  tags?: TaxonomyItem[];
  correspondents?: TaxonomyItem[];
  document_types?: TaxonomyItem[];
}

interface PreviewPayload {
  document: DocMeta;
  ocr_snippet: string;
  total_chars: number;
  truncated: boolean;
  thumbnail_data_url?: string | null;
  base_url?: string;
}

interface State {
  loading: boolean;
  searching: boolean;
  error: string | null;
  notice: string | null;
  baseUrl: string;
  allowedTags: string[];
  curated: boolean;
  viewTitle: string | null;
  viewReason: string | null;
  count: number;
  page: number;
  limit: number;
  results: DocMeta[];
  query: string;
  selectedTag: string;
  selectedCorrespondent: string;
  selectedDocType: string;
  ordering: string;
  tags: TaxonomyItem[];
  correspondents: TaxonomyItem[];
  documentTypes: TaxonomyItem[];
  filtersLoaded: boolean;
  selectedIds: Map<number, DocMeta>;
  attachedContext: boolean;
  previewLoadingId: number | null;
  preview: PreviewPayload | null;
  canCallTools: boolean;
  canSendMessage: boolean;
  canUpdateContext: boolean;
  canOpenLinks: boolean;
}

const state: State = {
  loading: true,
  searching: false,
  error: null,
  notice: null,
  baseUrl: "",
  allowedTags: [],
  curated: false,
  viewTitle: null,
  viewReason: null,
  count: 0,
  page: 1,
  limit: 20,
  results: [],
  query: "",
  selectedTag: "",
  selectedCorrespondent: "",
  selectedDocType: "",
  ordering: "-created",
  tags: [],
  correspondents: [],
  documentTypes: [],
  filtersLoaded: false,
  selectedIds: new Map<number, DocMeta>(),
  attachedContext: false,
  previewLoadingId: null,
  preview: null,
  canCallTools: false,
  canSendMessage: false,
  canUpdateContext: false,
  canOpenLinks: false,
};

const app = new App({ name: "Paperless-ngx Browser", version: "0.1.0" }, {});

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function extractStructured<T>(result: unknown): T | null {
  if (!result || typeof result !== "object") return null;
  const r = result as {
    structuredContent?: unknown;
    content?: Array<{ type?: string; text?: string }>;
  };
  if (r.structuredContent && typeof r.structuredContent === "object") {
    return r.structuredContent as T;
  }
  if (Array.isArray(r.content)) {
    for (const block of r.content) {
      if (block?.type === "text" && typeof block.text === "string") {
        try {
          const parsed = JSON.parse(block.text);
          if (parsed && typeof parsed === "object") {
            return parsed as T;
          }
        } catch {
          // Ignore non-JSON text blocks.
        }
      }
    }
  }
  return null;
}

function extractErrorText(result: unknown): string {
  if (!result || typeof result !== "object") return "Tool call failed.";
  const r = result as { content?: Array<{ type?: string; text?: string }> };
  if (Array.isArray(r.content)) {
    const text = r.content
      .filter((b) => b?.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join(" ")
      .trim();
    if (text) return text;
  }
  return "Tool call failed.";
}

function buildPaperlessDocUrl(docId: number): string | null {
  if (!state.baseUrl) return null;
  try {
    const parsed = new URL(state.baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const base = state.baseUrl.replace(/\/+$/, "");
    return `${base}/documents/${encodeURIComponent(String(docId))}/details`;
  } catch {
    return null;
  }
}

function applySearchPayload(
  payload: SearchPayload,
  opts: { isInteractiveSearch?: boolean } = {}
): void {
  state.count = typeof payload.count === "number" ? payload.count : 0;
  state.page = typeof payload.page === "number" ? payload.page : 1;
  state.limit = typeof payload.limit === "number" ? payload.limit : 20;
  state.results = Array.isArray(payload.results) ? payload.results : [];
  if (opts.isInteractiveSearch) {
    state.curated = false;
    state.viewTitle = null;
    state.viewReason = null;
  } else {
    state.curated = Boolean(payload.curated);
    state.viewTitle = typeof payload.view_title === "string" ? payload.view_title : null;
    state.viewReason = typeof payload.view_reason === "string" ? payload.view_reason : null;
    state.selectedIds.clear();
  }
  if (typeof payload.base_url === "string" && payload.base_url) {
    state.baseUrl = payload.base_url;
  }
  if (Array.isArray(payload.allowed_tags)) {
    state.allowedTags = payload.allowed_tags;
  }
  if (Array.isArray(payload.tags)) {
    state.tags = payload.tags;
    state.filtersLoaded = true;
  }
  if (Array.isArray(payload.correspondents)) {
    state.correspondents = payload.correspondents;
    state.filtersLoaded = true;
  }
  if (Array.isArray(payload.document_types)) {
    state.documentTypes = payload.document_types;
    state.filtersLoaded = true;
  }
}

async function loadFiltersIfNeeded(): Promise<void> {
  if (state.filtersLoaded || !state.canCallTools) return;
  state.filtersLoaded = true;
  try {
    const res = await app.callServerTool({
      name: "app_list_filters",
      arguments: {},
    });
    if (res.isError) return;
    const data = extractStructured<{
      tags?: TaxonomyItem[];
      correspondents?: TaxonomyItem[];
      document_types?: TaxonomyItem[];
      allowed_tags?: string[];
      base_url?: string;
    }>(res);
    if (!data) return;
    if (Array.isArray(data.tags)) state.tags = data.tags;
    if (Array.isArray(data.correspondents)) state.correspondents = data.correspondents;
    if (Array.isArray(data.document_types)) state.documentTypes = data.document_types;
    if (Array.isArray(data.allowed_tags)) state.allowedTags = data.allowed_tags;
    if (typeof data.base_url === "string" && data.base_url) state.baseUrl = data.base_url;
    render();
  } catch {
    // Non-fatal; search input still works without filter dropdowns.
  }
}

async function runSearch(page = 1): Promise<void> {
  if (!state.canCallTools) return;
  state.searching = true;
  state.error = null;
  state.notice = null;
  render();

  const args: Record<string, unknown> = {
    page,
    limit: state.limit || 20,
  };
  if (state.query.trim()) args.query = state.query.trim();
  if (state.selectedTag) args.tags = [state.selectedTag];
  if (state.selectedCorrespondent) args.correspondent = state.selectedCorrespondent;
  if (state.selectedDocType) args.document_type = state.selectedDocType;
  if (state.ordering) args.ordering = state.ordering;

  try {
    const res = await app.callServerTool({
      name: "app_search_documents",
      arguments: args,
    });
    if (res.isError) {
      state.error = extractErrorText(res);
    } else {
      const payload = extractStructured<SearchPayload>(res);
      if (payload) {
        applySearchPayload(payload, { isInteractiveSearch: true });
      } else {
        state.error = "Received unexpected response from Paperless-ngx server.";
      }
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.loading = false;
    state.searching = false;
    render();
  }
}

async function previewDocument(docId: number): Promise<void> {
  if (!state.canCallTools) return;
  state.previewLoadingId = docId;
  state.error = null;
  render();

  try {
    const res = await app.callServerTool({
      name: "app_preview_document",
      arguments: { document_id: docId, max_chars: 2500 },
    });
    if (res.isError) {
      state.error = extractErrorText(res);
    } else {
      const data = extractStructured<PreviewPayload>(res);
      if (data) {
        state.preview = data;
        if (data.base_url) state.baseUrl = data.base_url;
      } else {
        state.error = "Unable to parse document preview response.";
      }
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  } finally {
    state.previewLoadingId = null;
    render();
  }
}

async function approveDocumentsForAgent(
  docs: DocMeta[],
  mode: "ocr" | "pdf"
): Promise<void> {
  if (!state.canSendMessage || docs.length === 0) return;
  state.error = null;

  const docLines = docs
    .map((d) => {
      const title = d.title || "(untitled)";
      const date = d.created ? ` (${d.created})` : "";
      const corr = d.correspondent ? ` — ${d.correspondent}` : "";
      return `- Document ID ${d.id}: ${title}${date}${corr}`;
    })
    .join("\n");

  const toolInstruction =
    mode === "ocr"
      ? "Fetch a preview_token with get_document_metadata and then call get_document_ocr with confirm=true for these approved document ID(s)."
      : "Fetch a preview_token with get_document_metadata and then call fetch_document_pdf with confirm=true and inspect visually with read_file for these approved document ID(s).";

  const text = `I explicitly approve Stage 2 ${mode.toUpperCase()} retrieval for the following Paperless-ngx document(s):\n${docLines}\n\n${toolInstruction}`;

  try {
    const res = await app.sendMessage({
      role: "user",
      content: [{ type: "text", text }],
    });
    if (res.isError) {
      state.error = "Host rejected sending approval message to the conversation.";
    } else {
      state.notice = `Sent Stage 2 ${mode.toUpperCase()} approval for ${docs.length} document(s) to the conversation.`;
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  }
  render();
}

async function attachSelectionToContext(docs: DocMeta[]): Promise<void> {
  if (!state.canUpdateContext || docs.length === 0) return;
  state.error = null;

  const summary = docs
    .map(
      (d) =>
        `ID ${d.id} | Title: ${d.title ?? "(untitled)"} | Date: ${d.created ?? "unknown"} | Correspondent: ${d.correspondent ?? "none"} | Tags: ${(d.tags ?? []).join(", ") || "none"}`
    )
    .join("\n");

  const first = docs[0];
  const label =
    docs.length === 1
      ? `Paperless #${first.id}: ${(first.title ?? "Document").slice(0, 32)}`
      : `Paperless: ${docs.length} docs selected (#${first.id}, ...)`;

  try {
    await app.updateModelContext({
      content: [
        {
          type: "text",
          text: `User selected Paperless-ngx document(s) in the browser UI (Stage 1 metadata — ask or confirm before Stage 2 unless user approves in their message):\n${summary}`,
          _meta: {
            "com.google.antigravity/ui": { label },
          },
        } as unknown as { type: "text"; text: string },
      ],
    });
    state.attachedContext = true;
    state.notice = `Attached ${docs.length} document(s) as context for your next message.`;
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  }
  render();
}

async function clearAttachedContext(): Promise<void> {
  if (!state.canUpdateContext) return;
  try {
    await app.updateModelContext({ content: [] });
    state.attachedContext = false;
    state.notice = "Cleared attached Paperless context.";
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
  }
  render();
}

async function openInPaperless(docId: number): Promise<void> {
  if (!state.canOpenLinks) return;
  const url = buildPaperlessDocUrl(docId);
  if (!url) return;
  try {
    const res = await app.openLink({ url });
    if (res.isError) {
      state.error = "Unable to open Paperless-ngx link outside the app.";
      render();
    }
  } catch (err) {
    state.error = err instanceof Error ? err.message : String(err);
    render();
  }
}

function renderFilters(): HTMLElement {
  const form = el("form", "filters");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void runSearch(1);
  });

  const searchInput = el("input", "input search-input");
  searchInput.type = "search";
  searchInput.placeholder = "Search Paperless-ngx titles, tags, OCR...";
  searchInput.value = state.query;
  searchInput.addEventListener("input", () => {
    state.query = searchInput.value;
  });
  form.appendChild(searchInput);

  if (state.tags.length > 0) {
    const tagSel = el("select", "select");
    tagSel.setAttribute("aria-label", "Filter by tag");
    const defaultOpt = el("option", undefined, "All tags");
    defaultOpt.value = "";
    tagSel.appendChild(defaultOpt);
    for (const tag of state.tags) {
      const opt = el("option", undefined, `${tag.name} (${tag.document_count})`);
      opt.value = tag.name;
      if (state.selectedTag.toLowerCase() === tag.name.toLowerCase()) {
        opt.selected = true;
      }
      tagSel.appendChild(opt);
    }
    tagSel.addEventListener("change", () => {
      state.selectedTag = tagSel.value;
      void runSearch(1);
    });
    form.appendChild(tagSel);
  }

  if (state.correspondents.length > 0) {
    const corrSel = el("select", "select");
    corrSel.setAttribute("aria-label", "Filter by correspondent");
    const defaultOpt = el("option", undefined, "All correspondents");
    defaultOpt.value = "";
    corrSel.appendChild(defaultOpt);
    for (const corr of state.correspondents) {
      const opt = el("option", undefined, `${corr.name} (${corr.document_count})`);
      opt.value = corr.name;
      if (state.selectedCorrespondent.toLowerCase() === corr.name.toLowerCase()) {
        opt.selected = true;
      }
      corrSel.appendChild(opt);
    }
    corrSel.addEventListener("change", () => {
      state.selectedCorrespondent = corrSel.value;
      void runSearch(1);
    });
    form.appendChild(corrSel);
  }

  if (state.documentTypes.length > 0) {
    const dtSel = el("select", "select");
    dtSel.setAttribute("aria-label", "Filter by document type");
    const defaultOpt = el("option", undefined, "All types");
    defaultOpt.value = "";
    dtSel.appendChild(defaultOpt);
    for (const dt of state.documentTypes) {
      const opt = el("option", undefined, `${dt.name} (${dt.document_count})`);
      opt.value = dt.name;
      if (state.selectedDocType.toLowerCase() === dt.name.toLowerCase()) {
        opt.selected = true;
      }
      dtSel.appendChild(opt);
    }
    dtSel.addEventListener("change", () => {
      state.selectedDocType = dtSel.value;
      void runSearch(1);
    });
    form.appendChild(dtSel);
  }

  const sortSel = el("select", "select");
  sortSel.setAttribute("aria-label", "Sort documents");
  for (const [val, label] of [
    ["-created", "Sort: Created (newest)"],
    ["-added", "Sort: Added (newest)"],
    ["-modified", "Sort: Modified (newest)"],
    ["title", "Sort: Title (A–Z)"],
  ] as const) {
    const opt = el("option", undefined, label);
    opt.value = val;
    if (state.ordering === val) opt.selected = true;
    sortSel.appendChild(opt);
  }
  sortSel.addEventListener("change", () => {
    state.ordering = sortSel.value;
    void runSearch(1);
  });
  form.appendChild(sortSel);

  const searchBtn = el("button", "btn btn-primary", state.searching ? "Searching..." : "Search");
  searchBtn.type = "submit";
  searchBtn.disabled = state.searching || !state.canCallTools;
  form.appendChild(searchBtn);

  if (state.query || state.selectedTag || state.selectedCorrespondent || state.selectedDocType) {
    const clearBtn = el("button", "btn", "Clear");
    clearBtn.type = "button";
    clearBtn.disabled = state.searching;
    clearBtn.addEventListener("click", () => {
      state.query = "";
      state.selectedTag = "";
      state.selectedCorrespondent = "";
      state.selectedDocType = "";
      void runSearch(1);
    });
    form.appendChild(clearBtn);
  }

  return form;
}

function renderActionBar(): HTMLElement | null {
  if (!state.canSendMessage && !state.canUpdateContext) return null;

  const bar = el("div", "action-bar");
  const selectedDocs = Array.from(state.selectedIds.values());

  const left = el("div", "action-group");
  left.appendChild(
    el(
      "span",
      "pill",
      selectedDocs.length === 0
        ? "Select document(s) to approve for Stage 2"
        : `${selectedDocs.length} selected`
    )
  );
  if (selectedDocs.length > 0) {
    const clearSelBtn = el("button", "btn btn-sm", "Clear selection");
    clearSelBtn.type = "button";
    clearSelBtn.addEventListener("click", () => {
      state.selectedIds.clear();
      render();
    });
    left.appendChild(clearSelBtn);
  }
  bar.appendChild(left);

  const right = el("div", "action-group");
  if (state.canSendMessage) {
    const ocrBtn = el("button", "btn btn-sm btn-primary", "Approve for OCR");
    ocrBtn.type = "button";
    ocrBtn.disabled = selectedDocs.length === 0;
    ocrBtn.addEventListener("click", () => {
      void approveDocumentsForAgent(selectedDocs, "ocr");
    });
    right.appendChild(ocrBtn);

    const pdfBtn = el("button", "btn btn-sm btn-secondary", "Approve for PDF");
    pdfBtn.type = "button";
    pdfBtn.disabled = selectedDocs.length === 0;
    pdfBtn.addEventListener("click", () => {
      void approveDocumentsForAgent(selectedDocs, "pdf");
    });
    right.appendChild(pdfBtn);
  }

  if (state.canUpdateContext) {
    const attachBtn = el("button", "btn btn-sm", "Attach to Next Message");
    attachBtn.type = "button";
    attachBtn.disabled = selectedDocs.length === 0;
    attachBtn.addEventListener("click", () => {
      void attachSelectionToContext(selectedDocs);
    });
    right.appendChild(attachBtn);

    if (state.attachedContext) {
      const clearCtxBtn = el("button", "btn btn-sm", "Clear Attached");
      clearCtxBtn.type = "button";
      clearCtxBtn.addEventListener("click", () => {
        void clearAttachedContext();
      });
      right.appendChild(clearCtxBtn);
    }
  }

  bar.appendChild(right);
  return bar;
}

function renderPreviewCard(): HTMLElement | null {
  if (!state.preview) return null;
  const {
    document: doc,
    ocr_snippet: snippet,
    total_chars: totalChars,
    truncated,
    thumbnail_data_url: thumbUrl,
  } = state.preview;

  const card = el("section", "preview-card");
  const header = el("div", "preview-header");

  const titleWrap = el("div");
  titleWrap.appendChild(el("h3", "preview-title", `#${doc.id} — ${doc.title ?? "(untitled)"}`));

  const meta = el("div", "preview-meta");
  if (doc.created) meta.appendChild(el("span", undefined, `Date: ${doc.created}`));
  if (doc.correspondent) meta.appendChild(el("span", undefined, `Correspondent: ${doc.correspondent}`));
  if (doc.document_type) meta.appendChild(el("span", undefined, `Type: ${doc.document_type}`));
  if (doc.page_count != null) meta.appendChild(el("span", undefined, `Pages: ${doc.page_count}`));
  meta.appendChild(
    el(
      "span",
      undefined,
      truncated
        ? `Showing first ${snippet.length.toLocaleString()} of ${totalChars.toLocaleString()} OCR chars`
        : `${totalChars.toLocaleString()} OCR chars`
    )
  );
  titleWrap.appendChild(meta);
  header.appendChild(titleWrap);

  const actions = el("div", "action-group");
  actions.appendChild(el("span", "pill pill-warn", "Human-only preview (not sent to model)"));

  if (state.canSendMessage) {
    const ocrBtn = el("button", "btn btn-sm btn-primary", "Approve OCR");
    ocrBtn.type = "button";
    ocrBtn.addEventListener("click", () => {
      void approveDocumentsForAgent([doc], "ocr");
    });
    actions.appendChild(ocrBtn);

    const pdfBtn = el("button", "btn btn-sm btn-secondary", "Approve PDF");
    pdfBtn.type = "button";
    pdfBtn.addEventListener("click", () => {
      void approveDocumentsForAgent([doc], "pdf");
    });
    actions.appendChild(pdfBtn);
  }

  if (state.canOpenLinks && buildPaperlessDocUrl(doc.id)) {
    const openBtn = el("button", "btn btn-sm", "Open in Paperless ↗");
    openBtn.type = "button";
    openBtn.addEventListener("click", () => {
      void openInPaperless(doc.id);
    });
    actions.appendChild(openBtn);
  }

  const closeBtn = el("button", "btn btn-sm", "Close");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", () => {
    state.preview = null;
    render();
  });
  actions.appendChild(closeBtn);

  header.appendChild(actions);
  card.appendChild(header);

  const body = el("div", "preview-body");
  if (typeof thumbUrl === "string" && thumbUrl.startsWith("data:image/")) {
    const img = el("img", "preview-thumb");
    img.src = thumbUrl;
    img.alt = `Thumbnail preview for document #${doc.id}`;
    body.appendChild(img);
  }

  const pre = el(
    "pre",
    "preview-ocr",
    snippet.trim() ? snippet : "(No OCR text stored for this document.)"
  );
  body.appendChild(pre);
  card.appendChild(body);

  return card;
}

function renderTable(): HTMLElement {
  const wrap = el("div", "table-wrap");

  if (state.loading) {
    wrap.appendChild(el("div", "empty-state", "Loading Paperless-ngx metadata..."));
    return wrap;
  }

  if (state.results.length === 0) {
    wrap.appendChild(
      el("div", "empty-state", "No matching documents found. Try broadening your search or filters.")
    );
    return wrap;
  }

  const table = el("table");
  const thead = el("thead");
  const headerRow = el("tr");

  const showSelection = state.canSendMessage || state.canUpdateContext;
  if (showSelection) {
    const thCheck = el("th");
    const allChecked =
      state.results.length > 0 && state.results.every((d) => state.selectedIds.has(d.id));
    const checkAll = el("input");
    checkAll.type = "checkbox";
    checkAll.checked = allChecked;
    checkAll.setAttribute("aria-label", "Select all documents on page");
    checkAll.addEventListener("change", () => {
      if (checkAll.checked) {
        for (const doc of state.results) {
          state.selectedIds.set(doc.id, doc);
        }
      } else {
        for (const doc of state.results) {
          state.selectedIds.delete(doc.id);
        }
      }
      render();
    });
    thCheck.appendChild(checkAll);
    headerRow.appendChild(thCheck);
  }

  for (const heading of ["ID", "Title", "Date", "Correspondent", "Tags", "Pages", "Actions"]) {
    headerRow.appendChild(el("th", undefined, heading));
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = el("tbody");
  for (const doc of state.results) {
    const isSelected = state.selectedIds.has(doc.id);
    const tr = el("tr", isSelected ? "selected" : undefined);

    if (showSelection) {
      const tdCheck = el("td");
      const cb = el("input");
      cb.type = "checkbox";
      cb.checked = isSelected;
      cb.setAttribute("aria-label", `Select document ${doc.id}`);
      cb.addEventListener("change", () => {
        if (cb.checked) {
          state.selectedIds.set(doc.id, doc);
        } else {
          state.selectedIds.delete(doc.id);
        }
        render();
      });
      tdCheck.appendChild(cb);
      tr.appendChild(tdCheck);
    }

    tr.appendChild(el("td", "doc-id", `#${doc.id}`));

    const tdTitle = el("td");
    tdTitle.appendChild(el("div", "doc-title", doc.title ?? "(untitled)"));
    if (doc.original_file_name) {
      tdTitle.appendChild(el("div", "doc-file", doc.original_file_name));
    }
    tr.appendChild(tdTitle);

    tr.appendChild(el("td", undefined, doc.created ?? "—"));
    tr.appendChild(el("td", undefined, doc.correspondent ?? "—"));

    const tdTags = el("td");
    const tagList = el("div", "tag-list");
    const tags = Array.isArray(doc.tags) ? doc.tags : [];
    if (tags.length === 0) {
      tagList.appendChild(el("span", undefined, "—"));
    } else {
      for (const tag of tags) {
        tagList.appendChild(el("span", "tag", tag));
      }
    }
    tdTags.appendChild(tagList);
    tr.appendChild(tdTags);

    tr.appendChild(el("td", undefined, doc.page_count != null ? String(doc.page_count) : "—"));

    const tdActions = el("td");
    const rowActions = el("div", "row-actions");

    if (state.canCallTools) {
      const previewBtn = el(
        "button",
        "btn btn-sm",
        state.previewLoadingId === doc.id ? "Loading..." : "Preview"
      );
      previewBtn.type = "button";
      previewBtn.disabled = state.previewLoadingId !== null;
      previewBtn.title = "Human-only preview (does not send document text to the model)";
      previewBtn.addEventListener("click", () => {
        void previewDocument(doc.id);
      });
      rowActions.appendChild(previewBtn);
    }

    if (state.canOpenLinks && buildPaperlessDocUrl(doc.id)) {
      const openBtn = el("button", "btn btn-sm", "Open ↗");
      openBtn.type = "button";
      openBtn.title = "Open in Paperless-ngx web UI";
      openBtn.addEventListener("click", () => {
        void openInPaperless(doc.id);
      });
      rowActions.appendChild(openBtn);
    }

    tdActions.appendChild(rowActions);
    tr.appendChild(tdActions);

    tbody.appendChild(tr);
  }

  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function renderPagination(): HTMLElement | null {
  const totalPages = Math.max(1, Math.ceil(state.count / Math.max(1, state.limit)));
  if (state.count === 0) return null;

  const nav = el("div", "pagination");
  nav.appendChild(
    el(
      "span",
      undefined,
      `Showing ${state.results.length} of ${state.count.toLocaleString()} document(s) · Page ${state.page} of ${totalPages}`
    )
  );

  if (state.canCallTools && totalPages > 1) {
    const btns = el("div", "action-group");
    const prevBtn = el("button", "btn btn-sm", "← Prev");
    prevBtn.type = "button";
    prevBtn.disabled = state.searching || state.page <= 1;
    prevBtn.addEventListener("click", () => {
      void runSearch(state.page - 1);
    });
    btns.appendChild(prevBtn);

    const nextBtn = el("button", "btn btn-sm", "Next →");
    nextBtn.type = "button";
    nextBtn.disabled = state.searching || state.page >= totalPages;
    nextBtn.addEventListener("click", () => {
      void runSearch(state.page + 1);
    });
    btns.appendChild(nextBtn);

    nav.appendChild(btns);
  }

  return nav;
}

function render(): void {
  const root = document.getElementById("app");
  if (!root) return;
  root.replaceChildren();

  const shell = el("div", "shell");

  const header = el("header", "header");
  const brand = el("div", "brand");
  brand.appendChild(el("div", "brand-badge", "P"));
  brand.appendChild(el("h1", "brand-title", "Paperless-ngx"));
  brand.appendChild(el("span", "pill pill-safe", "Read-Only · Stage 1 Metadata"));
  header.appendChild(brand);

  const badges = el("div", "action-group");
  if (state.allowedTags.length > 0) {
    badges.appendChild(
      el("span", "pill pill-info", `Tag filter: ${state.allowedTags.join(", ")}`)
    );
  }
  if (!state.canSendMessage && !state.canUpdateContext) {
    badges.appendChild(el("span", "pill", "Browse & Preview Mode"));
  }
  header.appendChild(badges);
  shell.appendChild(header);

  if (state.canCallTools) {
    shell.appendChild(renderFilters());
  }

  if (state.curated) {
    const banner = el("div", "curated-banner");
    const copy = el("div");
    copy.appendChild(
      el(
        "div",
        "curated-title",
        state.viewTitle ?? `Curated Shortlist (${state.results.length} document${state.results.length === 1 ? "" : "s"})`
      )
    );
    if (state.viewReason) {
      copy.appendChild(el("div", "curated-reason", state.viewReason));
    }
    banner.appendChild(copy);

    if (state.canCallTools) {
      const browseAllBtn = el("button", "btn btn-sm", "Browse All Documents");
      browseAllBtn.type = "button";
      browseAllBtn.disabled = state.searching;
      browseAllBtn.addEventListener("click", () => {
        state.query = "";
        state.selectedTag = "";
        state.selectedCorrespondent = "";
        state.selectedDocType = "";
        void runSearch(1);
      });
      banner.appendChild(browseAllBtn);
    }
    shell.appendChild(banner);
  }

  if (state.error) {
    const errBanner = el("div", "status-banner error");
    errBanner.appendChild(el("span", undefined, state.error));
    const dismiss = el("button", "btn btn-sm", "Dismiss");
    dismiss.type = "button";
    dismiss.addEventListener("click", () => {
      state.error = null;
      render();
    });
    errBanner.appendChild(dismiss);
    shell.appendChild(errBanner);
  } else if (state.notice) {
    const okBanner = el("div", "status-banner success");
    okBanner.appendChild(el("span", undefined, state.notice));
    const dismiss = el("button", "btn btn-sm", "Dismiss");
    dismiss.type = "button";
    dismiss.addEventListener("click", () => {
      state.notice = null;
      render();
    });
    okBanner.appendChild(dismiss);
    shell.appendChild(okBanner);
  }

  const actionBar = renderActionBar();
  if (actionBar) shell.appendChild(actionBar);

  const previewCard = renderPreviewCard();
  if (previewCard) shell.appendChild(previewCard);

  shell.appendChild(renderTable());

  const pagination = renderPagination();
  if (pagination) shell.appendChild(pagination);

  root.appendChild(shell);
}

// Register all handlers BEFORE app.connect() so no initial notification is missed.
app.ontoolinput = ({ arguments: args }) => {
  state.loading = true;
  state.error = null;
  if (args && typeof args === "object") {
    const a = args as Record<string, unknown>;
    if (typeof a.query === "string") state.query = a.query;
    if (typeof a.correspondent === "string") state.selectedCorrespondent = a.correspondent;
    if (typeof a.document_type === "string") state.selectedDocType = a.document_type;
    if (typeof a.ordering === "string" && a.ordering.trim()) state.ordering = a.ordering.trim();
    if (typeof a.tags === "string") {
      state.selectedTag = a.tags.split(",")[0]?.trim() ?? "";
    } else if (Array.isArray(a.tags) && typeof a.tags[0] === "string") {
      state.selectedTag = a.tags[0];
    }
  }
  render();
};

app.ontoolresult = (result) => {
  state.loading = false;
  if (result.isError) {
    state.error = extractErrorText(result);
  } else {
    const payload = extractStructured<SearchPayload>(result);
    if (payload) {
      applySearchPayload(payload);
    }
  }
  render();
  void loadFiltersIfNeeded();
};

app.ontoolcancelled = () => {
  state.loading = false;
  state.searching = false;
  state.notice = "Tool call cancelled.";
  render();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init(): Promise<void> {
  render();
  await app.connect();

  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  const caps = app.getHostCapabilities();
  state.canCallTools = Boolean(caps?.serverTools);
  state.canSendMessage = Boolean(caps?.message);
  state.canUpdateContext = Boolean(caps?.updateModelContext);
  state.canOpenLinks = Boolean(caps?.openLinks);
  render();
}

void init();
