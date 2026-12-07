// 三種連線模式，介面都是 call(toolName, args) → data
//  demo   ：離線展示版，引擎和題目打包在網頁裡，進度存在瀏覽器
//  mcp    ：在 Claude 等 MCP 主機裡以 MCP App 開啟，經由主機呼叫伺服器工具
//  web    ：一般瀏覽器開啟伺服器網址，呼叫同網域的 /api/call

/* global __MODE__ */
import { createEngine } from "../src/engine.js";
import { callTool } from "../src/tools.js";
import demoConfig from "../quest.config.json";

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));

function demoTransport() {
  const KEY = "ltu-quest-demo-teams";
  let mem = {};
  try { mem = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { mem = {}; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* 存不了就只留在記憶體 */ } };
  const store = {
    get: (id) => mem[id], set: (id, t) => { mem[id] = t; persist(); },
    list: () => Object.values(mem), remove: (id) => { delete mem[id]; persist(); },
  };
  const engine = createEngine(demoConfig, store);
  return { mode: "demo", call: async (name, args) => JSON.parse(JSON.stringify(callTool(engine, name, args))) };
}

async function mcpTransport() {
  const { App } = await import("@modelcontextprotocol/ext-apps");
  const app = new App({ name: "ltu-quest", version: "1.0.0" }, {}, { autoResize: true });
  app.ontoolresult = () => {};
  await Promise.race([app.connect(), timeout(2500)]);
  return {
    mode: "mcp",
    app,
    call: async (name, args = {}) => {
      const r = await app.callServerTool({ name, arguments: args });
      if (r.isError) throw new Error((r.content || []).map((c) => c.text).join(" ") || "伺服器回報錯誤。");
      return r.structuredContent?.data;
    },
  };
}

function webTransport() {
  return {
    mode: "web",
    call: async (name, args = {}) => {
      let res;
      try {
        res = await fetch("api/call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tool: name, args }) });
      } catch (e) { throw new Error("連不上伺服器，請檢查網路後再試。"); }
      const j = await res.json().catch(() => ({ ok: false, error: "伺服器回應看不懂。" }));
      if (!j.ok) throw new Error(j.error);
      return j.data;
    },
  };
}

export async function createTransport() {
  if (__MODE__ === "demo") {
    return demoTransport();
  } else {
    if (window.parent !== window) {
      try { return await mcpTransport(); } catch (e) { /* 不在 MCP 主機裡，改用網頁模式 */ }
    }
    return webTransport();
  }
}
