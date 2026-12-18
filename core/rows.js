// 候補リストの行の組み立てと、行に出す文言。chrome.* も DOM も使わない。
import { buildSearchUrl, findKeyword } from "./keyword.js";
import { norm } from "./normalize.js";
import { rank } from "./score.js";
import { hostOf, looksLikeUrl } from "./url.js";

/** @typedef {import("./types.js").Keyword} Keyword */
/** @typedef {import("./types.js").LauncherItem} LauncherItem */
/** @typedef {import("./types.js").Row} Row */

/**
 * @typedef {object} RowsInput
 * @property {string} text 入力欄の値
 * @property {Keyword | null} chip 検索モード中のキーワード
 * @property {LauncherItem[]} items
 * @property {Keyword[]} keywords
 * @property {string} prevHost 「このサイト内を検索」に使うホスト
 * @property {{ mruRank: Map<number, number>, activeTabId: number | null }} rankOpts
 */

/**
 * 入力から、候補リストに出す行を作る。
 * @param {RowsInput} input
 * @returns {Row[]}
 */
export function buildRows({ text, chip, items, keywords, prevHost, rankOpts }) {
  /** @type {Row[]} */
  const rows = [];

  if (chip?.kind === "search") {
    if (text.trim()) rows.push({ type: "kwsearch", kw: chip, text });
    const host = hostOf(chip.urlTemplate.replace("%s", "x"));
    if (text.trim()) {
      for (const r of rank(items, text, { ...rankOpts, hostFilter: host }))
        rows.push({ type: "item", ...r });
    }
  } else {
    const kindFilter = chip?.kind === "filter" ? chip.filter : undefined;
    const kw = chip ? null : findKeyword(text, keywords);
    if (kw)
      rows.push({
        type: "hint",
        text: `Tab キーで「${kw.name}」${kw.kind === "search" ? "を検索" : "に絞り込み"}`,
      });
    if (!chip && looksLikeUrl(text))
      rows.push({
        type: "url",
        url: /^https?:/i.test(text) ? text.trim() : `https://${text.trim()}`,
      });
    for (const r of rank(items, text, { ...rankOpts, kindFilter }))
      rows.push({ type: "item", ...r });
    if (!chip && text.trim()) {
      rows.push({ type: "web", text });
      if (prevHost) rows.push({ type: "site", text, host: prevHost });
    }
  }
  return rows;
}

/**
 * 最初に選ぶ行（案内の行は選ばない）。
 * @param {Row[]} rows
 * @returns {number} 選べる行が無ければ -1
 */
export function firstSelectable(rows) {
  return rows.findIndex((r) => r.type !== "hint");
}

/**
 * 選択を動かした先の行（案内の行は飛ばす。端まで行ったら反対側へ回る）。
 * @param {Row[]} rows
 * @param {number} sel 今選んでいる行
 * @param {number} d 動かす行数（1 か -1）
 * @returns {number | null} 行が無ければ null
 */
export function nextSelectable(rows, sel, d) {
  const n = rows.length;
  if (!n) return null;
  let i = sel;
  for (let step = 0; step < n; step++) {
    i = (i + d + n) % n;
    if (rows[i].type !== "hint") break;
  }
  return i;
}

/**
 * 行に出すもの。icon は、favicon を引くページの URL か、そのまま出す文字。
 * @typedef {object} RowView
 * @property {{ pageUrl: string } | { text: string }} icon
 * @property {string} title
 * @property {string} sub
 * @property {string} badge
 */

/**
 * 案内以外の行について、出す文言を決める。
 * @param {Exclude<Row, { type: "hint" }>} row
 * @param {Map<number, string> | undefined} windowLabel ウィンドウ ID → 見せる名前
 * @returns {RowView}
 */
export function describeRow(row, windowLabel) {
  switch (row.type) {
    case "item": {
      const it = row.item;
      const where =
        it.kind === "tab" ? windowLabel?.get(it.windowId) : (it.folderPath || []).join(" / ");
      let sub = where ? `${it.host} · ${where}` : it.host;
      let badge = it.kind === "tab" ? (it.alsoBookmarked ? "タブ★" : "タブ") : "ブックマーク";
      if (it.pinned) badge += " 📌";
      if (it.drifted) {
        badge += " 固定時から移動";
        sub += ` · ホーム: ${(it.homeUrl ?? "").replace(/^https?:\/\//, "").slice(0, 50)}`;
      }
      if (it.audible) badge += " 🔊";
      return { icon: { pageUrl: it.url }, title: it.title || it.url, sub, badge };
    }
    case "kwsearch":
      return {
        icon: { pageUrl: row.kw.urlTemplate.replace("%s", "") },
        title: `${row.kw.name} で「${row.text}」を検索`,
        sub: buildSearchUrl(row.kw, row.text),
        badge: "サイト内検索",
      };
    case "url":
      return { icon: { text: "↗" }, title: row.url, sub: "この URL を開く", badge: "URL" };
    case "web":
      return {
        icon: { text: "🔍" },
        title: `「${row.text}」をウェブで検索`,
        sub: "既定の検索エンジン",
        badge: "検索",
      };
    case "site":
      return {
        icon: { text: "🔍" },
        title: `${row.host} 内で「${row.text}」を検索`,
        sub: `site:${row.host} ${row.text}`,
        badge: "検索",
      };
  }
}

/**
 * タイトルのうち、入力に一致した文字に印を付ける。
 * @param {string} title
 * @param {string} query
 * @returns {{ ch: string, on: boolean }[] | null} 元の文字ごとの印。入力に語が無ければ null
 */
export function highlightMarks(title, query) {
  const terms = norm(query).split(" ").filter(Boolean);
  if (!terms.length) return null;
  // 正規化後の文字列と元の文字列は長さが変わりうるので、元文字列を1文字ずつ正規化して対応づける
  const chars = [...title];
  const normChars = chars.map((c) => norm(c) || c);
  const joined = normChars.join("");
  /** @type {boolean[]} */
  const marks = new Array(joined.length).fill(false);
  for (const term of terms) {
    const i = joined.indexOf(term);
    if (i >= 0) for (let k = i; k < i + term.length; k++) marks[k] = true;
  }
  /** @type {{ ch: string, on: boolean }[]} */
  const out = [];
  let pos = 0;
  for (let ci = 0; ci < chars.length; ci++) {
    const len = normChars[ci].length;
    const on = marks.slice(pos, pos + len).some(Boolean);
    pos += len;
    out.push({ ch: chars[ci], on });
  }
  return out;
}

/**
 * 選んでいる行がピン留めタブのときに出す、固定時の URL に関する操作の案内。
 * @param {Row | undefined} row
 * @returns {string | null} ピン留めタブの行でなければ null
 */
export function pinnedKeyHint(row) {
  const it = row?.type === "item" ? row.item : undefined;
  if (!it?.pinned) return null;
  return it.homeUrl
    ? `⌥Enter: 固定時の URL に戻して切り替え · ⌥⇧Enter: 今の URL を固定時の URL にする`
    : `⌥⇧Enter: 今の URL を固定時の URL にする（まだ記録が無い）`;
}
