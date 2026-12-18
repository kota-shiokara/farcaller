// 点数計算と並べ替え（docs/search-ranking.md の点数表を実装したもの）。chrome.* も DOM も使わない。
// ブラウザ（拡張ページ）からも Node（node --test）からも import できる。
import { norm } from "./normalize.js";

/** @typedef {import("./types.js").Field} Field */
/** @typedef {import("./types.js").Fields} Fields */
/** @typedef {import("./types.js").Item} Item */

/**
 * @typedef {object} RankOpts
 * @property {Map<number, number>} [mruRank] タブ ID → 最近使った順の順位（0 が最新）
 * @property {number | null} [activeTabId] 今見ているタブ
 * @property {string} [hostFilter] このホスト（とそのサブドメイン）だけに絞る
 * @property {"tab" | "bookmark"} [kindFilter]
 * @property {number} [limit]
 */

const WEIGHTS = { title: 1.0, altTitle: 0.9, host: 0.8, folder: 0.6, path: 0.4 };
const SUBSEQ_FIELDS = new Set(["title", "host"]);

/**
 * 1 つの欄に対する 1 語の点数（docs/search-ranking.md の点数表）。
 * @param {Field} field
 * @param {string} t 正規化済みの語
 * @param {boolean} allowSubseq 飛び飛びの一致を認めるか
 * @returns {number}
 */
function matchField(field, t, allowSubseq) {
  const f = field.s;
  if (!f) return 0;
  if (f === t) return 100;
  if (f.startsWith(t)) return 80;
  const idx = f.indexOf(t);
  if (idx >= 0) {
    // 単語頭一致: どこかの単語先頭から始まる
    let p = idx;
    while (p >= 0) {
      if (field.w.includes(p)) return 60;
      p = f.indexOf(t, p + 1);
    }
  }
  if (t.length >= 2) {
    const initials = field.w.map((i) => f[i]).join("");
    if (initials.startsWith(t)) return 50;
  }
  if (idx >= 0) return 40;
  if (allowSubseq && t.length >= 2) {
    let fi = 0;
    let first = -1;
    let last = -1;
    for (const c of t) {
      fi = f.indexOf(c, fi);
      if (fi < 0) return 0;
      if (first < 0) first = fi;
      last = fi;
      fi++;
    }
    const span = last - first + 1;
    return 10 + Math.round(15 * (t.length / span)); // 密なほど高い（10〜25）
  }
  return 0;
}

const WEIGHT_ENTRIES = /** @type {[keyof Fields, number][]} */ (Object.entries(WEIGHTS));

/**
 * @param {Item} item
 * @param {string[]} terms 正規化済みの語（AND）
 * @returns {number} 一致しなければ 0
 */
export function matchScore(item, terms) {
  let total = 0;
  for (const t of terms) {
    let best = 0;
    for (const [name, w] of WEIGHT_ENTRIES) {
      const field = item.fields[name];
      if (!field) continue;
      const s = matchField(field, t, SUBSEQ_FIELDS.has(name)) * w;
      if (s > best) best = s;
    }
    if (best === 0) return 0; // AND
    total += best;
  }
  return total;
}

/**
 * @template {Item} T
 * @param {T[]} items
 * @param {string} query
 * @param {RankOpts} [opts]
 * @returns {{ item: T, score: number }[]} 渡した候補を、その型のまま点数順に返す
 */
export function rank(items, query, opts = {}) {
  const terms = norm(query).split(" ").filter(Boolean);
  /** @type {Map<number, number>} */
  const mru = opts.mruRank || new Map();
  /** @type {{ item: T, score: number }[]} */
  const results = [];
  for (const it of items) {
    if (opts.kindFilter && it.kind !== opts.kindFilter) continue;
    if (
      opts.hostFilter &&
      !(it.host === opts.hostFilter || it.host.endsWith(`.${opts.hostFilter}`))
    )
      continue;
    let score;
    if (terms.length === 0) {
      // 空入力: MRU 順のタブのみ（今のタブを除く）
      if (it.kind !== "tab" || it.tabId === opts.activeTabId) continue;
      const r = mru.get(it.tabId);
      score = r === undefined ? -1000 - it.tabId : -r;
      // 固定時の URL から移っていないピン留めタブは後ろへ（pinned-tab-home.md 4章）
      if (it.pinned && !it.drifted) score -= 10000;
    } else {
      const m = matchScore(it, terms);
      if (m === 0) continue;
      score = m;
      if (it.kind === "tab") {
        score += 15;
        const r = mru.get(it.tabId);
        if (r !== undefined) score += Math.max(0, 20 - 2 * r);
        if (it.tabId === opts.activeTabId) score -= 50;
      }
    }
    results.push({ item: it, score });
  }
  results.sort(
    (a, b) =>
      b.score - a.score ||
      (a.item.title || "").length - (b.item.title || "").length ||
      (a.item.index ?? 0) - (b.item.index ?? 0),
  );
  return results.slice(0, opts.limit ?? (terms.length === 0 ? 10 : 50));
}
