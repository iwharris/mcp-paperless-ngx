import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outHtmlPath = resolve(__dirname, "../server/src/paperless_mcp/ui/app.html");

const result = await esbuild.build({
  entryPoints: [resolve(__dirname, "src/main.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2022"],
  write: false,
});

const bundledJs = result.outputFiles[0].text.replace(/<\/script>/gi, "<\\/script>");
const css = readFileSync(resolve(__dirname, "src/styles.css"), "utf8");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Paperless-ngx Document Browser</title>
  <style>${css}</style>
</head>
<body>
  <div id="app"></div>
  <script>${bundledJs}</script>
</body>
</html>
`;

mkdirSync(dirname(outHtmlPath), { recursive: true });
writeFileSync(outHtmlPath, html, "utf8");
console.log(`Built ${outHtmlPath} (${Buffer.byteLength(html, "utf8")} bytes)`);
