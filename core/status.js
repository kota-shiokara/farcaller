// ランチャー下端の状態表示の文言。chrome.* も DOM も使わない。

/**
 * 候補を集めたときの計測値。
 * @typedef {object} Timing
 * @property {string} mode
 * @property {number} tabs
 * @property {number} bookmarks
 * @property {number} apiMs
 * @property {number} prepareMs
 * @property {number} sinceLoadMs
 * @property {boolean} hasLastAccessed
 */

/**
 * @param {Timing} timing
 * @returns {string}
 */
export function statusText(timing) {
  return (
    `タブ ${timing.tabs} / ブックマーク ${timing.bookmarks} · API ${timing.apiMs}ms · 前処理 ${timing.prepareMs}ms` +
    ` · 読み込みから ${timing.sinceLoadMs}ms · lastAccessed ${timing.hasLastAccessed ? "あり" : "なし"}`
  );
}

/**
 * 状態表示の末尾に、検索にかかった時間を付ける（既に付いていれば付け替える）。
 * @param {string} status 今の状態表示
 * @param {string | undefined} rank 例: "1.2ms"。まだ無ければ "-" を出す
 * @returns {string}
 */
export function withSearchTime(status, rank) {
  const base = status.replace(/ · 検索 .*$/, "");
  return `${base} · 検索 ${rank || "-"}`;
}
