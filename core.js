// 検索ロジック（chrome.* を呼ばない純粋関数）。
// thought-experiment/farcaller/search-ranking.md の点数表を実装したもの。
// ブラウザ（拡張ページ）からも Node（node --test）からも import できる。

// ---------- 正規化 ----------

export function norm(s) {
  if (!s) return "";
  let t = s.normalize("NFKC").toLowerCase();
  // カタカナ → ひらがな
  t = t.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  return t.replace(/\s+/g, " ").trim();
}

function charClass(c) {
  if (/[a-z]/.test(c)) return "a";
  if (/[0-9]/.test(c)) return "d";
  if (/[ぁ-ゟ]/.test(c)) return "h"; // ひらがな（カタカナも正規化済み）
  if (/[一-鿿㐀-䶿]/.test(c)) return "k"; // 漢字
  if (/[\s\-_./:|・()[\]【】「」]/.test(c)) return "s";
  return "o";
}

// 単語の先頭位置の集合（区切り記号の直後、文字種が変わる位置）
function wordStarts(f) {
  const starts = [];
  let prev = "s";
  for (let i = 0; i < f.length; i++) {
    const cls = charClass(f[i]);
    if (cls !== "s" && (prev === "s" || cls !== prev)) starts.push(i);
    prev = cls;
  }
  return starts;
}

// ---------- URL ----------

export function urlKey(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    let s = u.protocol + "//" + u.host.toLowerCase() + u.pathname + u.search;
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return url;
  }
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

// ---------- 候補の前処理 ----------

// item: { kind, title, url, folderPath?, altTitle?, ... }
export function prepare(item) {
  const starts = (s) => ({ s, w: wordStarts(s) });
  item.fields = {
    title: starts(norm(item.title || item.url)),
    altTitle: item.altTitle ? starts(norm(item.altTitle)) : null,
    host: starts(norm(hostOf(item.url))),
    folder: item.folderPath ? starts(norm(item.folderPath.join("/"))) : null,
    path: starts(norm(pathOf(item.url))),
  };
  item.host = hostOf(item.url);
  item.key = urlKey(item.url);
  return item;
}

// タブとブックマークを統合する（同じ URL はタブ行に寄せる）
export function merge(tabs, bookmarks) {
  const byKey = new Map();
  for (const t of tabs) {
    const k = urlKey(t.url);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(t);
  }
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

// ---------- 点数 ----------

const WEIGHTS = { title: 1.0, altTitle: 0.9, host: 0.8, folder: 0.6, path: 0.4 };
const SUBSEQ_FIELDS = new Set(["title", "host"]);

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

export function matchScore(item, terms) {
  let total = 0;
  for (const t of terms) {
    let best = 0;
    for (const [name, w] of Object.entries(WEIGHTS)) {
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

// opts: { mruRank: Map<tabId, rank>, activeTabId, hostFilter, kindFilter, limit }
export function rank(items, query, opts = {}) {
  const terms = norm(query).split(" ").filter(Boolean);
  const mru = opts.mruRank || new Map();
  const results = [];
  for (const it of items) {
    if (opts.kindFilter && it.kind !== opts.kindFilter) continue;
    if (
      opts.hostFilter &&
      !(it.host === opts.hostFilter || it.host.endsWith("." + opts.hostFilter))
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

// ---------- ピン留めタブの「固定時の URL」 ----------

// 固定時の URL から「移った」か。オリジンが変わったときだけ移ったとみなす（pinned-tab-home.md 2章）
export function isDrifted(homeUrl, currentUrl) {
  if (!homeUrl || !currentUrl) return false;
  try {
    return new URL(homeUrl).origin !== new URL(currentUrl).origin;
  } catch {
    return false;
  }
}

// ---------- サイト内検索 ----------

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

// 入力全体（空白無し）がキーワードと完全一致するか
export function findKeyword(input, keywords) {
  const q = norm(input);
  if (!q || q.includes(" ")) return null;
  return keywords.find((k) => norm(k.keyword) === q) || null;
}

export function buildSearchUrl(kw, text) {
  const url = kw.urlTemplate.replace("%s", encodeURIComponent(text));
  const proto = new URL(url).protocol;
  if (proto !== "https:" && proto !== "http:") throw new Error("unsupported scheme");
  return url;
}

export function looksLikeUrl(input) {
  const s = input.trim();
  if (/^https?:\/\//i.test(s)) return true;
  return /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(s);
}
