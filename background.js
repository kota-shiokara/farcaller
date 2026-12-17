// Service Worker: MRU の記録、タブ操作の代行、検証用ログ。

const LOG_KEY = "spikeLog";

export async function log(kind, data) {
  const { [LOG_KEY]: list = [] } = await chrome.storage.local.get(LOG_KEY);
  list.push({ at: new Date().toISOString(), kind, ...data });
  await chrome.storage.local.set({ [LOG_KEY]: list.slice(-200) });
}

// ---------- MRU（tab.lastAccessed が使えない場合の保険） ----------

async function touch(tabId) {
  const { mru = [] } = await chrome.storage.session.get("mru");
  const next = [tabId, ...mru.filter((id) => id !== tabId)].slice(0, 200);
  await chrome.storage.session.set({ mru: next });
}

chrome.tabs.onActivated.addListener(({ tabId }) => touch(tabId));
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const [t] = await chrome.tabs.query({ active: true, windowId });
  if (t) touch(t.id);
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { mru = [] } = await chrome.storage.session.get("mru");
  await chrome.storage.session.set({ mru: mru.filter((id) => id !== tabId) });
});

// ---------- ピン留めタブの「固定時の URL」（pinned-tab-home.md） ----------
// storage.session "pinHome": { [tabId]: homeUrl }（このセッション用）
// storage.local  "pinHomeBackup": [{ windowIndex, pinnedIndex, homeUrl }]（再起動をまたぐ控え。並び順で突き合わせる）

async function getHomes() {
  const { pinHome = {} } = await chrome.storage.session.get("pinHome");
  return pinHome;
}

async function saveHomes(pinHome) {
  await chrome.storage.session.set({ pinHome });
  // 控えを今の並びで作り直す
  const wins = await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] });
  const backup = [];
  wins.forEach((w, windowIndex) => {
    w.tabs
      .filter((t) => t.pinned)
      .forEach((t, pinnedIndex) => {
        if (pinHome[t.id]) backup.push({ windowIndex, pinnedIndex, homeUrl: pinHome[t.id] });
      });
  });
  await chrome.storage.local.set({ pinHomeBackup: backup });
}

// 起動時・拡張の再読み込み時: 控えと並び順で突き合わせ、無ければ今の URL を固定時の URL とみなす
async function rebuildHomes(reason) {
  const { pinHomeBackup = [] } = await chrome.storage.local.get("pinHomeBackup");
  const current = await getHomes();
  const wins = await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] });
  const pinHome = {};
  let fromBackup = 0;
  let fromCurrent = 0;
  wins.forEach((w, windowIndex) => {
    w.tabs
      .filter((t) => t.pinned)
      .forEach((t, pinnedIndex) => {
        const b = pinHomeBackup.find(
          (x) => x.windowIndex === windowIndex && x.pinnedIndex === pinnedIndex,
        );
        if (current[t.id]) pinHome[t.id] = current[t.id];
        else if (b) {
          pinHome[t.id] = b.homeUrl;
          fromBackup++;
        } else {
          pinHome[t.id] = t.url || t.pendingUrl;
          fromCurrent++;
        }
      });
  });
  await saveHomes(pinHome);
  await log("pin-home-rebuild", {
    reason,
    pinned: Object.keys(pinHome).length,
    fromBackup,
    fromCurrent,
  });
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.pinned === undefined) return;
  const pinHome = await getHomes();
  if (changeInfo.pinned) pinHome[tabId] = tab.url || tab.pendingUrl;
  else delete pinHome[tabId];
  await saveHomes(pinHome);
});

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  if (removeInfo.isWindowClosing) return; // ウィンドウごと閉じるときは控えを残す（次回起動で使う）
  const pinHome = await getHomes();
  if (!(tabId in pinHome)) return;
  delete pinHome[tabId];
  await saveHomes(pinHome);
});

async function resetPinned(tabId, { activate } = {}) {
  const pinHome = await getHomes();
  const home = pinHome[tabId];
  if (!home) return { ok: false, error: "固定時の URL が記録されていない" };
  const tab = await chrome.tabs.update(tabId, { url: home, ...(activate ? { active: true } : {}) });
  if (activate) await chrome.windows.update(tab.windowId, { focused: true });
  await log("pin-home-reset", { home: home.slice(0, 60) });
  return { ok: true };
}

async function setHomeToCurrent(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.pinned) return { ok: false, error: "ピン留めタブではない" };
  const pinHome = await getHomes();
  pinHome[tabId] = tab.url;
  await saveHomes(pinHome);
  return { ok: true };
}

chrome.runtime.onStartup.addListener(() => rebuildHomes("startup"));

// ---------- インストール時: ショートカットが割り当てられたか ----------

chrome.runtime.onInstalled.addListener(async (details) => {
  const cmds = await chrome.commands.getAll();
  await log("installed", { commands: cmds.map((c) => ({ name: c.name, shortcut: c.shortcut })) });
  await rebuildHomes("installed:" + details.reason);
});

// ---------- Cmd+T（open-launcher）: オーバーレイ → ポップアップ → 独立ウィンドウ ----------

async function openWindowFallback(tab) {
  const win = tab ? await chrome.windows.get(tab.windowId) : await chrome.windows.getLastFocused();
  const width = 720;
  const height = 480;
  const left = Math.round((win.left ?? 0) + ((win.width ?? width) - width) / 2);
  const top = Math.round((win.top ?? 0) + (win.height ?? height) * 0.15);
  const q = new URLSearchParams({
    mode: "window",
    tab: String(tab?.id ?? ""),
    win: String(win.id),
  });
  await chrome.windows.create({
    url: `launcher.html?${q}`,
    type: "popup",
    width,
    height,
    left,
    top,
    focused: true,
  });
}

const RESTRICTED =
  /^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|view-source|about|edge):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/;

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === "reset-pinned") {
    if (tab?.id != null) await log("reset-pinned-command", await resetPinned(tab.id));
    return;
  }
  if (command !== "open-launcher") return;
  const entry = { command, hasTabArg: !!tab, tabUrl: tab?.url?.slice(0, 60) };
  // 1) 今のタブに中央オーバーレイ（明らかに注入できないページは最初から飛ばす。
  //    失敗を待ってから openPopup() を呼ぶと、ショートカット由来の「ユーザー操作」扱いが切れるかもしれないため）
  if (tab?.id != null && !RESTRICTED.test(tab.url || "")) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["overlay-host.js"],
      });
      await log("open-launcher", { ...entry, via: "overlay", ok: true });
      return;
    } catch (e) {
      entry.overlayError = String(e?.message || e);
    }
  }
  // 2) ポップアップ
  try {
    await chrome.action.openPopup();
    await log("open-launcher", { ...entry, via: "popup", ok: true });
    return;
  } catch (e) {
    entry.popupError = String(e?.message || e);
  }
  // 3) 独立ウィンドウ
  try {
    await openWindowFallback(tab);
    await log("open-launcher", { ...entry, via: "window", ok: true });
  } catch (e) {
    await log("open-launcher", {
      ...entry,
      via: "none",
      ok: false,
      windowError: String(e?.message || e),
    });
  }
});

// ---------- タブ操作の代行（UI が閉じても処理が続くように SW で行う） ----------

// baseTabId: 「今のタブ」。その隣に新しいタブを開く（独立ウィンドウから呼ばれた場合も元のウィンドウに開くため）
async function openUrl(url, where, currentTabId, baseTabId) {
  if (where === "current" && currentTabId != null) {
    await chrome.tabs.update(currentTabId, { url });
  } else if (where === "newWindow") {
    await chrome.windows.create({ url });
  } else {
    let base = null;
    if (baseTabId != null) base = await chrome.tabs.get(baseTabId).catch(() => null);
    if (!base) [base] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await chrome.tabs.create({
      url,
      index: base ? base.index + 1 : undefined,
      windowId: base?.windowId,
    });
    if (base) await chrome.windows.update(base.windowId, { focused: true });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "switch": {
        // 先に目的のタブをアクティブにしてから、ランチャーのタブを閉じる（ちらつき防止）
        await chrome.tabs.update(msg.tabId, { active: true });
        await chrome.windows.update(msg.windowId, { focused: true });
        if (msg.closeTabId != null) await chrome.tabs.remove(msg.closeTabId);
        return { ok: true };
      }
      case "open":
        await openUrl(msg.url, msg.where, msg.currentTabId, msg.baseTabId);
        return { ok: true };
      case "webSearch": {
        const opts = { text: msg.text };
        if (msg.where === "current" && msg.currentTabId != null) opts.tabId = msg.currentTabId;
        else opts.disposition = msg.where === "newWindow" ? "NEW_WINDOW" : "NEW_TAB";
        await chrome.search.query(opts);
        return { ok: true };
      }
      case "resetPinned":
        return await resetPinned(msg.tabId, { activate: msg.activate });
      case "setHome":
        return await setHomeToCurrent(msg.tabId);
      case "close":
        await chrome.tabs.remove(msg.tabId);
        return { ok: true };
      case "log":
        await log(msg.kind, msg.data || {});
        return { ok: true };
      default:
        return { ok: false, error: "unknown message" };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
  return true; // 非同期で返す
});
