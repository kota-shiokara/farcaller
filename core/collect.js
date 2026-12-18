// Chrome から読んだタブ・ブックマークを候補の形にする。chrome.* は呼ばず、読んだ結果を受け取るだけ。
import { isDrifted } from "./pinned.js";

/** @typedef {import("./types.js").BookmarkItem} BookmarkItem */
/** @typedef {import("./types.js").LauncherTab} LauncherTab */
/** @typedef {import("./types.js").PinHome} PinHome */

/**
 * ブックマークツリーの節。chrome.bookmarks.BookmarkTreeNode をそのまま渡せる。
 * @typedef {{ id: string, title: string, url?: string, children?: BookmarkNode[] }} BookmarkNode
 */

/**
 * 候補にするタブの項目。ID のある chrome.tabs.Tab をそのまま渡せる。
 * @typedef {object} SourceTab
 * @property {number} id
 * @property {string} [title]
 * @property {string} [url]
 * @property {string} [pendingUrl]
 * @property {number} windowId
 * @property {number} index
 * @property {boolean} pinned
 * @property {boolean} [audible]
 */

/**
 * ブックマークツリーを平らな候補の並びにする。
 * @param {BookmarkNode[]} nodes
 * @param {string[]} path
 * @param {BookmarkItem[]} out
 * @returns {BookmarkItem[]}
 */
export function flattenBookmarks(nodes, path, out) {
  for (const n of nodes) {
    if (n.url) {
      if (n.url.startsWith("javascript:")) continue; // ブックマークレットは除外
      out.push({
        kind: "bookmark",
        title: n.title,
        url: n.url,
        bookmarkId: n.id,
        folderPath: path,
      });
    } else if (n.children) {
      flattenBookmarks(n.children, n.title ? [...path, n.title] : path, out);
    }
  }
  return out;
}

/**
 * タブを候補にする。
 * @param {SourceTab} t
 * @param {PinHome} pinHome
 * @returns {LauncherTab}
 */
export function tabToItem(t, pinHome) {
  return {
    kind: /** @type {const} */ ("tab"),
    title: t.title,
    url: t.url || t.pendingUrl || "",
    tabId: t.id,
    windowId: t.windowId,
    index: t.index,
    pinned: t.pinned,
    audible: t.audible,
    homeUrl: t.pinned ? pinHome[t.id] : undefined,
    drifted: t.pinned && isDrifted(pinHome[t.id], t.url),
  };
}

/**
 * ウィンドウ ID（54478603 のような内部値）ではなく、出てきた順の番号で見せる。1 枚だけなら出さない
 * @param {{ windowId: number }[]} tabs
 * @returns {Map<number, string>} ウィンドウ ID → 見せる名前
 */
export function windowLabels(tabs) {
  const winIds = [...new Set(tabs.map((t) => t.windowId))];
  return new Map(winIds.length > 1 ? winIds.map((id, i) => [id, `ウィンドウ ${i + 1}`]) : []);
}
