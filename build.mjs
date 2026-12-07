// 產生兩個單檔網頁：
//   dist/quest.html  連線版（網頁模式與 MCP App 共用，不含答案）
//   dist/demo.html   離線展示版（題目與答案打包在內，可直接丟到任何靜態空間）
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const template = readFileSync("web/index.html", "utf8");
mkdirSync("dist", { recursive: true });

for (const mode of ["server", "demo"]) {
  const r = await build({
    entryPoints: ["web/app.js"], bundle: true, write: false, format: "iife",
    minify: true, target: "es2020", platform: "browser",
    define: { __MODE__: JSON.stringify(mode) }, legalComments: "none",
  });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  const html = template.replace("<script>/*APP_JS*/</script>", () => `<script>${js}</script>`);
  const out = mode === "server" ? "dist/quest.html" : "dist/demo.html";
  writeFileSync(out, html);
  console.log(`${out}  ${(html.length / 1024).toFixed(0)} KB`);
}

// 安全檢查：連線版不可以夾帶答案
const q = readFileSync("dist/quest.html", "utf8");
const cfg = JSON.parse(readFileSync("quest.config.json", "utf8"));
const leaks = [cfg.final.word, ...cfg.ports.flatMap((p) => [p.hint, ...(Array.isArray(p.answer) ? p.answer : [])])]
  .filter((s) => typeof s === "string" && s.length > 3 && q.includes(s));
if (leaks.length) { console.error("連線版夾帶了答案：", leaks); process.exit(1); }
console.log("連線版未夾帶答案 ✓");
