// サイト内検索のキーワード（docs/site-search.md）。chrome.* も DOM も使わない。
import { norm } from "./normalize.js";

/** @typedef {import("./types.js").Keyword} Keyword */
/** @typedef {import("./types.js").SearchKeyword} SearchKeyword */

/** @type {Keyword[]} */
export const DEFAULT_KEYWORDS = [
  {
    kind: "search",
    keyword: "g",
    name: "Google",
    urlTemplate: "https://www.google.com/search?q=%s",
  },
  {
    kind: "search",
    keyword: "yt",
    name: "YouTube",
    urlTemplate: "https://www.youtube.com/results?search_query=%s",
  },
  { kind: "search", keyword: "gh", name: "GitHub", urlTemplate: "https://github.com/search?q=%s" },
  {
    kind: "search",
    keyword: "w",
    name: "Wikipedia",
    urlTemplate: "https://ja.wikipedia.org/w/index.php?search=%s",
  },
  {
    kind: "search",
    keyword: "mdn",
    name: "MDN",
    urlTemplate: "https://developer.mozilla.org/ja/search?q=%s",
  },
  { kind: "filter", keyword: "t", name: "タブ", filter: "tab" },
  { kind: "filter", keyword: "b", name: "ブックマーク", filter: "bookmark" },
];

/**
 * 入力全体（空白無し）がキーワードと完全一致するか
 * @param {string} input
 * @param {Keyword[]} keywords
 * @returns {Keyword | null}
 */
export function findKeyword(input, keywords) {
  const q = norm(input);
  if (!q || q.includes(" ")) return null;
  return keywords.find((k) => norm(k.keyword) === q) || null;
}

/**
 * @param {Pick<SearchKeyword, "urlTemplate">} kw
 * @param {string} text
 * @returns {string}
 */
export function buildSearchUrl(kw, text) {
  const url = kw.urlTemplate.replace("%s", encodeURIComponent(text));
  const proto = new URL(url).protocol;
  if (proto !== "https:" && proto !== "http:") throw new Error("unsupported scheme");
  return url;
}
