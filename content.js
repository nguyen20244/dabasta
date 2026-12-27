// AI Debate Relay - content script
// Nhiệm vụ: nhận diện ô nhập / nút gửi / câu trả lời cuối trên trang AI,
// điền nội dung được chuyển tới và (khi được phép) bấm gửi.
(() => {
  if (window.__aiDebateRelayLoaded) return;
  window.__aiDebateRelayLoaded = true;

  const ADAPTERS = [
    {
      name: "ChatGPT",
      hosts: ["chatgpt.com", "chat.openai.com"],
      input: ["#prompt-textarea", "div[contenteditable='true']", "textarea"],
      send: ["button[data-testid='send-button']", "button[aria-label*='Send' i]"],
      stop: ["button[data-testid='stop-button']", "button[aria-label*='Stop' i]"],
      answer: ["[data-message-author-role='assistant']"]
    },
    {
      name: "Gemini",
      hosts: ["gemini.google.com"],
      input: ["rich-textarea .ql-editor", "div.ql-editor[contenteditable='true']", "div[contenteditable='true']"],
      send: ["button.send-button", "button[aria-label*='Send' i]", "button[aria-label*='Gửi' i]"],
      stop: ["button[aria-label*='Stop' i]", "button[aria-label*='Dừng' i]"],
      answer: ["model-response message-content", "message-content .markdown", ".model-response-text", "message-content"]
    },
    {
      name: "Claude",
      hosts: ["claude.ai"],
      input: ["div.ProseMirror[contenteditable='true']", "div[contenteditable='true']"],
      send: ["button[aria-label*='Send' i]"],
      stop: ["button[aria-label*='Stop' i]"],
      answer: ["[data-is-streaming] .font-claude-response", ".font-claude-response", "[data-is-streaming] .font-claude-message", ".font-claude-message", "[data-testid='assistant-message']"]
    },
    {
      name: "AI Gachon",
      hosts: ["gcai.gachon.ac.kr"],
      input: ["textarea", "div[contenteditable='true']", "input[type='text']"],
      send: ["button[type='submit']", "button[aria-label*='Send' i]", "button[aria-label*='전송' i]"],
      stop: ["button[aria-label*='Stop' i]", "button[aria-label*='중지' i]"],
      answer: [".assistant-message", ".ai-message", "[class*='assistant']", "[class*='answer']"]
    }
  ];

  const GENERIC = {
    name: "AI (generic)",
    input: ["textarea", "div[contenteditable='true']"],
    send: ["button[type='submit']", "button[aria-label*='Send' i]", "button[aria-label*='Gửi' i]", "button[aria-label*='전송' i]"],
    stop: ["button[aria-label*='Stop' i]"],
    answer: ["[data-message-author-role='assistant']", ".assistant-message", ".ai-message"]
  };

  const adapter = ADAPTERS.find(a => a.hosts.includes(location.hostname)) || GENERIC;
  let custom = {}; // {input, send, answer} selector do người dùng tự chọn cho hostname này

  chrome.storage.local.get("customSelectors").then(data => {
    custom = (data.customSelectors || {})[location.hostname] || {};
    register();
  }).catch(() => register());

  function selectors(kind) {
    const list = [];
    if (custom[kind]) list.push(custom[kind]);
    return list.concat(adapter[kind] || [], GENERIC[kind] || []);
  }

  function firstVisible(kind) {
    for (const sel of selectors(kind)) {
      try {
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && !el.disabled) return el;
        }
      } catch (_) { /* selector hỏng thì bỏ qua */ }
    }
    return null;
  }

  function cleanText(el) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll("button, svg, [aria-hidden='true']").forEach(n => n.remove());
    return (clone.innerText || clone.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
  }

  function lastAnswer() {
    for (const sel of selectors("answer")) {
      try {
        const els = [...document.querySelectorAll(sel)].filter(el => cleanText(el).length > 0);
        if (els.length) return cleanText(els[els.length - 1]);
      } catch (_) { /* bỏ qua */ }
    }
    return "";
  }

  function inputValue(el) {
    return ("value" in el ? el.value : el.innerText || "").trim();
  }

  function fillInput(text) {
    const el = firstVisible("input");
    if (!el) throw new Error("Không tìm thấy ô nhập. Hãy dùng nút 'Chọn ô nhập' trong panel để chỉ định.");
    if (inputValue(el)) throw new Error("Ô nhập đang có chữ nháp chưa gửi, tool dừng để không ghi đè. Hãy xoá/gửi nháp trước.");
    el.focus();
    if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, text);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else {
      // contenteditable (ChatGPT / Gemini / Claude): insertText để framework của trang nhận đúng state
      document.execCommand("selectAll", false, null);
      const ok = document.execCommand("insertText", false, text);
      if (!ok || !inputValue(el)) {
        el.textContent = text;
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      }
    }
    return el;
  }

  async function clickSend() {
    // Chờ nút gửi bật lên sau khi điền (một số trang bật chậm)
    for (let i = 0; i < 20; i++) {
      const btn = firstVisible("send");
      if (btn && !btn.disabled && btn.getAttribute("aria-disabled") !== "true") {
        btn.click();
        return true;
      }
      await new Promise(r => setTimeout(r, 250));
    }
    throw new Error("Đã điền nội dung nhưng không tìm thấy nút gửi đang bật. Bạn bấm gửi tay, hoặc dùng 'Chọn nút gửi' để chỉ định.");
  }

  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return String(h) + ":" + s.length;
  }

  // Chờ AI trả lời xong: nội dung câu cuối khác lúc bắt đầu, đứng yên ~2.4s
  // và không còn nút Stop. Timeout 5 phút.
  async function waitDone(baselineHash) {
    const started = Date.now();
    let lastHash = "";
    let stable = 0;
    while (Date.now() - started < 5 * 60 * 1000) {
      await new Promise(r => setTimeout(r, 800));
      const text = lastAnswer();
      const h = text ? hash(text) : "";
      const generating = !!firstVisible("stop");
      if (text && h !== baselineHash && h === lastHash && !generating) {
        if (++stable >= 3) return text;
      } else {
        stable = 0;
      }
      lastHash = h;
    }
    throw new Error("Chờ quá 5 phút mà AI chưa trả lời xong (hoặc không nhận diện được câu trả lời).");
  }

  // ---- Picker: người dùng click để chỉ định phần tử cho trang lạ (vd AI Gachon đổi giao diện) ----
  function selectorFor(el) {
    if (el.id) return "#" + CSS.escape(el.id);
    const testid = el.getAttribute("data-testid");
    if (testid) return `[data-testid='${testid}']`;
    const label = el.getAttribute("aria-label");
    if (label) return `${el.tagName.toLowerCase()}[aria-label='${label.replace(/'/g, "")}']`;
    const parts = [];
    let node = el;
    while (node && node !== document.body && parts.length < 5) {
      let part = node.tagName.toLowerCase();
      const cls = [...node.classList].filter(c => !/^(ng-|css-)/.test(c)).slice(0, 2);
      if (cls.length) part += "." + cls.map(c => CSS.escape(c)).join(".");
      const parent = node.parentElement;
      if (parent) {
        const same = [...parent.children].filter(c => c.tagName === node.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(" > ");
  }

  // pick-helpers:start
  // Người dùng hay click trúng icon/đoạn chữ con: leo lên đúng phần tử điều khiển.
  function controlFor(kind, el) {
    const query = kind === "send"
      ? "button, [role='button'], input[type='submit']"
      : "textarea, input, [contenteditable='true'], [contenteditable='']";
    return el.closest(query) || el;
  }

  // Selector vùng trả lời phải khớp cả các câu trả lời SAU NÀY,
  // nên không được dùng id hay :nth-of-type của riêng một tin nhắn.
  function answerSelectorFor(el) {
    const chain = [];
    for (let n = el; n && n.tagName !== "BODY" && n.tagName !== "HTML"; n = n.parentElement) chain.push(n);
    for (const n of chain) {
      const role = n.getAttribute("data-message-author-role");
      if (role) return role === "user" ? null : `[data-message-author-role="${CSS.escape(role)}"]`;
    }
    const hint = /(assistant|answer|response|reply|markdown|(^|[-_])bot([-_]|$))/i;
    for (const n of chain) {
      const testid = n.getAttribute("data-testid");
      if (testid && hint.test(testid) && !/\d/.test(testid)) return `[data-testid="${CSS.escape(testid)}"]`;
      const cls = [...n.classList].find(c => hint.test(c) && !/\d/.test(c) && !/^(ng-|css-)/.test(c));
      if (cls) return `${n.tagName.toLowerCase()}.${CSS.escape(cls)}`;
    }
    return null;
  }
  // pick-helpers:end

  function pick(kind) {
    return new Promise(resolve => {
      const banner = document.createElement("div");
      banner.textContent = `AI Debate Relay: click vào ${kind === "input" ? "ô nhập" : kind === "send" ? "nút gửi" : "một câu trả lời của AI"} (Esc để huỷ)`;
      banner.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#111;color:#fff;padding:10px 16px;border-radius:8px;font:14px sans-serif";
      document.body.appendChild(banner);
      let hovered = null;
      const onMove = e => {
        if (hovered) hovered.style.outline = "";
        hovered = e.target;
        hovered.style.outline = "2px solid #f59e0b";
      };
      const cleanup = () => {
        banner.remove();
        if (hovered) hovered.style.outline = "";
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("keydown", onKey, true);
      };
      const onClick = async e => {
        e.preventDefault(); e.stopPropagation();
        const sel = kind === "answer" ? answerSelectorFor(e.target) : selectorFor(controlFor(kind, e.target));
        cleanup();
        if (!sel) return resolve({ ok: false, error: "Không tạo được bộ chọn dùng chung cho các câu trả lời. Hãy thử click vào khung bao ngoài câu trả lời của AI." });
        const data = await chrome.storage.local.get("customSelectors");
        const all = data.customSelectors || {};
        all[location.hostname] = { ...(all[location.hostname] || {}), [kind]: sel };
        await chrome.storage.local.set({ customSelectors: all });
        custom[kind] = sel;
        resolve({ ok: true, selector: sel });
      };
      const onKey = e => { if (e.key === "Escape") { cleanup(); resolve({ ok: false, error: "Đã huỷ chọn." }); } };
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
    });
  }

  function register() {
    chrome.runtime.sendMessage({
      type: "REGISTER",
      site: adapter.name,
      title: document.title,
      url: location.href,
      hasInput: !!firstVisible("input"),
      hasAnswer: !!lastAnswer()
    }).catch(() => {});
  }
  setInterval(register, 15000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) register(); });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      try {
        if (msg.type === "PING") {
          register();
          sendResponse({ ok: true, site: adapter.name, hasInput: !!firstVisible("input"), hasAnswer: !!lastAnswer() });
        } else if (msg.type === "EXTRACT") {
          const text = lastAnswer();
          if (!text) throw new Error("Không tìm thấy câu trả lời nào của AI trên trang này. Hãy dùng 'Chọn vùng trả lời' để chỉ định.");
          sendResponse({ ok: true, text, hash: hash(text) });
        } else if (msg.type === "FILL_SEND") {
          const before = lastAnswer();
          fillInput(msg.text);
          if (msg.autoSend) await clickSend();
          sendResponse({ ok: true, sent: !!msg.autoSend, baselineHash: before ? hash(before) : "" });
        } else if (msg.type === "WAIT_DONE") {
          const text = await waitDone(msg.baselineHash || "");
          sendResponse({ ok: true, text, hash: hash(text) });
        } else if (msg.type === "PICK") {
          sendResponse(await pick(msg.kind));
        } else {
          sendResponse({ ok: false, error: "Lệnh không rõ: " + msg.type });
        }
      } catch (err) {
        sendResponse({ ok: false, error: String(err.message || err) });
      }
    })();
    return true; // trả lời bất đồng bộ
  });
})();
