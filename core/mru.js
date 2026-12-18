// 最近使ったタブの順（MRU）。chrome.* も DOM も使わない。

/**
 * タブを MRU の先頭に置く。
 * @param {number[]} mru タブ ID（新しい順）
 * @param {number} tabId
 * @returns {number[]}
 */
export function touchMru(mru, tabId) {
  return [tabId, ...mru.filter((id) => id !== tabId)].slice(0, 200);
}

/**
 * 閉じたタブを MRU から外す。
 * @param {number[]} mru
 * @param {number} tabId
 * @returns {number[]}
 */
export function dropFromMru(mru, tabId) {
  return mru.filter((id) => id !== tabId);
}

/**
 * MRU の順を決める。lastAccessed があればそれを使い、無ければ SW の記録
 * @param {{ id: number, lastAccessed?: number }[]} tabs
 * @param {number[]} mru SW が記録した順
 * @returns {{ hasLastAccessed: boolean, order: number[] }}
 */
export function mruOrder(tabs, mru) {
  const hasLastAccessed = tabs.some((t) => typeof t.lastAccessed === "number");
  const order = hasLastAccessed
    ? [...tabs].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0)).map((t) => t.id)
    : mru;
  return { hasLastAccessed, order };
}

/**
 * タブ ID → 最近使った順の順位（0 が最新）。自分のタブは数えない。
 * @param {number[]} order
 * @param {number | null} selfTabId
 * @returns {Map<number, number>}
 */
export function mruRankOf(order, selfTabId) {
  /** @type {Map<number, number>} */
  const rank = new Map();
  order
    .filter((id) => id !== selfTabId)
    .forEach((id, i) => {
      rank.set(id, i);
    });
  return rank;
}
