// 遊戲核心：純邏輯，伺服器與離線展示版共用。
// store 介面：get(id) / set(id, team) / list() / savePhoto?(teamId, portId, dataUrl)

export class QuestError extends Error {
  constructor(message, code = "bad_request") { super(message); this.code = code; }
}

const norm = (s) => String(s ?? "").trim().toUpperCase().replace(/\s+/g, "");
const rid = (n) => Array.from({ length: n }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function createEngine(config, store, now = () => Date.now()) {
  const ports = config.ports;
  const portById = (id) => {
    const p = ports.find((x) => x.id === id);
    if (!p) throw new QuestError(`找不到港口「${id}」。`, "not_found");
    return p;
  };

  function getTeam(teamId) {
    const t = teamId && store.get(teamId);
    if (!t) throw new QuestError("找不到這支隊伍，請重新登記或用隊伍代碼接續。", "no_team");
    return t;
  }

  function reward(p, tries) {
    const r = p.coins * (1 - config.wrongPenalty * tries);
    return Math.round(Math.max(r, p.coins * config.minRewardRatio));
  }

  function view(t) {
    const done = {};
    for (const [pid, c] of Object.entries(t.done)) done[pid] = { coins: c, letter: portById(pid).letter };
    const hints = {};
    for (const pid of Object.keys(t.hints)) hints[pid] = portById(pid).hint;
    const spent = config.shop.filter((i) => t.redeemed.includes(i.id)).reduce((a, i) => a + i.cost, 0);
    return {
      teamId: t.id, team: t.team, members: t.members, code: t.code,
      coins: t.coins, earned: t.coins + spent + t.hintSpent,
      done, tries: t.tries, hints, redeemed: t.redeemed, final: t.final,
      photo: !!t.photo, start: t.start, end: t.end,
      elapsedMs: (t.end || now()) - t.start,
      portsDone: Object.keys(t.done).length, portsTotal: ports.length,
    };
  }

  function save(t) { store.set(t.id, t); return view(t); }

  return {
    // 前端看得到的題目（不含答案、提示、字母）
    publicConfig() {
      return {
        title: config.title, org: config.org, hintCost: config.hintCost,
        wrongPenalty: config.wrongPenalty,
        final: { bonus: config.final.bonus, where: config.final.where, length: config.final.word.length },
        shop: config.shop,
        ports: ports.map((p) => {
          const o = { id: p.id, city: p.city, country: p.country, x: p.x, y: p.y, coins: p.coins, type: p.type, title: p.title, where: p.where, story: p.story, q: p.q };
          if (p.type === "choice") o.options = p.options;
          if (p.type === "match") { o.left = p.pairs.map((x) => x[0]); o.right = shuffle(p.pairs.map((x) => x[1])); }
          if (p.type === "order") o.steps = shuffle(p.steps);
          return o;
        }),
      };
    },

    register({ team, members }) {
      team = String(team ?? "").trim().slice(0, 20);
      if (!team) throw new QuestError("請輸入隊伍名稱。");
      if (store.list().some((t) => t.team === team)) throw new QuestError("這個隊名已經有人用了，換一個吧。若是你們自己的隊伍，請用隊伍代碼接續。", "taken");
      const m = Math.min(Math.max(parseInt(members, 10) || 4, 1), 12);
      const t = { id: rid(16), code: rid(4), team, members: m, start: now(), end: 0, coins: 0, hintSpent: 0, done: {}, tries: {}, hints: {}, redeemed: [], final: false, photo: "" };
      return save(t);
    },

    resume({ team, code }) {
      const t = store.list().find((x) => x.team === String(team ?? "").trim() && x.code === norm(code));
      if (!t) throw new QuestError("隊名或隊伍代碼不對。", "no_team");
      return view(t);
    },

    status({ teamId }) { return view(getTeam(teamId)); },

    hint({ teamId, portId }) {
      const t = getTeam(teamId); const p = portById(portId);
      if (!t.hints[p.id] && !(p.id in t.done)) {
        const cost = Math.min(config.hintCost, t.coins);
        t.coins -= cost; t.hintSpent += cost; t.hints[p.id] = 1;
      }
      return { hint: p.hint, state: save(t) };
    },

    submit({ teamId, portId, answer }) {
      const t = getTeam(teamId); const p = portById(portId);
      if (p.id in t.done) return { correct: true, already: true, coins: t.done[p.id], letter: p.letter, state: view(t) };
      let ok = false;
      switch (p.type) {
        case "code": ok = p.answer.map(norm).includes(norm(answer)); break;
        case "choice": ok = Number(answer) === p.answer; break;
        case "number": { const v = parseFloat(answer); ok = Number.isFinite(v) && Math.abs(v - p.answer) <= (p.tolerance ?? 0); break; }
        case "match": ok = Array.isArray(answer) && answer.length === p.pairs.length && answer.every((v, i) => v === p.pairs[i][1]); break;
        case "order": ok = Array.isArray(answer) && answer.length === p.steps.length && answer.every((v, i) => v === p.steps[i]); break;
        case "photo":
          ok = typeof answer === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(answer) && answer.length < 1_500_000;
          if (!ok) throw new QuestError("照片格式不對或太大，請重拍一張。");
          if (store.savePhoto) store.savePhoto(t, p.id, answer); else t.photo = answer;
          break;
      }
      if (ok) {
        const r = reward(p, t.tries[p.id] || 0);
        t.done[p.id] = r; t.coins += r;
        return { correct: true, coins: r, letter: p.letter, state: save(t) };
      }
      t.tries[p.id] = (t.tries[p.id] || 0) + 1;
      return { correct: false, nextReward: reward(p, t.tries[p.id]), state: save(t) };
    },

    openChest({ teamId, word }) {
      const t = getTeam(teamId);
      if (Object.keys(t.done).length < ports.length) throw new QuestError(`還差 ${ports.length - Object.keys(t.done).length} 個港口，寶箱打不開。`, "locked");
      if (t.final) return { correct: true, already: true, state: view(t) };
      if (norm(word) !== norm(config.final.word)) return { correct: false, hint: config.final.hint, state: view(t) };
      t.final = true; t.coins += config.final.bonus; t.end = now();
      return { correct: true, bonus: config.final.bonus, word: config.final.word, state: save(t) };
    },

    letters({ teamId }) {
      const t = getTeam(teamId);
      return shuffle(ports.filter((p) => p.id in t.done).map((p) => p.letter));
    },

    redeem({ teamId, itemId, pin }) {
      const t = getTeam(teamId);
      if (String(pin) !== String(config.adminPin)) throw new QuestError("關主密碼不正確。", "forbidden");
      const it = config.shop.find((i) => i.id === itemId);
      if (!it) throw new QuestError("沒有這個獎品。", "not_found");
      if (t.redeemed.includes(it.id)) throw new QuestError("這個獎品已經兌換過了。");
      if (it.needFinal && !t.final) throw new QuestError("要先打開寶箱才能兌換。");
      if (t.coins < it.cost) throw new QuestError("商務幣不夠。");
      t.coins -= it.cost; t.redeemed.push(it.id);
      return save(t);
    },

    leaderboard() {
      return store.list().map(view)
        .sort((a, b) => (b.final - a.final) || (b.portsDone - a.portsDone) || (b.earned - a.earned) || (a.elapsedMs - b.elapsedMs))
        .map((v, i) => ({ rank: i + 1, team: v.team, members: v.members, portsDone: v.portsDone, final: v.final, earned: v.earned, coins: v.coins, elapsedMs: v.elapsedMs, finished: !!v.end }));
    },

    // ---- 關主 ----
    adminCheck(pin) { if (String(pin) !== String(config.adminPin)) throw new QuestError("關主密碼不正確。", "forbidden"); return true; },
    adminTeams({ pin }) { this.adminCheck(pin); return store.list().map((t) => ({ ...view(t), code: t.code })); },
    adminPass({ pin, teamId, portId }) {
      this.adminCheck(pin); const t = getTeam(teamId); const p = portById(portId);
      if (!(p.id in t.done)) t.done[p.id] = 0;
      return save(t);
    },
    adminDelete({ pin, teamId }) {
      this.adminCheck(pin); getTeam(teamId);
      store.remove(teamId); return { removed: teamId };
    },
  };
}
