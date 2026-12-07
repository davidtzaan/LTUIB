// 工具名稱 → 引擎呼叫。網頁 API、MCP、離線展示版都透過這張表，行為一致。
export const TOOL_CALLS = {
  get_config: (e) => e.publicConfig(),
  register_team: (e, a) => e.register(a),
  resume_team: (e, a) => e.resume(a),
  team_status: (e, a) => e.status(a),
  get_hint: (e, a) => e.hint(a),
  submit_answer: (e, a) => e.submit(a),
  get_letters: (e, a) => e.letters(a),
  open_chest: (e, a) => e.openChest(a),
  redeem_reward: (e, a) => e.redeem(a),
  leaderboard: (e) => e.leaderboard(),
  admin_teams: (e, a) => e.adminTeams(a),
  admin_pass_port: (e, a) => e.adminPass(a),
  admin_delete_team: (e, a) => e.adminDelete(a),
};

export function callTool(engine, name, args = {}) {
  const fn = Object.hasOwn(TOOL_CALLS, name) ? TOOL_CALLS[name] : null;
  if (!fn) throw Object.assign(new Error(`沒有這個工具：${name}`), { code: "not_found" });
  return fn(engine, args);
}
