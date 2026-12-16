// ページに注入される薄いホスト（overlay-protocol.md）。
// 背景マスクと iframe（拡張の launcher.html）を出し入れするだけで、タブやブックマークの情報は持たない。
// ショートカットのたびに executeScript で流し込まれるので、2回目以降はトグルとして動く。
(() => {
  if (globalThis.__launcherHost) {
    globalThis.__launcherHost.toggle();
    return;
  }

  const EXT_ORIGIN = new URL(chrome.runtime.getURL("/")).origin;
  const MAX_H_RATIO = 0.7;
  let root = null; // ページに足す要素
  let iframe = null;

  function open() {
    if (root) return;
    root = document.createElement("div");
    root.setAttribute("data-spotlight-launcher", "");
    root.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647;";
    const shadow = root.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.25); }
        iframe {
          position: fixed; top: 18vh; left: 50%; transform: translateX(-50%);
          width: min(720px, 92vw); height: 64px; max-height: ${MAX_H_RATIO * 100}vh;
          border: 0; border-radius: 14px; background: transparent; color-scheme: normal;
          box-shadow: 0 16px 48px rgba(0,0,0,.35);
        }
      </style>
      <div class="backdrop"></div>`;
    iframe = document.createElement("iframe");
    iframe.src = chrome.runtime.getURL("launcher.html?mode=overlay");
    iframe.setAttribute("allow", "clipboard-write");
    shadow.append(iframe);
    shadow.querySelector(".backdrop").addEventListener("mousedown", close);
    (document.body || document.documentElement).append(root);

    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onPageKey, true);
    document.addEventListener("visibilitychange", onHidden);
  }

  function close() {
    if (!root) return;
    window.removeEventListener("message", onMessage);
    window.removeEventListener("keydown", onPageKey, true);
    document.removeEventListener("visibilitychange", onHidden);
    root.remove();
    root = null;
    iframe = null;
  }

  function onMessage(e) {
    // 送り元が自分の iframe（拡張のページ）であることを確かめる
    if (!iframe || e.source !== iframe.contentWindow || e.origin !== EXT_ORIGIN) return;
    const msg = e.data || {};
    switch (msg.type) {
      case "launcher:ready":
        iframe.focus();
        iframe.contentWindow.postMessage({ type: "launcher:focus" }, EXT_ORIGIN);
        break;
      case "launcher:resize":
        iframe.style.height = `${Math.min(msg.height, window.innerHeight * MAX_H_RATIO)}px`;
        break;
      case "launcher:close":
        close();
        break;
    }
  }

  // フォーカスが iframe に移らなかった場合でも Esc で閉じられるように
  function onPageKey(e) {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      close();
    }
  }

  function onHidden() {
    if (document.visibilityState === "hidden") close();
  }

  globalThis.__launcherHost = { toggle: () => (root ? close() : open()) };
  open();
})();
