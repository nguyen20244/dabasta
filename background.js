// AI Debate Relay - background service worker (trọng tài điều phối)
// Giữ danh sách tab AI, chạy vòng thảo luận luân phiên, ghi transcript.
const participants = new Map(); // tabId -> {site, title, url, hasInput, hasAnswer, lastSeen}
let debate = null; // {running, stopRequested, round, totalRounds, log:[]}
let stopWaiting = null; // đánh thức vòng lặp đang chờ khi bấm Dừng
let restored = false;

// Service worker có thể bị trình duyệt tắt: khôi phục nhật ký từ storage.session.
const ready = (async () => {
  try {
    const { debate: saved } = (await chrome.storage.session?.get("debate")) || {};
    if (saved) {
      debate = { ...saved, running: false, stopRequested: false };
      if (saved.running) debate.log.push({ time: new Date().toISOString(),
        line: "Phiên trước bị gián đoạn (extension khởi động lại). Hãy bắt đầu lại nếu cần." });
    }
  } catch (_) { /* không có storage.session thì chạy như cũ */ }
  restored = true;
})();

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.tabs.onRemoved.addListener(tabId => { participants.delete(tabId); shared.delete(tabId); publishTabs(); broadcast(); });

function broadcast() {
  if (restored) chrome.storage.session?.set({ debate }).catch(() => {});
  chrome.runtime.sendMessage({ type: "STATE", state: snapshot() }).catch(() => {});
}

function snapshot() {
  return {
    participants: [...participants.entries()].map(([tabId, p]) => ({ tabId, ...p, shared:shared.has(tabId) })).concat([...remote.values()]),
    bridgeStatus,
    debate: debate ? { running: debate.running, round: debate.round, totalRounds: debate.totalRounds, log: debate.log } : null
  };
}

function log(line) {
  if (!debate) debate = { running: false, stopRequested: false, round: 0, totalRounds: 0, log: [] };
  debate.log.push({ time: new Date().toISOString(), line });
  broadcast();
}

async function sendToTab(tabId, msg) {
  if (typeof tabId === "string") return sendRemote(tabId, msg);
  try {
    return await chrome.tabs.sendMessage(tabId, msg);
  } catch (_) {
    throw new Error("Tab AI không phản hồi. Hãy tải lại trang AI đó rồi thử lại (extension vừa cài/cập nhật cần reload trang).");
  }
}

const ROLE_PROMPTS = {
  critic: "Hãy phản biện thẳng vào điểm yếu nhất của ý kiến trên: chỗ nào sai, thiếu bằng chứng, hoặc sẽ vỡ khi làm thật. Đưa ra phương án sửa cụ thể, không khen xã giao, không lặp lại nguyên văn ý của đối phương.",
  builder: "Hãy tiếp nhận phản biện trên: phần nào đúng thì sửa thiết kế, phần nào sai thì bảo vệ bằng lý do cụ thể. Chốt lại phiên bản tốt hơn sau vòng này.",
  judge: "Hãy đóng vai trọng tài: tóm tắt điểm hai bên đã thống nhất, điểm còn tranh cãi, và ra quyết định cuối cùng kèm lý do ngắn gọn."
};

function wrapMessage({ fromSite, role, round, totalRounds, text }) {
  const instruction = ROLE_PROMPTS[role] || ROLE_PROMPTS.critic;
  const clipped = text.length > 12000 ? text.slice(0, 12000) + "\n\n[...đã cắt bớt vì quá dài...]" : text;
  return [
    `[Thảo luận AI - vòng ${round}/${totalRounds}] Đây là ý kiến của ${fromSite}:`,
    "",
    clipped,
    "",
    instruction,
    "Trả lời gọn trong khoảng 400 từ, kết thúc bằng dòng: [KẾT LUẬN VÒNG " + round + "] kèm 1-3 gạch đầu dòng."
  ].join("\n");
}

async function relayOnce({ fromTabId, toTabId, role, autoSend, round = 1, totalRounds = 1 }) {
  const from = participants.get(fromTabId) || remote.get(fromTabId);
  const extracted = await sendToTab(fromTabId, { type: "EXTRACT" });
  if (!extracted.ok) throw new Error(extracted.error);
  const wrapped = wrapMessage({ fromSite: from ? from.site : "AI kia", role, round, totalRounds, text: extracted.text });
  const filled = await sendToTab(toTabId, { type: "FILL_SEND", text: wrapped, autoSend });
  if (!filled.ok) throw new Error(filled.error);
  log(`Đã chuyển câu trả lời của ${from ? from.site : "AI nguồn"} sang tab đích${autoSend ? " và bấm gửi" : " (chưa gửi, chờ bạn bấm)"}.`);
  return { text: extracted.text, baselineHash: filled.baselineHash };
}

async function runDebate({ tabIds, roles, topic, totalRounds }) {
  debate = { running: true, stopRequested: false, round: 0, totalRounds, log: debate ? debate.log : [] };
  const seenHashes = new Set();
  const stopped = new Promise(resolve => { stopWaiting = () => resolve({ stopped: true }); });
  // Gọi API định kỳ để service worker không bị tắt khi đang chờ AI trả lời.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo?.(), 20000);
  try {
    // Lượt mở đầu: gửi chủ đề cho AI đầu tiên
    log("Bắt đầu thảo luận " + totalRounds + " vòng giữa " + tabIds.length + " AI.");
    const first = await sendToTab(tabIds[0], { type: "FILL_SEND", text: topic, autoSend: true });
    if (!first.ok) throw new Error(first.error);
    let baselineHash = first.baselineHash;
    let currentIdx = 0;

    for (let round = 1; round <= totalRounds; round++) {
      for (let turn = 0; turn < tabIds.length; turn++) {
        if (debate.stopRequested) { log("Bạn đã bấm dừng. Thảo luận kết thúc tại đây."); return; }
        debate.round = round;
        const currentTab = tabIds[currentIdx];
        const site = (participants.get(currentTab) || remote.get(currentTab) || {}).site || "AI";
        log(`Vòng ${round}/${totalRounds}: đang chờ ${site} trả lời xong...`);
        const done = await Promise.race([sendToTab(currentTab, { type: "WAIT_DONE", baselineHash }), stopped]);
        if (done.stopped) { log("Bạn đã bấm dừng. Thảo luận kết thúc tại đây."); return; }
        if (!done.ok) throw new Error(done.error);
        if (seenHashes.has(done.hash)) throw new Error(site + " trả lời trùng hệt lượt trước, tool dừng để tránh vòng lặp vô hạn.");
        seenHashes.add(done.hash);
        log(`${site} đã trả lời (${done.text.length} ký tự).`);

        const isLastTurn = round === totalRounds && turn === tabIds.length - 1;
        if (isLastTurn) break;
        if (debate.stopRequested) { log("Bạn đã bấm dừng. Thảo luận kết thúc tại đây."); return; }

        const nextIdx = (currentIdx + 1) % tabIds.length;
        const nextTab = tabIds[nextIdx];
        const role = roles[nextIdx] || "critic";
        const wrapped = wrapMessage({
          fromSite: site, role,
          round: nextIdx === 0 ? round + 1 : round,
          totalRounds, text: done.text
        });
        const filled = await sendToTab(nextTab, { type: "FILL_SEND", text: wrapped, autoSend: true });
        if (!filled.ok) throw new Error(filled.error);
        baselineHash = filled.baselineHash;
        currentIdx = nextIdx;
      }
    }
    log("Hoàn thành " + totalRounds + " vòng. Mở tab AI cuối để xem kết luận, hoặc xuất nhật ký trong panel.");
  } catch (err) {
    log("Dừng vì lỗi: " + String(err.message || err));
  } finally {
    clearInterval(keepAlive);
    stopWaiting = null;
    if (debate) debate.running = false;
    broadcast();
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await ready;
    try {
      if (msg.type === "REGISTER" && sender.tab) {
        participants.set(sender.tab.id, {
          site: msg.site, title: msg.title, url: msg.url,
          hasInput: msg.hasInput, hasAnswer: msg.hasAnswer, lastSeen: Date.now()
        });
        broadcast();
        sendResponse({ ok: true });
      } else if (msg.type === "CONNECT" || msg.type === "DISCONNECT") {
        if (msg.type === "CONNECT") connect(msg.code, msg.ids);
        else disconnect();
        sendResponse({ok:true});
      } else if (msg.type === "GET_STATE") {
        // Ping lại các tab đã biết để cập nhật trạng thái ô nhập/câu trả lời
        for (const tabId of [...participants.keys()]) {
          try {
            const r = await chrome.tabs.sendMessage(tabId, { type: "PING" });
            const p = participants.get(tabId);
            if (p && r && r.ok) { p.hasInput = r.hasInput; p.hasAnswer = r.hasAnswer; }
          } catch (_) { participants.delete(tabId); }
        }
        sendResponse({ ok: true, state: snapshot() });
      } else if (msg.type === "RELAY_ONCE") {
        if (debate && debate.running) throw new Error("Đang chạy thảo luận tự động, hãy dừng trước khi chuyển tay.");
        await relayOnce(msg);
        sendResponse({ ok: true });
      } else if (msg.type === "START_DEBATE") {
        if (debate && debate.running) throw new Error("Thảo luận đang chạy rồi.");
        if (!msg.tabIds || msg.tabIds.length < 2) throw new Error("Cần ít nhất 2 tab AI để thảo luận.");
        if (!Number.isInteger(msg.totalRounds) || msg.totalRounds < 1 || msg.totalRounds > 10) throw new Error("Số vòng không hợp lệ.");
        if (!msg.topic || !msg.topic.trim()) throw new Error("Hãy nhập chủ đề/câu hỏi mở đầu.");
        runDebate(msg); // chạy nền, tiến độ báo qua STATE
        sendResponse({ ok: true });
      } else if (msg.type === "STOP_DEBATE") {
        if (debate) debate.stopRequested = true;
        log("Đã nhận lệnh dừng.");
        stopWaiting?.();
        sendResponse({ ok: true });
      } else if (msg.type === "CLEAR_LOG") {
        if (debate && !debate.running) debate.log = [];
        broadcast();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: "Lệnh không rõ: " + msg.type });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err.message || err) });
    }
  })();
  return true;
});

// Only explicitly shared local tabs accept requests from paired browsers.
let socket, heartbeat, bridgeStatus = "Chưa kết nối";
const shared = new Set(), remote = new Map(), pending = new Map();
function publishTabs() {
  if (socket?.readyState !== WebSocket.OPEN || bridgeStatus !== "Đã kết nối") return;
  const tabs = [...shared].filter(id => participants.has(id)).map(id => {
    const {site, hasInput, hasAnswer} = participants.get(id);
    return {id, site, hasInput, hasAnswer};
  });
  socket.send(JSON.stringify({tabs}));
}
function disconnect(status = "Chưa kết nối") {
  clearInterval(heartbeat);
  heartbeat = null;
  socket?.close();
  socket = null;
  bridgeStatus = status;
  shared.clear();
  remote.clear();
  for (const item of pending.values()) item.finish({ok:false, error:"Đã ngắt kết nối."});
  broadcast();
}
function connect(code, ids) {
  if (!code.trim()) throw new Error("Nhập mã từ relay.py.");
  disconnect();
  ids.filter(id => participants.has(id)).forEach(id => shared.add(id));
  const ws = socket = new WebSocket("ws://127.0.0.1:8767");
  bridgeStatus = "Đang kết nối…";
  broadcast();
  ws.onopen = () => { if (socket === ws) ws.send(code.trim()); };
  ws.onclose = () => {
    if (socket === ws) disconnect("Mất kết nối · kiểm tra mã và relay.py");
  };
  ws.onmessage = async event => {
    if (socket !== ws) return;
    let m;
    try { m = JSON.parse(event.data); } catch (_) { return; }
    if (!m || typeof m !== "object") return;
    if (m.peers && !m.source) {
      if (!heartbeat) {
        bridgeStatus = "Đã kết nối";
        publishTabs();
        heartbeat = setInterval(publishTabs, 20000);
      }
      remote.clear();
      for (const [peer, tabs] of Object.entries(m.peers)) {
        if (peer === m.me) continue;
        if (!Array.isArray(tabs)) continue;
        for (const t of tabs.slice(0, 20)) {
          if (!Number.isInteger(t?.id)) continue;
          const tabId = peer + ":" + t.id;
          remote.set(tabId, {tabId, site:String(t.site || "AI").slice(0, 40), title:"Trình duyệt " + peer.slice(0,4),
            hasInput:!!t.hasInput, hasAnswer:!!t.hasAnswer});
        }
      }
      broadcast();
    } else if (m.reply) {
      const item = pending.get(m.reply);
      if (item?.peer === m.source) item.finish(m.result && typeof m.result === "object"
        ? m.result : {ok:false, error:"Phản hồi từ xa không hợp lệ."});
    } else if (m.request) {
      let result = {ok:false, error:"Tab chưa được chia sẻ hoặc đang bận."};
      if (shared.has(m.id) && !debate?.running &&
          ["EXTRACT","FILL_SEND","WAIT_DONE"].includes(m.msg?.type)) {
        const safe = cleanRemoteMessage(m.msg);
        if (!safe) result = {ok:false, error:"Tin nhắn từ xa không hợp lệ hoặc quá dài."};
        else {
          try { result = await sendToTab(m.id, safe); }
          catch (e) { result = {ok:false,error:e.message}; }
        }
      }
      if (socket === ws && ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({to:m.source, reply:m.request, result}));
    }
  };
}
// Chỉ chuyển cho content script đúng các trường đã biết.
function cleanRemoteMessage(msg) {
  if (msg.type === "EXTRACT") return { type: "EXTRACT" };
  if (msg.type === "WAIT_DONE")
    return { type: "WAIT_DONE", baselineHash: String(msg.baselineHash || "").slice(0, 64) };
  if (typeof msg.text !== "string" || !msg.text || msg.text.length > 20000) return null;
  return { type: "FILL_SEND", text: msg.text, autoSend: msg.autoSend === true };
}
function sendRemote(tabId, msg) {
  if (!remote.has(tabId) || socket?.readyState !== WebSocket.OPEN)
    throw new Error("Tab từ xa đã ngắt kết nối.");
  const [peer, id] = tabId.split(":");
  const request = crypto.randomUUID();
  return new Promise(resolve => {
    const finish = result => {
      clearTimeout(timer);
      pending.delete(request);
      resolve(result);
    };
    const timer = setTimeout(() => finish({ok:false,error:"Tab từ xa không phản hồi."}),
      msg.type === "WAIT_DONE" ? 315000 : 15000);
    pending.set(request, {peer, finish});
    socket.send(JSON.stringify({to:peer, request, id:Number(id), msg}));
  });
}

// A new document must be shared explicitly again.
chrome.tabs.onUpdated?.addListener((id, change) => {
  if (change.status === "loading" && shared.delete(id)) {
    publishTabs();
    broadcast();
  }
});
