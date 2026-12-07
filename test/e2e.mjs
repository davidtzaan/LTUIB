// 端對端測試：啟動伺服器，用網頁 API 走完整局，再用 MCP 用戶端檢查工具與介面資源。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const PORT = 3999, BASE = `http://localhost:${PORT}`;
const DATA = mkdtempSync(join(tmpdir(), "quest-"));
const cfg = JSON.parse(readFileSync("quest.config.json", "utf8"));
const srv = spawn("node", ["server.js"], { env: { ...process.env, PORT, HOST: "127.0.0.1", DATA_DIR: DATA, PUBLIC_URL: BASE, ADMIN_PIN: "9999" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => srv.stdout.on("data", (d) => String(d).includes("MCP") && r()));

const api = async (tool, args) => { const r = await fetch(`${BASE}/api/call`, { method: "POST", body: JSON.stringify({ tool, args }) }); return r.json(); };
const okData = async (tool, args) => { const j = await api(tool, args); assert.ok(j.ok, `${tool}: ${j.error}`); return j.data; };
let pass = 0; const t = async (name, fn) => { await fn(); pass++; console.log("✓", name); };

try {
  await t("首頁回傳遊戲網頁", async () => { const h = await (await fetch(BASE + "/")).text(); assert.match(h, /探寶/); assert.ok(!h.includes(cfg.final.word)); });
  const pub = await okData("get_config");
  await t("公開設定不含答案", async () => { const s = JSON.stringify(pub); assert.ok(!s.includes("LTU-ISC") && !s.includes(cfg.final.word) && !s.includes('"answer"') && !s.includes('"hint"')); });

  const s0 = await okData("register_team", { team: "測試快船", members: 4 });
  const id = s0.teamId;
  await t("重複隊名被擋下", async () => { const j = await api("register_team", { team: "測試快船" }); assert.equal(j.ok, false); });
  await t("隊名＋代碼可接續", async () => { const s = await okData("resume_team", { team: "測試快船", code: s0.code.toLowerCase() }); assert.equal(s.teamId, id); });

  await t("答錯扣獎勵", async () => { const r = await okData("submit_answer", { teamId: id, portId: "sg", answer: 0 }); assert.equal(r.correct, false); assert.equal(r.nextReward, 80); });
  await t("提示扣 10 幣但不會變負", async () => { const r = await okData("get_hint", { teamId: id, portId: "sg" }); assert.ok(r.hint.length > 0); assert.equal(r.state.coins, 0); });

  const answers = { tc: "ltu-isc", sg: 1, se: 2, hcm: "731", tk: cfg.ports[4].pairs.map((p) => p[1]), la: cfg.ports[5].steps, rt: 2, jk: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" };
  let last;
  for (const [portId, answer] of Object.entries(answers)) last = await okData("submit_answer", { teamId: id, portId, answer });
  await t("8 港全部通關、合照存檔", async () => { assert.equal(last.state.portsDone, 8); assert.equal(last.state.done.sg.coins, 80); assert.ok(readdirSync(join(DATA, "photos")).length === 1); });
  await t("寶箱字母正確", async () => { const L = await okData("get_letters", { teamId: id }); assert.equal(L.slice().sort().join(""), cfg.final.word.split("").sort().join("")); });
  await t("寶箱：錯密碼／對密碼", async () => {
    assert.equal((await okData("open_chest", { teamId: id, word: "WRONG" })).correct, false);
    const r = await okData("open_chest", { teamId: id, word: "commerce" }); assert.ok(r.correct); assert.ok(r.state.end > 0);
  });
  await t("兌換需要正確關主密碼", async () => {
    assert.equal((await api("redeem_reward", { teamId: id, itemId: "sticker", pin: "2026" })).ok, false);
    const s = await okData("redeem_reward", { teamId: id, itemId: "sticker", pin: "9999" }); assert.ok(s.redeemed.includes("sticker"));
  });
  const s2 = await okData("register_team", { team: "第二隊" });
  await t("關主放行與排行榜排序", async () => {
    await okData("admin_pass_port", { pin: "9999", teamId: s2.teamId, portId: "tc" });
    const lb = await okData("leaderboard"); assert.equal(lb[0].team, "測試快船"); assert.equal(lb[1].portsDone, 1);
  });
  await t("未知工具被拒", async () => { const r = await fetch(`${BASE}/api/call`, { method: "POST", body: JSON.stringify({ tool: "constructor" }) }); assert.equal(r.status, 404); });

  // ---- MCP ----
  const client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(BASE + "/mcp")));
  await t("MCP：工具清單與可見性", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((x) => x.name);
    for (const n of ["open_quest", "submit_answer", "leaderboard", "admin_teams"]) assert.ok(names.includes(n), n);
    const open = tools.find((x) => x.name === "open_quest");
    assert.equal(open._meta.ui.resourceUri, "ui://ltu-quest/quest.html");
    assert.deepEqual(tools.find((x) => x.name === "admin_teams")._meta.ui.visibility, ["app"]);
  });
  await t("MCP：介面資源是 MCP App HTML", async () => {
    const r = await client.readResource({ uri: "ui://ltu-quest/quest.html" });
    assert.equal(r.contents[0].mimeType, "text/html;profile=mcp-app");
    assert.match(r.contents[0].text, /<!DOCTYPE html>/);
  });
  await t("MCP：排行榜與狀態", async () => {
    const r = await client.callTool({ name: "leaderboard", arguments: {} });
    assert.match(r.content[0].text, /測試快船/);
    assert.equal(r.structuredContent.data.length, 2);
    const bad = await client.callTool({ name: "team_status", arguments: { teamId: "nope" } });
    assert.equal(bad.isError, true);
  });
  await t("MCP：可從對話直接答題", async () => {
    const r = await client.callTool({ name: "submit_answer", arguments: { teamId: s2.teamId, portId: "rt", answer: 2 } });
    assert.match(r.content[0].text, /答對/);
  });
  await client.close();
  console.log(`\n全部 ${pass} 項通過`);
} catch (e) {
  console.error("✗", e.message); process.exitCode = 1;
} finally { srv.kill(); }
