// 候補の前処理と、タブとブックマークの統合。chrome.* も DOM も使わない。
import { norm, wordStarts } from "./normalize.js";
import { hostOf, pathOf, urlKey } from "./url.js";

/** @typedef {import("./types.js").Field} Field */
/** @typedef {import("./types.js").Fields} Fields */
/** @typedef {import("./types.js").RawItem} RawItem */
/** @typedef {import("./types.js").TabItem} TabItem */
/** @typedef {import("./types.js").BookmarkItem} BookmarkItem */
/** @typedef {import("./types.js").Prepared} Prepared */

/**
 * 候補に検索用の欄を足す。渡したオブジェクト自体を書き換えて返す。
 * @template {RawItem} T
 * @param {T} item
 * @returns {T & Prepared}
 */
export function prepare(item) {
  /**
   * @param {string} s
   * @returns {Field}
   */
  const starts = (s) => ({ s, w: wordStarts(s) });
  /** @type {Fields} */
  const fields = {
    title: starts(norm(item.title || item.url)),
    altTitle: item.altTitle ? starts(norm(item.altTitle)) : null,
    host: starts(norm(hostOf(item.url))),
    folder: item.folderPath ? starts(norm(item.folderPath.join("/"))) : null,
    path: starts(norm(pathOf(item.url))),
  };
  return Object.assign(item, { fields, host: hostOf(item.url), key: urlKey(item.url) });
}

/**
 * タブとブックマークを統合する（同じ URL はタブ行に寄せる）
 * @template {TabItem} T
 * @template {BookmarkItem} B
 * @param {T[]} tabs
 * @param {B[]} bookmarks
 * @returns {(T | B)[]}
 */
export function merge(tabs, bookmarks) {
  /** @type {Map<string, T[]>} */
  const byKey = new Map();
  for (const t of tabs) {
    const k = urlKey(t.url);
    const hits = byKey.get(k);
    if (hits) hits.push(t);
    else byKey.set(k, [t]);
  }
  /** @type {(T | B)[]} */
  const out = [...tabs];
  for (const b of bookmarks) {
    const hits = byKey.get(urlKey(b.url));
    if (hits) {
      for (const t of hits) {
        t.alsoBookmarked = true;
        if (b.title && b.title !== t.title) t.altTitle = b.title;
        if (b.folderPath) t.folderPath = b.folderPath;
      }
    } else {
      out.push(b);
    }
  }
  return out;
}
