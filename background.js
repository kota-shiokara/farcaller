// Service Worker: MRU の記録、タブ操作の代行、検証用ログ。

// ---------- 型 ----------

/**
 * 検証ログ 1 件。at と kind のほかは、記録する側が自由に足す。
 * @typedef {{ at: string, kind: string, [key: string]: unknown }} LogEntry
 */

/**
 * ピン留めタブの固定時の URL（タブ ID → URL）。
 * @typedef {{ [tabId: number]: string | undefined }} PinHome
 */

/**
 * 再起動をまたぐ控え。タブ ID は変わるので、並び順で突き合わせる。
 * @typedef {{ windowIndex: number, pinnedIndex: number, homeUrl: string }} PinHomeBackup
 */

/**
 * URL をどこに開くか。
 * @typedef {"current" | "newTab" | "newWindow"} Where
 */

/**
 * UI（launcher.js）から届くメッセージ。
 * @typedef {{ type: "switch", tabId: number, windowId: number, closeTabId: number | null }
 *   | { type: "open", url: string, where: Where, currentTabId: number | null, baseTabId: number | null }
 *   | { type: "webSearch", text: string, where: Where, currentTabId: number | null }
 *   | { type: "resetPinned", tabId: number, activate?: boolean }
 *   | { type: "setHome", tabId: number }
 *   | { type: "close", tabId: number }
 *   | { type: "log", kind: string, data?: Record<string, unknown> }} Message
 */

/** @typedef {{ ok: true } | { ok: false, error: string }} Result */

/**
 * 例外を文字列にする。
 * @param {unknown} e
 * @returns {string}
 */
const errMsg = (e) =>
  String(/** @type {{ message?: unknown } | null | undefined} */ (e)?.message || e);

const LOG_KEY = "spikeLog";

/**
 * @param {string} kind
 * @param {Record<string, unknown>} data
 */
export async function log(kind, data) {
  const { [LOG_KEY]: list = [] } = /** @type {{ spikeLog?: LogEntry[] }} */ (
    await chrome.storage.local.get(LOG_KEY)
  );
  list.push({ at: new Date().toISOString(), kind, ...data });
  await chrome.storage.local.set({ [LOG_KEY]: list.slice(-200) });
}

// ---------- MRU（tab.lastAccessed が使えない場合の保険） ----------

/** @param {number} tabId */
async function touch(tabId) {
  const { mru = [] } = /** @type {{ mru?: number[] }} */ (await chrome.storage.session.get("mru"));
  const next = [tabId, ...mru.filter((id) => id !== tabId)].slice(0, 200);
  await chrome.storage.session.set({ mru: next });
}

chrome.tabs.onActivated.addListener(({ tabId }) => touch(tabId));
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const [t] = await chrome.tabs.query({ active: true, windowId });
  if (t?.id !== undefined) touch(t.id);
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { mru = [] } = /** @type {{ mru?: number[] }} */ (await chrome.storage.session.get("mru"));
  await chrome.storage.session.set({ mru: mru.filter((id) => id !== tabId) });
});

// ---------- ピン留めタブの「固定時の URL」（pinned-tab-home.md） ----------
// storage.session "pinHome": { [tabId]: homeUrl }（このセッション用）
// storage.local  "pinHomeBackup": [{ windowIndex, pinnedIndex, homeUrl }]（再起動をまたぐ控え。並び順で突き合わせる）

/** @returns {Promise<PinHome>} */
async function getHomes() {
  const { pinHome = {} } = /** @type {{ pinHome?: PinHome }} */ (
    await chrome.storage.session.get("pinHome")
  );
  return pinHome;
}

/** @param {PinHome} pinHome */
async function saveHomes(pinHome) {
  await chrome.storage.session.set({ pinHome });
  // 控えを今の並びで作り直す
  const wins = await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] });
  /** @type {PinHomeBackup[]} */
  const backup = [];
  wins.forEach((w, windowIndex) => {
    (w.tabs ?? [])
      .filter((t) => t.pinned)
      .forEach((t, pinnedIndex) => {
        const homeUrl = t.id === undefined ? undefined : pinHome[t.id];
        if (homeUrl) backup.push({ windowIndex, pinnedIndex, homeUrl });
      });
  });
  await chrome.storage.local.set({ pinHomeBackup: backup });
}

// 起動時・拡張の再読み込み時: 控えと並び順で突き合わせ、無ければ今の URL を固定時の URL とみなす
/** @param {string} reason */
async function rebuildHomes(reason) {
  const { pinHomeBackup = [] } = /** @type {{ pinHomeBackup?: PinHomeBackup[] }} */ (
    await chrome.storage.local.get("pinHomeBackup")
  );
  const current = await getHomes();
  const wins = await chrome.windows.getAll({ populate: true, windowTypes: ["normal"] });
  /** @type {PinHome} */
  const pinHome = {};
  let fromBackup = 0;
  let fromCurrent = 0;
  wins.forEach((w, windowIndex) => {
    (w.tabs ?? [])
      .filter((t) => t.pinned)
      .forEach((t, pinnedIndex) => {
        if (t.id === undefined) return;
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

/**
 * @param {number} tabId
 * @param {{ activate?: boolean }} [opts]
 * @returns {Promise<Result>}
 */
async function resetPinned(tabId, { activate } = {}) {
  const pinHome = await getHomes();
  const home = pinHome[tabId];
  if (!home) return { ok: false, error: "固定時の URL が記録されていない" };
  const tab = await chrome.tabs.update(tabId, { url: home, ...(activate ? { active: true } : {}) });
  if (activate && tab) await chrome.windows.update(tab.windowId, { focused: true });
  await log("pin-home-reset", { home: home.slice(0, 60) });
  return { ok: true };
}

/**
 * @param {number} tabId
 * @returns {Promise<Result>}
 */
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
  await rebuildHomes(`installed:${details.reason}`);
});

// ---------- Cmd+T（open-launcher）: オーバーレイ → ポップアップ → 独立ウィンドウ ----------

/** @param {chrome.tabs.Tab | undefined} tab 元のタブ */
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
  /** @type {{ command: string, hasTabArg: boolean, tabUrl: string | undefined, overlayError?: string, popupError?: string }} */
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
      entry.overlayError = errMsg(e);
    }
  }
  // 2) ポップアップ
  try {
    await chrome.action.openPopup();
    await log("open-launcher", { ...entry, via: "popup", ok: true });
    return;
  } catch (e) {
    entry.popupError = errMsg(e);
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
      windowError: errMsg(e),
    });
  }
});

// ---------- タブ操作の代行（UI が閉じても処理が続くように SW で行う） ----------

// baseTabId: 「今のタブ」。その隣に新しいタブを開く（独立ウィンドウから呼ばれた場合も元のウィンドウに開くため）
/**
 * @param {string} url
 * @param {Where} where
 * @param {number | null} currentTabId
 * @param {number | null} baseTabId
 */
async function openUrl(url, where, currentTabId, baseTabId) {
  if (where === "current" && currentTabId != null) {
    await chrome.tabs.update(currentTabId, { url });
  } else if (where === "newWindow") {
    await chrome.windows.create({ url });
  } else {
    /** @type {chrome.tabs.Tab | null | undefined} */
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

chrome.runtime.onMessage.addListener((/** @type {Message} */ msg, _sender, sendResponse) => {
  /** @returns {Promise<Result>} */
  const handle = async () => {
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
        /** @type {chrome.search.QueryInfo} */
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
  };
  handle().then(sendResponse, (e) => sendResponse({ ok: false, error: errMsg(e) }));
  return true; // 非同期で返す
});
