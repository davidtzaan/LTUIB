import { createTransport } from "./transport.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const TYPE_LABEL = { code: "找密碼", choice: "選擇題", number: "計算題", match: "配對", order: "排序", photo: "拍照打卡" };
const TEAM_KEY = "ltu-quest-team";

let T;            // transport
let C;            // public config
let S = null;     // team state from server
let syncedAt = 0; // local clock when S arrived (for timer)
let busy = false;

const memStore = {};
const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch (e) { return memStore[k] ?? null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { memStore[k] = v; } },
  del: (k) => { try { localStorage.removeItem(k); } catch (e) { delete memStore[k]; } },
};

function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 1800); }
function fmt(ms) { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" : "") + String(m).padStart(2, "0") + ":" + String(x).padStart(2, "0"); }
function elapsed() { if (!S) return 0; return S.end ? S.end - S.start : S.elapsedMs + (Date.now() - syncedAt); }
function setState(s) { S = s; syncedAt = Date.now(); ls.set(TEAM_KEY, s.teamId); renderAll(); }
const isDone = (id) => S && S.done[id] != null;
const allDone = () => S && S.portsDone === S.portsTotal;

async function call(name, args) {
  return T.call(name, args);
}

/* ---------------- render ---------------- */
function renderAll() {
  if (!S) return;
  $("#coins").textContent = S.coins;
  $("#teamTitle").textContent = S.team;
  $("#progTxt").textContent = `${S.portsDone} / ${S.portsTotal} 港口`;
  $("#progBar").style.width = (S.portsDone / S.portsTotal) * 100 + "%";
  $("#letters").innerHTML = C.ports.map((p) => `<span class="${isDone(p.id) ? "got" : ""}">${isDone(p.id) ? esc(S.done[p.id].letter) : "?"}</span>`).join("");
  $("#aboutTeam").textContent = S.team;
  $("#aboutCode").textContent = S.code;
  renderChart(); renderList(); renderShop(); renderLog();
}

function renderChart() {
  const g = [];
  for (let x = 0; x <= 1000; x += 100) g.push(`<line x1="${x}" y1="0" x2="${x}" y2="480" stroke="#1e4152"/>`);
  for (let y = 40; y <= 480; y += 80) g.push(`<line x1="0" y1="${y}" x2="1000" y2="${y}" stroke="#1e4152"/>`);
  const land = `<g fill="#17394a" stroke="#24526a" stroke-width="1.5">
    <path d="M60 120 Q140 70 260 100 L300 170 Q250 260 200 300 L150 280 Q90 230 60 120Z"/>
    <path d="M410 90 Q480 60 560 90 L600 150 Q560 190 500 180 L440 170 Q400 130 410 90Z"/>
    <path d="M470 200 Q540 190 580 240 L560 360 Q520 400 490 350 L460 260Z"/>
    <path d="M600 80 Q720 50 840 110 L820 170 Q760 200 720 240 L690 280 Q640 250 620 200 Q590 140 600 80Z"/>
    <path d="M790 160 Q815 150 820 175 L805 200 Z"/><path d="M836 170 Q860 180 855 215 L838 220 Z"/>
    <path d="M776 222 Q790 222 788 248 L774 246 Z"/>
    <path d="M700 352 Q740 340 790 360 L770 372 Q730 370 700 352Z"/>
    <path d="M820 370 Q880 360 920 400 L890 440 Q840 430 820 370Z"/></g>`;
  const pts = [...C.ports, C.ports[0]].map((p) => `${p.x},${p.y}`).join(" ");
  const route = `<polyline points="${pts}" fill="none" stroke="#e2b65a" stroke-opacity=".45" stroke-width="2" stroke-dasharray="6 7"/>`;
  const pins = C.ports.map((p, i) => {
    const c = i === 0 && allDone() ? "var(--cargo)" : isDone(p.id) ? "var(--ok)" : "var(--brass)";
    const left = p.x > 600 && p.x < 760;
    return `<g class="pin" data-id="${esc(p.id)}" style="cursor:pointer" tabindex="0" role="button" aria-label="${esc(p.city)}">
      <circle cx="${p.x}" cy="${p.y}" r="16" fill="${c}" fill-opacity=".18"/>
      <circle cx="${p.x}" cy="${p.y}" r="8" fill="${c}" stroke="#0c1f2c" stroke-width="2"/>
      <text x="${p.x + (left ? -16 : 16)}" y="${p.y + 9}" text-anchor="${left ? "end" : "start"}" fill="#e8f0ee" stroke="#0c1f2c" stroke-width="5" paint-order="stroke" font-size="27" font-family="Noto Sans TC, sans-serif" font-weight="700">${i + 1} ${esc(p.city)}</text></g>`;
  }).join("");
  const svg = $("#chart");
  svg.innerHTML = g.join("") + land + route + pins;
  svg.querySelectorAll(".pin").forEach((el) => {
    el.onclick = () => openPort(el.dataset.id);
    el.onkeydown = (e) => { if (e.key === "Enter") openPort(el.dataset.id); };
  });
}

function renderList() {
  const rows = C.ports.map((p, i) => {
    const d = isDone(p.id);
    return `<button class="port ${d ? "done" : ""}" data-id="${esc(p.id)}"><span class="no">${d ? "✓" : i + 1}</span>
      <span><h3>${esc(p.city)}・${esc(p.title)}</h3><p>${esc(p.where)}</p></span>
      <span class="chip ${d ? "ok" : ""}">${d ? "+" + S.done[p.id].coins : TYPE_LABEL[p.type] + " " + p.coins}</span></button>`;
  });
  rows.push(`<button class="port final ${allDone() ? "" : "locked"}" data-id="final"><span class="no">★</span>
    <span><h3>返航台中・開啟寶箱</h3><p>${S.final ? "寶箱已開啟" : allDone() ? "字母到齊，可以解鎖了" : "集滿全部字母後解鎖"}</p></span>
    <span class="chip ${S.final ? "ok" : ""}">+${C.final.bonus}</span></button>`);
  $("#portList").innerHTML = rows.join("");
  $("#portList").querySelectorAll(".port").forEach((b) => (b.onclick = () => (b.dataset.id === "final" ? openFinal() : openPort(b.dataset.id))));
}

function renderShop() {
  $("#shop").innerHTML = C.shop.map((it) => {
    const got = S.redeemed.includes(it.id); const lock = it.needFinal && !S.final;
    return `<div class="card item"><div><h3>${esc(it.name)}</h3><p>${esc(it.note)}</p></div>
      <button class="btn ${got ? "ghost" : ""}" data-id="${esc(it.id)}" ${got || lock || S.coins < it.cost ? "disabled" : ""}>${got ? "已兌換" : lock ? "需開寶箱" : it.cost + " 幣"}</button></div>`;
  }).join("");
  $("#shop").querySelectorAll("button[data-id]").forEach((b) => (b.onclick = () => redeem(b.dataset.id)));
}

function renderLog() {
  $("#logBody").innerHTML = C.ports.map((p) => `<tr><td>${esc(p.city)}</td><td class="n">${S.tries[p.id] || 0}</td><td class="n">${isDone(p.id) ? S.done[p.id].coins : "—"}</td></tr>`).join("")
    + `<tr><td>寶箱</td><td class="n">—</td><td class="n">${S.final ? C.final.bonus : "—"}</td></tr>`;
  $("#rep").textContent = `【${C.title}】\n隊伍：${S.team}（${S.members} 人）\n通關：${S.portsDone}/${S.portsTotal}${S.final ? "＋寶箱" : ""}\n總賺商務幣：${S.earned}\n用時：${fmt(elapsed())}${S.end ? "（已完成）" : "（進行中）"}\n使用提示：${Object.keys(S.hints).length} 次`;
}

async function renderRank() {
  try {
    const rows = await call("leaderboard");
    $("#rankBody").innerHTML = rows.length ? rows.map((r) => `<tr class="${S && r.team === S.team ? "me" : ""}"><td>${r.rank}</td><td>${esc(r.team)}${r.final ? " ★" : ""}</td><td class="n">${r.portsDone}</td><td class="n">${r.earned}</td><td class="n">${fmt(r.elapsedMs)}${r.finished ? "" : "…"}</td></tr>`).join("")
      : `<tr><td colspan="5" class="muted">還沒有隊伍出發。</td></tr>`;
    $("#rankNote").textContent = (T.mode === "demo" ? "展示版只列出這台裝置上的隊伍。" : "所有隊伍即時排名。") + "排序：先開寶箱 → 通關港數 → 總賺商務幣 → 用時短。";
  } catch (e) { $("#rankBody").innerHTML = `<tr><td colspan="5" class="muted">${esc(e.message)}</td></tr>`; }
}

/* ---------------- sheets ---------------- */
function openSheet(html) { $("#panel").innerHTML = html; $("#sheet").classList.add("on"); const x = $("#panel .x"); if (x) x.onclick = closeSheet; }
function closeSheet() { $("#sheet").classList.remove("on"); }
$("#sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeSheet(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });
function msg(t, ok) { const m = $("#msg"); if (!m) return; m.textContent = t; m.className = "msg " + (ok ? "ok" : "bad"); }
const X = `<button class="x" aria-label="關閉">×</button>`;

function head(p) {
  return `<div class="head"><div style="flex:1"><div class="small muted">${esc(p.country)}・${TYPE_LABEL[p.type]}・${p.coins} 幣</div><h2>${esc(p.city)}：${esc(p.title)}</h2></div>${X}</div>
  <div class="where"><strong>前往地點：</strong>${esc(p.where)}</div><p>${esc(p.story)}</p>`;
}

function openPort(id) {
  const p = C.ports.find((x) => x.id === id);
  if (isDone(id)) {
    openSheet(head(p) + `<div class="msg ok">已通關，獲得 ${S.done[id].coins} 商務幣與字母「${esc(S.done[id].letter)}」。</div><button class="btn ghost" id="closeB">回航線</button>`);
    $("#closeB").onclick = closeSheet; return;
  }
  let body = "";
  if (p.type === "code") body = `<div class="field"><label for="ans">${esc(p.q)}</label><input type="text" id="ans" autocomplete="off" autocapitalize="characters"></div>`;
  if (p.type === "number") body = `<div class="field"><label for="ans">${esc(p.q)}</label><input type="number" id="ans" inputmode="decimal" step="any"></div>`;
  if (p.type === "choice") body = `<div class="q">${esc(p.q)}</div><div class="opts">${p.options.map((o, i) => `<button class="opt" data-i="${i}">${String.fromCharCode(65 + i)}. ${esc(o)}</button>`).join("")}</div>`;
  if (p.type === "match") body = `<div class="match">${p.left.map((l, i) => `<b>${esc(l)}</b><select id="m${i}" aria-label="${esc(l)}"><option value="">請選擇</option>${p.right.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`).join("")}</div>`;
  if (p.type === "order") body = `<div class="small muted">依序點選步驟，點錯可再點一次取消。</div><div class="order" id="ord">${p.steps.map((s, i) => `<button data-i="${i}"><em></em>${esc(s)}</button>`).join("")}</div>`;
  if (p.type === "photo") body = `<div class="field"><label for="ans">${esc(p.q)}</label><input type="file" id="ans" accept="image/*" capture="environment"></div><img class="photo" id="prev" alt="照片預覽" hidden>`;
  const hint = S.hints[p.id] ? `<div class="hint">提示：${esc(S.hints[p.id])}</div>` : `<button class="btn ghost" id="hintBtn">看提示（-${C.hintCost} 幣）</button>`;
  openSheet(head(p) + body + `<div class="msg" id="msg"></div><div class="row"><button class="btn" id="submit">${p.type === "photo" ? "上傳打卡" : "送出答案"}</button></div>` + hint);
  wireTask(p);
}

function wireTask(p) {
  let sel = null; const picked = []; let photo = "";
  if (p.type === "choice") $("#panel").querySelectorAll(".opt").forEach((b) => (b.onclick = () => { $("#panel").querySelectorAll(".opt").forEach((x) => x.classList.remove("sel")); b.classList.add("sel"); sel = +b.dataset.i; }));
  if (p.type === "order") $("#ord").querySelectorAll("button").forEach((b) => (b.onclick = () => {
    const i = +b.dataset.i; const k = picked.indexOf(i);
    if (k > -1) picked.splice(k, 1); else picked.push(i);
    $("#ord").querySelectorAll("button").forEach((x) => { const j = picked.indexOf(+x.dataset.i); x.classList.toggle("picked", j > -1); x.querySelector("em").textContent = j > -1 ? j + 1 : ""; });
  }));
  if (p.type === "photo") $("#ans").onchange = (e) => {
    const f = e.target.files[0]; if (!f) return;
    shrink(f, 640).then((d) => { photo = d; const im = $("#prev"); im.src = d; im.hidden = false; }).catch(() => msg("這張照片讀不出來，請換一張再試。", false));
  };
  const hb = $("#hintBtn");
  if (hb) hb.onclick = async () => {
    hb.disabled = true;
    try { const r = await call("get_hint", { teamId: S.teamId, portId: p.id }); setState(r.state); hb.outerHTML = `<div class="hint">提示：${esc(r.hint)}</div>`; }
    catch (e) { hb.disabled = false; msg(e.message, false); }
  };
  $("#submit").onclick = async () => {
    if (busy) return;
    let answer;
    if (p.type === "code" || p.type === "number") { answer = $("#ans").value.trim(); if (!answer) return msg(p.type === "code" ? "請先輸入代碼。" : "請輸入數字。", false); }
    if (p.type === "choice") { if (sel == null) return msg("請先選一個答案。", false); answer = sel; }
    if (p.type === "match") { answer = p.left.map((_, i) => $("#m" + i).value); if (answer.some((x) => !x)) return msg("每一列都要選。", false); }
    if (p.type === "order") { if (picked.length < p.steps.length) return msg(`還有 ${p.steps.length - picked.length} 個步驟沒排。`, false); answer = picked.map((i) => p.steps[i]); }
    if (p.type === "photo") { if (!photo) return msg("請先選一張照片。", false); answer = photo; }
    busy = true; $("#submit").disabled = true; msg("送出中…", true);
    try {
      const r = await call("submit_answer", { teamId: S.teamId, portId: p.id, answer });
      setState(r.state);
      if (r.correct) { msg(`通關！獲得 ${r.coins} 商務幣，以及字母「${r.letter}」。`, true); toast(`+${r.coins} 商務幣`); setTimeout(closeSheet, 1600); }
      else { $("#submit").disabled = false; msg(`答案不對，再試一次。這港現在可得 ${r.nextReward} 幣。`, false); }
    } catch (e) { $("#submit").disabled = false; msg(e.message, false); }
    busy = false;
  };
}

function shrink(file, max) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL("image/jpeg", 0.72)); }; im.onerror = rej; im.src = r.result; };
    r.onerror = rej; r.readAsDataURL(file);
  });
}

async function openFinal() {
  if (!allDone()) { openSheet(`<div class="head"><h2>寶箱還鎖著</h2>${X}</div><p>還差 ${S.portsTotal - S.portsDone} 個港口。集滿全部字母再回來。</p>`); return; }
  if (S.final) { openSheet(`<div class="head"><h2>寶箱已開啟</h2>${X}</div><div class="ticket"><div class="small muted">隊伍 ${esc(S.team)}</div><div class="code">★ ★ ★</div><div>完成時間 ${fmt(elapsed())}</div></div><p class="muted small">可以到寶庫兌換「探寶徽章」了。</p>`); return; }
  let letters = [];
  try { letters = await call("get_letters", { teamId: S.teamId }); } catch (e) { toast(e.message); return; }
  openSheet(`<div class="head"><div style="flex:1"><div class="small muted">台中・終點</div><h2>開啟寶箱</h2></div>${X}</div>
    <div class="where"><strong>前往地點：</strong>${esc(C.final.where)}</div>
    <p>你們手上的 ${letters.length} 個字母是 <strong style="font-family:var(--mono);color:var(--brass);letter-spacing:.15em">${esc(letters.join(" "))}</strong>。把它們排成一個和本系名稱有關的英文單字。</p>
    <div class="field"><label for="fin">寶箱密碼</label><input type="text" id="fin" autocomplete="off" autocapitalize="characters"></div>
    <div class="msg" id="msg"></div><button class="btn" id="finB">開啟寶箱</button>`);
  $("#finB").onclick = async () => {
    try {
      const r = await call("open_chest", { teamId: S.teamId, word: $("#fin").value });
      setState(r.state);
      if (r.correct) { toast(`寶箱開啟 +${C.final.bonus}`); openFinal(); } else msg("密碼不對。提示：" + r.hint, false);
    } catch (e) { msg(e.message, false); }
  };
}

function redeem(id) {
  const it = C.shop.find((x) => x.id === id);
  openSheet(`<div class="head"><h2>兌換：${esc(it.name)}</h2>${X}</div>
    <div class="ticket"><div class="small muted">${esc(S.team)}・${S.members} 人</div><div class="code">${esc(S.code)}</div><div>${it.cost} 商務幣</div></div>
    <p class="small muted">把這個畫面拿給關主，由關主輸入密碼確認。</p>
    <div class="field"><label for="pin">關主密碼</label><input type="password" id="pin" inputmode="numeric"></div>
    <div class="msg" id="msg"></div><button class="btn" id="okB">確認兌換</button>`);
  $("#okB").onclick = async () => {
    $("#okB").disabled = true;
    try { setState(await call("redeem_reward", { teamId: S.teamId, itemId: id, pin: $("#pin").value })); msg("兌換完成。", true); }
    catch (e) { $("#okB").disabled = false; msg(e.message, false); }
  };
}

/* ---------------- admin ---------------- */
function openAdmin() {
  openSheet(`<div class="head"><h2>關主後台</h2>${X}</div>
    <div class="field"><label for="apin">關主密碼</label><input type="password" id="apin" inputmode="numeric"></div>
    <button class="btn" id="aLoad">載入隊伍</button><div class="msg" id="msg"></div><div id="aBody" class="stack"></div>`);
  const load = async () => {
    const pin = $("#apin").value;
    try {
      const teams = await call("admin_teams", { pin });
      msg(`共 ${teams.length} 隊。`, true);
      $("#aBody").innerHTML = teams.length ? teams.map((t) => `<div class="card stack" style="padding:12px">
        <div class="row" style="align-items:baseline"><strong style="flex:1">${esc(t.team)}</strong><span class="teamcode">${esc(t.code)}</span></div>
        <p class="small muted">${t.portsDone}/${t.portsTotal} 港・剩 ${t.coins} 幣・總賺 ${t.earned}・${fmt(t.elapsedMs)}${t.final ? "・已開寶箱" : ""}${t.photo ? "・已上傳合照" : ""}</p>
        <div class="row"><select data-t="${esc(t.teamId)}" aria-label="選擇要放行的港口" style="flex:2">${C.ports.filter((p) => t.done[p.id] == null).map((p) => `<option value="${esc(p.id)}">${esc(p.city)}・${esc(p.title)}</option>`).join("") || "<option value=''>全部已通關</option>"}</select>
        <button class="btn ghost sm" data-pass="${esc(t.teamId)}">放行</button><button class="btn ghost sm" data-del="${esc(t.teamId)}">刪除</button></div></div>`).join("") : `<p class="muted small">還沒有隊伍。</p>`;
      $("#aBody").querySelectorAll("[data-pass]").forEach((b) => (b.onclick = async () => {
        const portId = $(`select[data-t="${b.dataset.pass}"]`).value; if (!portId) return;
        try { const s = await call("admin_pass_port", { pin, teamId: b.dataset.pass, portId }); if (S && s.teamId === S.teamId) setState(s); toast("已放行（不給幣、給字母）"); load(); } catch (e) { msg(e.message, false); }
      }));
      $("#aBody").querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
        if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "再按一次刪除"; return; }
        try { await call("admin_delete_team", { pin, teamId: b.dataset.del }); toast("已刪除隊伍"); if (S && S.teamId === b.dataset.del) { logout(); closeSheet(); return; } load(); } catch (e) { msg(e.message, false); }
      }));
    } catch (e) { msg(e.message, false); }
  };
  $("#aLoad").onclick = load;
}

/* ---------------- intro / session ---------------- */
function showIntro() { $("#intro").classList.add("on"); }
function logout() { S = null; ls.del(TEAM_KEY); showIntro(); }

document.querySelectorAll(".seg button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll(".seg button").forEach((x) => x.classList.toggle("on", x === b));
  $("#segNew").hidden = b.dataset.seg !== "new"; $("#segResume").hidden = b.dataset.seg !== "resume";
}));
$("#startBtn").onclick = async () => {
  const team = $("#teamIn").value.trim();
  if (!team) { $("#startMsg").textContent = "請先輸入隊伍名稱。"; return; }
  $("#startBtn").disabled = true;
  try {
    setState(await call("register_team", { team, members: +$("#memIn").value }));
    $("#intro").classList.remove("on");
    openSheet(`<div class="head"><h2>登記完成</h2>${X}</div><div class="ticket"><div class="small muted">${esc(S.team)} 的隊伍代碼</div><div class="code">${esc(S.code)}</div></div><p>請記下這 4 碼。換手機或關掉頁面後，用隊名加代碼就能接續進度。</p><button class="btn" id="goB">起錨！先到系辦登記</button>`);
    $("#goB").onclick = closeSheet;
  } catch (e) { $("#startMsg").textContent = e.message; }
  $("#startBtn").disabled = false;
};
$("#resumeBtn").onclick = async () => {
  try { setState(await call("resume_team", { team: $("#rTeam").value, code: $("#rCode").value })); $("#intro").classList.remove("on"); toast("歡迎回來"); }
  catch (e) { $("#resumeMsg").textContent = e.message; }
};
$("#logoutBtn").onclick = logout;
$("#adminBtn").onclick = openAdmin;
$("#adminBtn2").onclick = openAdmin;
$("#rankRefresh").onclick = renderRank;
$("#copyRep").onclick = () => {
  const done = (ok) => { $("#copyMsg").textContent = ok ? "已複製，貼到活動群組即可。" : "這個環境不讓複製，請長按上方文字手動複製。"; $("#copyMsg").className = "msg " + (ok ? "ok" : "bad"); };
  try { navigator.clipboard.writeText($("#rep").textContent).then(() => done(true), () => done(false)); } catch (e) { done(false); }
};
document.querySelectorAll("nav.tabs button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("nav.tabs button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === "v-" + b.dataset.v));
  if (b.dataset.v === "rank") renderRank();
  window.scrollTo(0, 0);
}));
setInterval(() => { $("#timer").textContent = fmt(elapsed()); }, 1000);

/* ---------------- boot ---------------- */
(async function boot() {
  try {
    T = await createTransport();
    C = await call("get_config");
  } catch (e) {
    $("#loading").textContent = "連不上遊戲伺服器：" + e.message; return;
  }
  document.title = C.title;
  $("#orgName").textContent = C.org;
  $("#modeTag").textContent = { demo: "展示版", web: "連線版", mcp: "MCP App" }[T.mode];
  $("#ruleCoins").textContent = `第一次答對拿全額商務幣，之後每錯一次少 ${Math.round(C.wrongPenalty * 100)}%。看提示要花 ${C.hintCost} 幣。`;
  $("#ruleFinal").textContent = `${C.ports.length} 港全破後，用 ${C.final.length} 個字母解開台中終點的寶箱，拿額外 ${C.final.bonus} 幣。`;
  $("#progTxt").textContent = `0 / ${C.ports.length} 港口`;
  const saved = ls.get(TEAM_KEY);
  if (saved) { try { setState(await call("team_status", { teamId: saved })); } catch (e) { ls.del(TEAM_KEY); } }
  if (!S) { S = null; showIntro(); }
  $("#loading").remove();
  if (T.mode !== "demo") setInterval(() => { if (S && document.visibilityState === "visible" && !$("#sheet").classList.contains("on")) call("team_status", { teamId: S.teamId }).then(setState).catch(() => {}); }, 30000);
})();
