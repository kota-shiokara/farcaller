// 選んだ行をどう開くかの判断と、開くときに渡す値の計算。chrome.* も DOM も使わない。
import { buildSearchUrl } from "./keyword.js";

/** @typedef {import("./types.js").LauncherTab} LauncherTab */
/** @typedef {import("./types.js").Mods} Mods */
/** @typedef {import("./types.js").Prepared} Prepared */
/** @typedef {import("./types.js").Row} Row */
/** @typedef {import("./types.js").Where} Where */

/**
 * 行を実行したときにすること。
 * - none: 何もしない（UI も閉じない）
 * - setHome: 今の URL を固定時の URL にする（UI は閉じない）
 * - resetPinned: 固定時の URL に戻して切り替える
 * - switch: そのタブに切り替える
 * - open: URL を開く
 * - webSearch: 既定の検索エンジンで検索する
 * - close: UI を閉じるだけ
 * @typedef {{ do: "none" }
 *   | { do: "setHome", item: LauncherTab & Prepared }
 *   | { do: "resetPinned", tabId: number }
 *   | { do: "switch", tabId: number, windowId: number }
 *   | { do: "open", url: string, where: Where }
 *   | { do: "webSearch", text: string, where: Where }
 *   | { do: "close" }} Action
 */

/**
 * 行と修飾キーから、すること（と開き方 where）を決める。
 * @param {Row | undefined} row
 * @param {Mods} mods
 * @param {boolean} newtab 新しいタブを置き換えたページとして動いているか（mode=newtab）
 * @returns {Action}
 */
export function planExecute(row, mods, newtab) {
  if (!row || row.type === "hint") return { do: "none" };
  // ピン留めタブ: ⌥Enter で固定時の URL に戻して切り替え、⌥⇧Enter で今の URL を固定時の URL にする
  if (mods.alt && row.type === "item" && row.item.pinned) {
    const it = row.item;
    if (mods.shift) return { do: "setHome", item: it };
    if (it.homeUrl) return { do: "resetPinned", tabId: it.tabId };
  }
  // where: current（このタブ）/ newTab / newWindow
  /** @type {Where} */
  let where;
  if (mods.shift) where = "newWindow";
  else if (newtab) where = mods.cmd ? "newTab" : "current";
  else where = "newTab";

  if (row.type === "item" && row.item.kind === "tab" && !(mods.cmd || mods.shift)) {
    const it = row.item;
    return { do: "switch", tabId: it.tabId, windowId: it.windowId };
  }
  // タブ行 + Cmd: newtab ならこのタブで同じ URL、popup なら新しいタブ
  if (row.type === "item" && row.item.kind === "tab" && mods.cmd)
    where = newtab ? "current" : "newTab";

  const url =
    row.type === "item"
      ? row.item.url
      : row.type === "url"
        ? row.url
        : row.type === "kwsearch"
          ? buildSearchUrl(row.kw, row.text)
          : null;
  if (url) return { do: "open", url, where };
  if (row.type === "web" || row.type === "site") {
    const text = row.type === "site" ? `site:${row.host} ${row.text}` : row.text;
    return { do: "webSearch", text, where };
  }
  return { do: "close" };
}

/**
 * chrome.search.query に渡す値。
 * @param {string} text
 * @param {Where} where
 * @param {number | null} currentTabId
 * @returns {{ text: string, tabId: number } | { text: string, disposition: "NEW_TAB" | "NEW_WINDOW" }}
 */
export function searchQuery(text, where, currentTabId) {
  if (where === "current" && currentTabId != null) return { text, tabId: currentTabId };
  return { text, disposition: where === "newWindow" ? "NEW_WINDOW" : "NEW_TAB" };
}

/**
 * 独立ウィンドウ（オーバーレイもポップアップも出せないときの逃げ先）の大きさと位置。
 * 元のウィンドウの左右中央、上から 15% に置く。
 * @param {{ left?: number, top?: number, width?: number, height?: number }} win 元のウィンドウ
 * @returns {{ width: number, height: number, left: number, top: number }}
 */
export function fallbackWindowBounds(win) {
  const width = 720;
  const height = 480;
  const left = Math.round((win.left ?? 0) + ((win.width ?? width) - width) / 2);
  const top = Math.round((win.top ?? 0) + (win.height ?? height) * 0.15);
  return { width, height, left, top };
}

/**
 * 独立ウィンドウで開くランチャーの URL。
 * @param {number | undefined} tabId 元のタブ
 * @param {number | undefined} winId 元のウィンドウ
 * @returns {string}
 */
export function fallbackWindowUrl(tabId, winId) {
  const q = new URLSearchParams({
    mode: "window",
    tab: String(tabId ?? ""),
    win: String(winId),
  });
  return `launcher.html?${q}`;
}
