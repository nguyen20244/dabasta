// AI Debate Relay - side panel
const $ = id => document.getElementById(id);
let state = { participants: [], debate: null };

function render() {
  const box = $("participants");
  if (!state.participants.length) {
    box.innerHTML = '<p class="empty">Chưa thấy tab AI nào. Mở trang AI (ChatGPT / Gemini / Claude / AI Gachon) trong trình duyệt này rồi bấm Làm mới.</p>';
  } else {
    box.innerHTML = state.participants.map(p => `
      <div class="card">
        <b>${escapeHtml(p.site)}</b>
        <small>${escapeHtml(p.title || p.url || "")}</small><br>
        <span class="${p.hasInput ? "ok" : "warn"}">${p.hasInput ? "✓ thấy ô nhập" : "⚠ chưa thấy ô nhập"}</span>
        ·
        <span class="${p.hasAnswer ? "ok" : "warn"}">${p.hasAnswer ? "✓ có câu trả lời" : "chưa có câu trả lời"}</span>
      </div>`).join("");
  }
  const options = state.participants.map(p =>
    `<option value="${p.tabId}">${escapeHtml(p.site)} — ${escapeHtml((p.title || "").slice(0, 40))}</option>`).join("");
  const keepFrom = $("fromTab").value, keepTo = $("toTab").value;
  $("fromTab").innerHTML = options;
  $("toTab").innerHTML = options;
  if (keepFrom) $("fromTab").value = keepFrom;
  if (keepTo) $("toTab").value = keepTo;
  else if (state.participants.length > 1) $("toTab").selectedIndex = 1;

  const running = !!(state.debate && state.debate.running);
  $("startDebate").disabled = running;
  $("stopDebate").disabled = !running;
  $("relayOnce").disabled = running;
  const lines = (state.debate && state.debate.log || []).map(e =>
    `[${new Date(e.time).toLocaleTimeString("vi-VN")}] ${e.line}`);
  $("log").textContent = lines.length ? lines.join("\n") : "Chưa có hoạt động.";
  $("log").scrollTop = $("log").scrollHeight;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function refresh() {
  const r = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  if (r && r.ok) { state = r.state; render(); }
}

async function act(promise) {
  const r = await promise;
  if (r && !r.ok) alert(r.error);
  await refresh();
}

$("refresh").addEventListener("click", refresh);

$("relayOnce").addEventListener("click", () => {
  const fromTabId = Number($("fromTab").value);
  const toTabId = Number($("toTab").value);
  if (!fromTabId || !toTabId) return alert("Cần ít nhất 2 tab AI đã nhận diện.");
  if (fromTabId === toTabId) return alert("AI nguồn và AI đích đang trùng một tab.");
  act(chrome.runtime.sendMessage({
    type: "RELAY_ONCE", fromTabId, toTabId,
    role: $("role").value, autoSend: $("autoSend").checked
  }));
});

$("startDebate").addEventListener("click", () => {
  const tabIds = state.participants.map(p => p.tabId);
  if (tabIds.length < 2) return alert("Cần ít nhất 2 tab AI đã nhận diện trong cùng trình duyệt.");
  const rounds = Math.min(10, Math.max(1, Number($("rounds").value) || 3));
  // Vai luân phiên: AI đầu builder, các AI sau critic; vòng cuối vẫn critic, bạn chuyển tay lượt judge nếu muốn chốt.
  const roles = tabIds.map((_, i) => (i === 0 ? "builder" : "critic"));
  act(chrome.runtime.sendMessage({
    type: "START_DEBATE", tabIds, roles,
    topic: $("topic").value, totalRounds: rounds
  }));
});

$("stopDebate").addEventListener("click", () =>
  act(chrome.runtime.sendMessage({ type: "STOP_DEBATE" })));

$("clearLog").addEventListener("click", () =>
  act(chrome.runtime.sendMessage({ type: "CLEAR_LOG" })));

$("exportLog").addEventListener("click", () => {
  const lines = (state.debate && state.debate.log || []).map(e => `- [${e.time}] ${e.line}`);
  const blob = new Blob(["# AI Debate Relay - transcript\n\n" + lines.join("\n") + "\n"], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ai-debate-transcript.md";
  a.click();
  URL.revokeObjectURL(a.href);
});

document.querySelectorAll("[data-pick]").forEach(btn => {
  btn.addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return alert("Không thấy tab đang mở.");
    try {
      const r = await chrome.tabs.sendMessage(tab.id, { type: "PICK", kind: btn.dataset.pick });
      alert(r && r.ok ? "Đã lưu lựa chọn cho trang này." : (r && r.error) || "Không chọn được.");
    } catch (_) {
      alert("Tab đang mở không phải trang AI được hỗ trợ, hoặc cần tải lại trang sau khi cài extension.");
    }
    refresh();
  });
});

chrome.runtime.onMessage.addListener(msg => {
  if (msg.type === "STATE") { state = msg.state; render(); }
});

refresh();
