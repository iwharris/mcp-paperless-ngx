import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALLOWED_TOOLS,
  evaluatePreToolUse,
} from "../../scripts/enforce-readonly.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOOK_SCRIPT = resolve(__dirname, "../../scripts/enforce-readonly.mjs");

function runHookCli(stdinText) {
  const proc = spawnSync(process.execPath, [HOOK_SCRIPT], {
    input: stdinText,
    encoding: "utf8",
  });
  assert.equal(proc.status, 0, `Hook must exit 0 (got ${proc.status}): ${proc.stderr}`);
  const parsed = JSON.parse(proc.stdout);
  // Strict protojson check: only "decision" and optional "reason" are allowed.
  for (const key of Object.keys(parsed)) {
    assert.ok(
      key === "decision" || key === "reason",
      `Unexpected protojson key in hook output: ${key}`
    );
  }
  return parsed;
}

test("allows all 11 model-callable read-only tools via call_mcp_tool", () => {
  assert.equal(ALLOWED_TOOLS.size, 11);
  for (const toolName of ALLOWED_TOOLS) {
    const res = evaluatePreToolUse({
      toolCall: {
        name: "call_mcp_tool",
        args: {
          ServerName: "paperless-ngx_paperless-ngx",
          ToolName: toolName,
          Arguments: {},
        },
      },
    });
    assert.deepEqual(res, { decision: "allow" }, `Expected allow for ${toolName}`);
  }
});

test("denies model calls to app-only UI preview tool (defense in depth)", () => {
  const res = evaluatePreToolUse({
    toolCall: {
      name: "call_mcp_tool",
      args: {
        ServerName: "paperless-ngx_paperless-ngx",
        ToolName: "app_preview_document",
        Arguments: { document_id: 101 },
      },
    },
  });
  assert.equal(res.decision, "deny");
});

test("allows all 8 read-only tools via direct/namespaced MCP tool names", () => {
  for (const toolName of ALLOWED_TOOLS) {
    for (const directName of [
      `paperless-ngx_paperless-ngx__${toolName}`,
      `mcp_paperless-ngx_${toolName}`,
      `paperless-ngx:${toolName}`,
    ]) {
      const res = evaluatePreToolUse({
        toolCall: { name: directName, args: {} },
      });
      assert.deepEqual(res, { decision: "allow" }, `Expected allow for ${directName}`);
    }
  }

  // Bare tool name that matches .*[Pp]aperless.*
  assert.deepEqual(
    evaluatePreToolUse({ toolCall: { name: "paperless_health", args: {} } }),
    { decision: "allow" }
  );
});

test("denies write, destructive, and unknown Paperless tools via call_mcp_tool", () => {
  const blockedTools = [
    "delete_document",
    "update_document",
    "upload_document",
    "create_tag",
    "bulk_edit_documents",
    "paperless_delete",
    "search_documents_write",
    "",
  ];

  for (const badTool of blockedTools) {
    const res = evaluatePreToolUse({
      toolCall: {
        name: "call_mcp_tool",
        args: {
          ServerName: "paperless-ngx",
          ToolName: badTool,
          Arguments: {},
        },
      },
    });
    assert.equal(res.decision, "deny", `Expected deny for ${badTool}`);
    assert.ok(typeof res.reason === "string" && res.reason.length > 0);
  }
});

test("denies write and unknown direct Paperless tool names", () => {
  const blockedDirect = [
    "paperless_delete_document",
    "paperless-ngx_paperless-ngx__delete_document",
    "mcp_paperless-ngx_upload_document",
    "paperless_update_tags",
    "PaperlessAdminReset",
  ];

  for (const name of blockedDirect) {
    const res = evaluatePreToolUse({ toolCall: { name, args: {} } });
    assert.equal(res.decision, "deny", `Expected deny for ${name}`);
  }
});

test("ignores non-Paperless MCP servers and non-Paperless tools", () => {
  assert.deepEqual(
    evaluatePreToolUse({
      toolCall: {
        name: "call_mcp_tool",
        args: {
          ServerName: "unifi-mcp_unifi-network",
          ToolName: "unifi_read",
          Arguments: {},
        },
      },
    }),
    { decision: "allow" }
  );

  assert.deepEqual(
    evaluatePreToolUse({
      toolCall: { name: "read_file", args: { Path: "/tmp/example.txt" } },
    }),
    { decision: "allow" }
  );
});

test("fails closed on malformed payloads and invalid CLI JSON input", () => {
  const malformedInputs = [
    "",
    "   ",
    "{not valid json",
    "null",
    "[]",
    "{}",
    JSON.stringify({ toolCall: {} }),
    JSON.stringify({ toolCall: { name: "call_mcp_tool", args: {} } }),
    JSON.stringify({ toolCall: { name: "call_mcp_tool", args: "not-an-object" } }),
  ];

  for (const input of malformedInputs) {
    const res = runHookCli(input);
    assert.equal(res.decision, "deny", `Expected fail-closed deny for input: ${input}`);
    assert.ok(res.reason.includes("fail-closed"));
  }
});

test("CLI end-to-end allows valid Paperless read and denies write", () => {
  const allowRes = runHookCli(
    JSON.stringify({
      hookEventName: "PreToolUse",
      toolCall: {
        id: "toolu_1",
        name: "call_mcp_tool",
        args: {
          ServerName: "paperless-ngx_paperless-ngx",
          ToolName: "search_documents",
          Arguments: { query: "CRA" },
        },
      },
    })
  );
  assert.deepEqual(allowRes, { decision: "allow" });

  const denyRes = runHookCli(
    JSON.stringify({
      hookEventName: "PreToolUse",
      toolCall: {
        id: "toolu_2",
        name: "call_mcp_tool",
        args: {
          ServerName: "paperless-ngx_paperless-ngx",
          ToolName: "delete_document",
          Arguments: { document_id: 101 },
        },
      },
    })
  );
  assert.equal(denyRes.decision, "deny");
  assert.match(denyRes.reason, /delete_document/);
});
