import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const tick = () => new Promise(r => setTimeout(r, 20));

function background(stored = {}) {
  let handler, socket;
  const noop = { addListener() {} };
  const chrome = {
    sidePanel: { setPanelBehavior: async () => {} },
    tabs: { onRemoved: noop, onUpdated: noop, sendMessage: (_id, m) =>
      m.type === "WAIT_DONE" ? new Promise(() => {}) : Promise.resolve({ ok: true, baselineHash: "" }) },
    runtime: { onMessage: { addListener: f => { handler = f; } }, sendMessage: async () => {} },
    storage: { session: { get: async () => stored, set: async v => Object.assign(stored, v) } }
  };
  class WebSocket {
    static OPEN = 1;
    constructor() { this.readyState = 1; socket = this; }
    send() {} close() {}
  }
  vm.runInNewContext(read("background.js"), { chrome, WebSocket, crypto: globalThis.crypto,
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {} });
  const send = (msg, sender = {}) => new Promise(res => handler(msg, sender, res));
  const state = async () => (await send({ type: "GET_STATE" })).state;
  return { send, state, socket: () => socket };
}

test("Dừng có tác dụng ngay khi đang chờ AI", async () => {
  const bg = background();
  await bg.send({ type: "START_DEBATE", tabIds: [1, 2], roles: [], topic: "x", totalRounds: 2 });
  await tick();
  assert.equal((await bg.state()).debate.running, true);
  await bg.send({ type: "STOP_DEBATE" });
  await tick();
  assert.equal((await bg.state()).debate.running, false);
});

test("Khôi phục nhật ký của phiên bị gián đoạn", async () => {
  const bg = background({ debate: { running: true, round: 1, totalRounds: 2, log: [] } });
  const { debate } = await bg.state();
  assert.equal(debate.running, false);
  assert.match(debate.log[0].line, /gián đoạn/);
});

test("Bỏ qua dữ liệu tab từ xa không hợp lệ", async () => {
  const bg = background();
  await bg.send({ type: "CONNECT", code: "c", ids: [] });
  await bg.socket().onmessage({ data: "không phải JSON" });
  await bg.socket().onmessage({ data: JSON.stringify({ me: "a", peers: {
    b: [{ id: '"><img src=x>' }, { id: 5, site: "Claude" }], c: "sai kiểu" } }) });
  const ids = [...(await bg.state()).participants].map(p => p.tabId);
  assert.deepEqual(ids, ["b:5"]);
});

test("Side panel escape tabId", async () => {
  const els = {};
  const el = () => ({ innerHTML: "", value: "", addEventListener() {}, querySelectorAll: () => [] });
  const participant = { tabId: 'peer:"><img src=x>', site: "X", title: "t" };
  vm.runInNewContext(read("sidepanel.js"), {
    document: { getElementById: id => (els[id] ??= el()), querySelectorAll: () => [] },
    chrome: { runtime: { onMessage: { addListener() {} },
      sendMessage: async () => ({ ok: true, state: { participants: [participant], debate: null } }) } }
  });
  await tick();
  for (const id of ["participants", "fromTab", "toTab"]) assert.ok(!els[id].innerHTML.includes("<img"), id);
});

test("Bộ chọn vùng trả lời dùng được cho tin nhắn sau", () => {
  const code = read("content.js").split("// pick-helpers:start")[1].split("// pick-helpers:end")[0];
  const ctx = { CSS: { escape: s => s } };
  vm.runInNewContext(code, ctx);
  const node = (tagName, attrs = {}, classList = [], parentElement = null) =>
    ({ tagName, classList, parentElement, getAttribute: k => attrs[k] ?? null });
  const box = node("DIV", {}, ["ai-response"]);
  assert.equal(ctx.answerSelectorFor(node("P", {}, [], box)), "div.ai-response");
  assert.equal(ctx.answerSelectorFor(node("P")), null);
  assert.equal(ctx.answerSelectorFor(node("P", {}, [], node("DIV", { "data-message-author-role": "user" }))), null);
});
