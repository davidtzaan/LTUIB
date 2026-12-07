// 國際智慧商務探寶：一個程式同時提供
//   GET  /          遊戲網頁（手機瀏覽器開啟）
//   POST /api/call  網頁呼叫遊戲工具
//   /mcp            MCP 端點（Streamable HTTP），含 MCP App 介面
//   GET  /healthz   健康檢查
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler, hostHeaderValidation, originValidation } from "@modelcontextprotocol/node";
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { createEngine, QuestError } from "./src/engine.js";
import { callTool } from "./src/tools.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = process.env.DATA_DIR || join(ROOT, "data");
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS || `localhost,127.0.0.1,${new URL(PUBLIC_URL).hostname}`).split(",").map((s) => s.trim()).filter(Boolean);

// ---------- 設定與資料 ----------
const config = JSON.parse(readFileSync(process.env.QUEST_CONFIG || join(ROOT, "quest.config.json"), "utf8"));
if (process.env.ADMIN_PIN) config.adminPin = process.env.ADMIN_PIN;
if (config.adminPin === "2026") console.warn("⚠ 關主密碼仍是預設值 2026，正式活動前請設定 ADMIN_PIN。");

mkdirSync(join(DATA_DIR, "photos"), { recursive: true });
const TEAMS_FILE = join(DATA_DIR, "teams.json");
const teams = existsSync(TEAMS_FILE) ? JSON.parse(readFileSync(TEAMS_FILE, "utf8")) : {};
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { writeFileSync(TEAMS_FILE + ".tmp", JSON.stringify(teams, null, 1)); renameSync(TEAMS_FILE + ".tmp", TEAMS_FILE); }, 300);
}
const store = {
  get: (id) => teams[id],
  set: (id, t) => { teams[id] = t; persist(); },
  list: () => Object.values(teams),
  remove: (id) => { delete teams[id]; persist(); },
  savePhoto: (t, portId, dataUrl) => {
    const file = `${t.id}-${portId}.jpg`;
    writeFileSync(join(DATA_DIR, "photos", file), Buffer.from(dataUrl.split(",")[1], "base64"));
    t.photo = file;
  },
};
const engine = createEngine(config, store);

const html = () => readFileSync(join(ROOT, "dist", "quest.html"), "utf8");
if (!existsSync(join(ROOT, "dist", "quest.html"))) { console.error("找不到 dist/quest.html，請先執行 npm run build"); process.exit(1); }

// ---------- MCP ----------
const UI_URI = "ui://ltu-quest/quest.html";
const ok = (data, text) => ({ content: [{ type: "text", text: text ?? JSON.stringify(data) }], structuredContent: { data } });
const fail = (e) => ({ isError: true, content: [{ type: "text", text: e instanceof QuestError ? e.message : "伺服器發生錯誤。" }] });
const run = (name, summary) => async (args) => {
  try { const d = callTool(engine, name, args); return ok(d, summary ? summary(d) : undefined); }
  catch (e) { if (!(e instanceof QuestError)) console.error(e); return fail(e); }
};
const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)} 分 ${s % 60} 秒`; };
const stateText = (s) => `${s.team}：${s.portsDone}/${s.portsTotal} 港，剩 ${s.coins} 商務幣${s.final ? "，寶箱已開" : ""}。隊伍代碼 ${s.code}。`;

const teamId = z.string().describe("register_team 或 resume_team 回傳的 teamId");
const portId = z.enum(config.ports.map((p) => p.id)).describe("港口代號");
const pin = z.string().describe("關主密碼");
const both = (description) => ({ ui: { resourceUri: UI_URI, visibility: ["model", "app"] }, description });
const appOnly = { ui: { resourceUri: UI_URI, visibility: ["app"] } };

function buildMcpServer() {
  const server = new McpServer({ name: "ltu-quest", title: config.title, version: "1.0.0" });

  registerAppResource(server, "探寶遊戲介面", UI_URI, { description: "國際智慧商務探寶航線的互動遊戲介面" }, async () => ({
    contents: [{
      uri: UI_URI, mimeType: RESOURCE_MIME_TYPE, text: html(),
      _meta: { ui: { prefersBorder: false, csp: { resourceDomains: ["https://fonts.googleapis.com", "https://fonts.gstatic.com"] } } },
    }],
  }));

  registerAppTool(server, "open_quest", {
    title: "開啟探寶遊戲",
    description: `開啟「${config.title}」校園尋寶遊戲。使用者想玩、想開始、想看地圖或繼續遊戲時呼叫。不支援互動介面的環境可改用網址 ${PUBLIC_URL}/ 在手機上玩。`,
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: UI_URI } },
  }, async () => ok({ url: PUBLIC_URL + "/", ports: config.ports.length },
    `已開啟探寶遊戲。共有 ${config.ports.length} 個港口關卡，手機版網址：${PUBLIC_URL}/`));

  const tools = [
    ["get_config", "取得遊戲題目與關卡（不含答案）", z.object({}), appOnly, { readOnlyHint: true }],
    ["register_team", "登記新隊伍，回傳 teamId 與 4 碼隊伍代碼", z.object({ team: z.string().min(1).max(20), members: z.number().int().min(1).max(12).default(4) }), both(), {}, stateText],
    ["resume_team", "用隊名與 4 碼隊伍代碼接續進度", z.object({ team: z.string(), code: z.string() }), both(), { readOnlyHint: true }, stateText],
    ["team_status", "查詢隊伍目前進度與商務幣", z.object({ teamId }), both(), { readOnlyHint: true }, stateText],
    ["get_hint", "取得某港口提示（會扣商務幣）", z.object({ teamId, portId }), both(), {}, (d) => `提示：${d.hint}`],
    ["submit_answer", "送出某港口的答案。choice 傳選項索引（0 起算）、number 傳數字、code 傳文字、match 傳說明文字陣列（依 left 順序）、order 傳步驟文字陣列、photo 傳 data URL",
      z.object({ teamId, portId, answer: z.union([z.string(), z.number(), z.array(z.string())]) }), both(), {},
      (d) => d.correct ? `答對！獲得 ${d.coins} 商務幣與字母 ${d.letter}。${stateText(d.state)}` : `答錯了，下次答對可得 ${d.nextReward} 幣。`],
    ["get_letters", "取得已收集的寶箱字母（打亂順序）", z.object({ teamId }), both(), { readOnlyHint: true }, (d) => `字母：${d.join(" ")}`],
    ["open_chest", "用收集的字母拼出密碼，打開終點寶箱", z.object({ teamId, word: z.string() }), both(), {}, (d) => d.correct ? `寶箱打開了！${stateText(d.state)}` : `密碼不對。提示：${d.hint}`],
    ["leaderboard", "查看所有隊伍的即時排行榜", z.object({}), { ui: { visibility: ["model", "app"] } }, { readOnlyHint: true },
      (rows) => rows.length ? rows.map((r) => `${r.rank}. ${r.team}　${r.portsDone} 港${r.final ? "＋寶箱" : ""}　總賺 ${r.earned} 幣　${fmt(r.elapsedMs)}`).join("\n") : "還沒有隊伍出發。"],
    ["redeem_reward", "關主確認兌換獎品（需關主密碼）", z.object({ teamId, itemId: z.string(), pin }), appOnly, {}],
    ["admin_teams", "關主：列出所有隊伍", z.object({ pin }), appOnly, { readOnlyHint: true }],
    ["admin_pass_port", "關主：放行某隊某港口", z.object({ pin, teamId, portId }), appOnly, {}],
    ["admin_delete_team", "關主：刪除隊伍", z.object({ pin, teamId }), appOnly, { destructiveHint: true }],
  ];
  for (const [name, description, inputSchema, meta, annotations, summary] of tools) {
    const desc = meta.description || description;
    const _meta = { ui: meta.ui };
    if (meta.ui.resourceUri) registerAppTool(server, name, { title: description, description: desc, inputSchema, annotations, _meta }, run(name, summary));
    else server.registerTool(name, { title: description, description: desc, inputSchema, annotations, _meta }, run(name, summary));
  }
  return server;
}

const mcpHandler = toNodeHandler(createMcpHandler(() => buildMcpServer()));
const checkHost = hostHeaderValidation(ALLOWED_HOSTS);
const checkOrigin = originValidation(ALLOWED_HOSTS);

// ---------- HTTP ----------
function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new QuestError("上傳內容太大。")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
const send = (res, code, body, type = "application/json; charset=utf-8") => { res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" }); res.end(body); };
const ADMIN_ONLY_VIA_PIN = new Set(["redeem_reward", "admin_teams", "admin_pass_port", "admin_delete_team"]);
const WEB_TOOLS = new Set(["get_config", "register_team", "resume_team", "team_status", "get_hint", "submit_answer", "get_letters", "open_chest", "leaderboard", ...ADMIN_ONLY_VIA_PIN]);

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/mcp") {
      if (!checkHost(req, res) || !checkOrigin(req, res)) return;
      return await mcpHandler(req, res);
    }
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) return send(res, 200, html(), "text/html; charset=utf-8");
    if (req.method === "GET" && url.pathname === "/healthz") return send(res, 200, JSON.stringify({ ok: true, teams: store.list().length }));
    if (req.method === "POST" && url.pathname === "/api/call") {
      const { tool, args } = JSON.parse(await readBody(req) || "{}");
      if (!WEB_TOOLS.has(tool)) return send(res, 404, JSON.stringify({ ok: false, error: "沒有這個工具。" }));
      return send(res, 200, JSON.stringify({ ok: true, data: callTool(engine, tool, args || {}) }));
    }
    send(res, 404, "找不到頁面", "text/plain; charset=utf-8");
  } catch (e) {
    if (e instanceof QuestError) return send(res, 200, JSON.stringify({ ok: false, error: e.message }));
    if (e instanceof SyntaxError) return send(res, 400, JSON.stringify({ ok: false, error: "請求格式不對。" }));
    console.error(e);
    if (!res.headersSent) send(res, 500, JSON.stringify({ ok: false, error: "伺服器發生錯誤。" }));
  }
}).listen(PORT, HOST, () => {
  console.log(`探寶伺服器啟動：${PUBLIC_URL}/`);
  console.log(`MCP 端點：${PUBLIC_URL}/mcp`);
});
