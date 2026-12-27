// AI Debate Relay - side panel
const $ = id => document.getElementById(id);
let state = { participants: [], debate: null };

function tabKey(value) {
  return value.includes(":") ? value : Number(value);
}
function chosenTabs() {
  return Array.from(document.querySelectorAll("#participants input:checked"), el => tabKey(el.value));
}
$("connect").onclick = () => {
  const code = $("code").value;
  $("code").value = "";
  act(chrome.runtime.sendMessage({type:"CONNECT",code,ids:chosenTabs().filter(Number.isInteger)}));
};
$("disconnect").onclick = () => act(chrome.runtime.sendMessage({type:"DISCONNECT"}));

function tabLabel(p) {
  if (typeof p.tabId === "string") {
    const [peer, id] = p.tabId.split(":");
    return "Từ xa " + peer.slice(0, 4) + "/" + id;
  }
  return "Tab " + p.tabId + (p.shared ? " · Đang chia sẻ" : "");
}

function render() {
  $("status").textContent = state.bridgeStatus;
  $("connect").disabled = ["Đã kết nối","Đang kết nối…"].includes(state.bridgeStatus);
  $("progress").textContent = state.debate?.running ? "Vòng " + state.debate.round + "/" + state.debate.totalRounds : "";
  const box = $("participants");
  const running = !!state.debate?.running;
  const selected = new Set([...box.querySelectorAll("input:checked")].map(el => el.value));
  if (!state.participants.length) {
    box.innerHTML = '<p class="empty">Chưa thấy tab AI nào. Mở trang AI (ChatGPT / Gemini / Claude / AI Gachon) trong trình duyệt này rồi bấm Làm mới.</p>';
  } else {
    box.innerHTML = state.participants.map(p => `
      <div class="card">
        <label><input type="checkbox" value="${escapeHtml(p.tabId)}" ${selected.has(String(p.tabId)) ? "checked" : ""} ${running ? "disabled" : ""}> ${escapeHtml(p.site)} · ${escapeHtml(tabLabel(p))}</label>
        <small>${escapeHtml(p.title || p.url || "")}</small><br>
        <span class="${p.hasInput ? "ok" : "warn"}">${p.hasInput ? "✓ thấy ô nhập" : "⚠ chưa thấy ô nhập"}</span>
        ·
        <span class="${p.hasAnswer ? "ok" : "warn"}">${p.hasAnswer ? "✓ có câu trả lời" : "chưa có câu trả lời"}</span>
      </div>`).join("");
  }
  const options = state.participants.map(p =>
    `<option value="${escapeHtml(p.tabId)}">${escapeHtml(p.site)} · ${escapeHtml(tabLabel(p))} — ${escapeHtml((p.title || "").slice(0, 40))}</option>`).join("");
  const keepFrom = $("fromTab").value, keepTo = $("toTab").value;
  $("fromTab").innerHTML = options;
  $("toTab").innerHTML = options;
  const exists = id => state.participants.some(p => String(p.tabId) === id);
  if (exists(keepFrom)) $("fromTab").value = keepFrom;
  if (exists(keepTo)) $("toTab").value = keepTo;
  if ($("fromTab").value === $("toTab").value && state.participants.length > 1) {
    $("toTab").selectedIndex = $("fromTab").selectedIndex === 0 ? 1 : 0;
  }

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
  const fromTabId = tabKey($("fromTab").value);
  const toTabId = tabKey($("toTab").value);
  if (!fromTabId || !toTabId) return alert("Cần ít nhất 2 tab AI đã nhận diện.");
  if (fromTabId === toTabId) return alert("AI nguồn và AI đích đang trùng một tab.");
  if ($("autoSend").checked && !confirm("Nội dung sẽ được điền và GỬI NGAY vào tab đích. Tiếp tục?")) return;
  act(chrome.runtime.sendMessage({
    type: "RELAY_ONCE", fromTabId, toTabId,
    role: $("role").value, autoSend: $("autoSend").checked
  }));
});

$("startDebate").addEventListener("click", () => {
  const tabIds = chosenTabs();
  if (tabIds.length < 2) return alert("Hãy tích chọn ít nhất 2 tab AI trong danh sách.");
  const rounds = Number($("rounds").value);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) return alert("Số vòng phải là số nguyên từ 1 đến 10.");
  // Vai luân phiên: AI đầu builder, các AI sau critic; vòng cuối vẫn critic, bạn chuyển tay lượt judge nếu muốn chốt.
  const roles = tabIds.map((_, i) => (i === 0 ? "builder" : "critic"));
  if (!confirm(`Tool sẽ tự gửi tối đa ${rounds * tabIds.length} tin nhắn vào ${tabIds.length} tab AI mà không hỏi lại từng lượt. Tiếp tục?`)) return;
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
