#!/usr/bin/env node
/**
 * Fail-closed PreToolUse guard for the Paperless-ngx Antigravity plugin.
 *
 * Enforces an explicit read-only allowlist of Paperless MCP tool names.
 * Always exits 0 with a strict protojson PreToolUse response so Antigravity
 * enforces "deny" on any error or unrecognized tool (rather than failing open).
 */

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ALLOWED_TOOLS = Object.freeze(
  new Set([
    "paperless_health",
    "inspect_paperless_config",
    "inspect_object_permissions",
    "list_tags",
    "list_correspondents",
    "list_document_types",
    "search_documents",
    "open_paperless_browser",
    "get_document_metadata",
    "get_document_ocr",
    "fetch_document_pdf",
  ])
);

const PAPERLESS_RE = /paperless/i;

// Matches namespaced direct MCP tool names such as:
// - paperless-ngx_paperless-ngx__search_documents
// - mcp_paperless-ngx_get_document_metadata
// - paperless-ngx:get_document_ocr
// - paperless_list_tags
const DIRECT_PREFIX_RE =
  /^(?:mcp_)?(?:paperless[-_]ngx(?:_paperless[-_]ngx)?|paperless)(?:__|[:/._-])([a-z][a-z0-9_]*)$/i;

function allow() {
  return { decision: "allow" };
}

function deny(reason) {
  return { decision: "deny", reason };
}

/**
 * Resolve a direct (non-call_mcp_tool) Paperless tool name to its bare tool name,
 * or return null if it does not match a known read-only Paperless tool pattern.
 */
export function extractDirectPaperlessToolName(toolName) {
  if (typeof toolName !== "string") {
    return null;
  }
  const trimmed = toolName.trim();
  if (ALLOWED_TOOLS.has(trimmed)) {
    return trimmed;
  }
  const match = DIRECT_PREFIX_RE.exec(trimmed);
  if (match && match[1]) {
    return match[1];
  }
  return null;
}

/**
 * Evaluate a PreToolUse hook payload and return { decision, reason? }.
 */
export function evaluatePreToolUse(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return deny("Paperless read-only guard: malformed PreToolUse payload (fail-closed).");
  }

  const { toolCall } = payload;
  if (!toolCall || typeof toolCall !== "object" || Array.isArray(toolCall)) {
    return deny("Paperless read-only guard: missing toolCall object (fail-closed).");
  }

  const rawToolName = toolCall.name;
  if (typeof rawToolName !== "string" || !rawToolName.trim()) {
    return deny("Paperless read-only guard: missing toolCall.name (fail-closed).");
  }

  const toolName = rawToolName.trim();

  if (toolName === "call_mcp_tool") {
    const args = toolCall.args;
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return deny("Paperless read-only guard: call_mcp_tool missing args object (fail-closed).");
    }

    const serverName =
      typeof args.ServerName === "string"
        ? args.ServerName.trim()
        : typeof args.serverName === "string"
          ? args.serverName.trim()
          : "";

    const mcpTool =
      typeof args.ToolName === "string"
        ? args.ToolName.trim()
        : typeof args.toolName === "string"
          ? args.toolName.trim()
          : "";

    if (!serverName) {
      return deny("Paperless read-only guard: call_mcp_tool missing ServerName (fail-closed).");
    }

    const targetsPaperless =
      PAPERLESS_RE.test(serverName) || PAPERLESS_RE.test(mcpTool);

    if (!targetsPaperless) {
      return allow();
    }

    if (!mcpTool) {
      return deny(
        `Paperless read-only guard: missing ToolName for server "${serverName}" (fail-closed).`
      );
    }

    if (ALLOWED_TOOLS.has(mcpTool)) {
      return allow();
    }

    return deny(
      `Paperless read-only guard: blocked non-allowlisted tool "${mcpTool}" on server "${serverName}".`
    );
  }

  if (!PAPERLESS_RE.test(toolName)) {
    return allow();
  }

  const bareName = extractDirectPaperlessToolName(toolName);
  if (bareName && ALLOWED_TOOLS.has(bareName)) {
    return allow();
  }

  return deny(
    `Paperless read-only guard: blocked non-allowlisted Paperless tool "${toolName}".`
  );
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  let result;
  try {
    const raw = await readStdin();
    if (!raw || !raw.trim()) {
      result = deny("Paperless read-only guard: empty stdin payload (fail-closed).");
    } else {
      const parsed = JSON.parse(raw);
      result = evaluatePreToolUse(parsed);
    }
  } catch {
    result = deny("Paperless read-only guard: invalid JSON input (fail-closed).");
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

function isDirectInvocation() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectInvocation()) {
  main().catch(() => {
    process.stdout.write(
      `${JSON.stringify(deny("Paperless read-only guard: unexpected hook error (fail-closed)."))}\n`
    );
  });
}
