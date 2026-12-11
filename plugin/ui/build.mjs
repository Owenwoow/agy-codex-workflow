import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "dist");
fs.mkdirSync(distDir, { recursive: true });

function buildTailwindCss() {
  const inputCss = path.join(__dirname, "src", "styles", "app.css");
  const outCss = path.join(os.tmpdir(), `agy-codex-ui-${process.pid}.css`);
  const cliEntry = path.join(__dirname, "node_modules", "@tailwindcss", "cli", "dist", "index.mjs");
  try {
    execFileSync(process.execPath, [cliEntry, "-i", inputCss, "-o", outCss, "--minify"], {
      cwd: __dirname,
      stdio: "inherit",
    });
    return fs.readFileSync(outCss, "utf-8");
  } finally {
    try {
      fs.unlinkSync(outCss);
    } catch {
      // ignore temp cleanup errors
    }
  }
}

const compiledCss = buildTailwindCss().replaceAll("</style>", "<\\/style>");

async function buildSingleHtml(entryFile, title, outFile, bodyClass = "") {
  const res = await esbuild.build({
    entryPoints: [path.join(__dirname, "src", entryFile)],
    bundle: true,
    jsx: "automatic",
    jsxImportSource: "react",
    format: "esm",
    minify: true,
    treeShaking: true,
    write: false,
    target: ["es2022"],
    define: {
      "process.env.NODE_ENV": '"production"',
    },
  });

  const jsCode = res.outputFiles[0].text.replaceAll("</script>", "<\\/script>");
  const bodyAttr = bodyClass ? ` class="${bodyClass}"` : "";
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<style>${compiledCss}</style>
</head>
<body${bodyAttr}>
<div id="app"></div>
<script type="module">
${jsCode}
</script>
</body>
</html>
`;
  const target = path.join(distDir, outFile);
  fs.writeFileSync(target, html, "utf-8");
  console.log(`Built ${outFile} (${(Buffer.byteLength(html, "utf-8") / 1024).toFixed(1)} KB)`);
}

await buildSingleHtml("sidebar.tsx", "Codex Live", "sidebar.html", "surface-sidebar");
await buildSingleHtml("dashboard.tsx", "AGY × Codex Manager", "dashboard.html", "surface-dashboard");
await buildSingleHtml("card.tsx", "Codex Dispatch", "card.html", "surface-card");
