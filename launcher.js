// ランチャー UI。mode=overlay（ページ中央の iframe）/ popup / window（独立ウィンドウ）/ newtab（新しいタブの置き換え、既定）。
import {
  buildSearchUrl,
  DEFAULT_KEYWORDS,
  findKeyword,
  hostOf,
  isDrifted,
  looksLikeUrl,
  merge,
  norm,
  prepare,
  rank,
} from "./core.js";

// ---------- 型 ----------

/** @typedef {import("./core.js").BookmarkItem} BookmarkItem */
/** @typedef {import("./core.js").Keyword} Keyword */
/** @typedef {import("./core.js").SearchKeyword} SearchKeyword */
/** @typedef {import("./background.js").Message} Message */
/** @typedef {import("./background.js").PinHome} PinHome */
/** @typedef {import("./background.js").Where} Where */

/**
 * ID を持つタブ。tabs.query などが返すタブは必ず ID を持つ。
 * @typedef {chrome.tabs.Tab & { id: number }} TabWithId
 */

/**
 * このページが作るタブの候補。ウィンドウと並び順をいつも持つ。
 * @typedef {import("./core.js").TabItem & { windowId: number, index: number }} LauncherTab
 */

/**
 * 前処理を済ませた候補。
 * @typedef {(LauncherTab | BookmarkItem) & import("./core.js").Prepared} LauncherItem
 */

/**
 * 候補リストの 1 行。
 * @typedef {{ type: "hint", text: string }
 *   | { type: "item", item: LauncherItem, score: number }
 *   | { type: "kwsearch", kw: SearchKeyword, text: string }
 *   | { type: "url", url: string }
 *   | { type: "web", text: string }
 *   | { type: "site", text: string, host: string }} Row
 */

/** @typedef {{ cmd: boolean, shift: boolean, alt: boolean }} Mods 押されていた修飾キー */

/**
 * overlay のとき、ページ側のホスト（overlay-host.js）へ送るメッセージ（overlay-protocol.md 4章）。
 * @typedef {{ type: "launcher:ready" }
 *   | { type: "launcher:resize", height: number }
 *   | { type: "launcher:close" }} ToHostMessage
 */

/**
 * @typedef {object} State
 * @property {LauncherItem[]} items
 * @property {Keyword[]} keywords
 * @property {Keyword | null} chip 検索モード中のキーワード
 * @property {Row[]} rows
 * @property {number} sel
 * @property {number | null} selfTabId newtab のとき自分のタブ
 * @property {number | null} activeTabId popup のとき今見ているタブ
 * @property {string} prevHost 「このサイト内を検索」に使うホスト
 * @property {Map<number, number>} mruRank
 * @property {number | null} firstKeyAt
 * @property {Map<number, string>} [windowLabel] ウィンドウ ID → 見せる名前。collect() が入れる
 */

/**
 * @param {chrome.tabs.Tab} t
 * @returns {t is TabWithId}
 */
const hasId = (t) => t.id !== undefined;

const T0 = performance.now();
const params = new URLSearchParams(location.search);
const MODE = params.get("mode") || "newtab";
document.body.classList.add(MODE);

// launcher.html に必ずある要素
const $q = /** @type {HTMLInputElement} */ (document.getElementById("q"));
const $list = /** @type {HTMLElement} */ (document.getElementById("list"));
const $chip = /** @type {HTMLElement} */ (document.getElementById("chip"));
const $status = /** @type {HTMLElement} */ (document.getElementById("status"));
const $keyhint = document.getElementById("keyhint");

/** @param {Message} msg */
const send = (msg) => chrome.runtime.sendMessage(msg);

/** @type {State} */
const state = {
  items: [],
  keywords: DEFAULT_KEYWORDS,
  chip: null, // 検索モード中のキーワード
  rows: [],
  sel: 0,
  selfTabId: null, // newtab のとき自分のタブ
  activeTabId: null, // popup のとき今見ているタブ
  prevHost: "", // 「このサイト内を検索」に使うホスト
  mruRank: new Map(),
  firstKeyAt: null,
};

// ---------- フォーカス検証（cmd-t-newtab.md の最大の懸念） ----------

/** @type {{ mode: string, redirected: boolean, samples: { ms: number, docHasFocus: boolean, inputFocused: boolean }[], firstKeyMs?: number | null }} */
const focusProbe = { mode: MODE, redirected: params.has("r"), samples: [] };
// 3 秒後にまとめて記録する（Cmd+T 直後に打った最初のキーがページに届いたかを firstKeyMs で見る）
for (const ms of [0, 100, 500, 1500, 3000]) {
  setTimeout(() => {
    focusProbe.samples.push({
      ms,
      docHasFocus: document.hasFocus(),
      inputFocused: document.activeElement === $q,
    });
    if (ms === 3000) {
      focusProbe.firstKeyMs = state.firstKeyAt == null ? null : Math.round(state.firstKeyAt - T0);
      send({ type: "log", kind: "focus-probe", data: focusProbe });
    }
  }, ms);
}
window.addEventListener(
  "keydown",
  () => {
    state.firstKeyAt ??= performance.now();
  },
  { capture: true },
);
window.addEventListener("focus", () => $q.focus());

async function applyFocusStrategy() {
  if (MODE !== "newtab" || params.has("r")) return false;
  const { focusStrategy = "none" } = /** @type {{ focusStrategy?: string }} */ (
    await chrome.storage.local.get("focusStrategy")
  );
  const self = await chrome.tabs.getCurrent();
  if (!self || !hasId(self)) return false;
  const url = chrome.runtime.getURL("launcher.html?mode=newtab&r=1");
  if (focusStrategy === "redirect") {
    await chrome.tabs.update(self.id, { url });
    return true;
  }
  if (focusStrategy === "recreate") {
    await chrome.tabs.create({ url, index: self.index, windowId: self.windowId });
    await chrome.tabs.remove(self.id);
    return true;
  }
  return false;
}

// ---------- 候補を集める ----------

/**
 * @param {chrome.bookmarks.BookmarkTreeNode[]} nodes
 * @param {string[]} path
 * @param {BookmarkItem[]} out
 * @returns {BookmarkItem[]}
 */
function flattenBookmarks(nodes, path, out) {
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

async function collect() {
  const t1 = performance.now();
  const [allTabs, tree, self, { mru = [], pinHome = {} }, { keywords }] = await Promise.all([
    chrome.tabs.query({}),
    chrome.bookmarks.getTree(),
    chrome.tabs.getCurrent(),
    /** @type {Promise<{ mru?: number[], pinHome?: PinHome }>} */ (
      chrome.storage.session.get(["mru", "pinHome"])
    ),
    /** @type {Promise<{ keywords?: Keyword[] }>} */ (chrome.storage.sync.get("keywords")),
  ]);
  const t2 = performance.now();
  const tabs = allTabs.filter(hasId); // query が返すタブは必ず ID を持つ。型を絞るだけ
  if (keywords) state.keywords = keywords;
  // 自分のタブを候補から外すのは newtab のときだけ（overlay の iframe でも getCurrent はページのタブを返しうる）
  state.selfTabId = MODE === "newtab" ? (self?.id ?? null) : null;

  if (MODE !== "newtab") {
    // window のときは SW が元のタブを渡してくる。それ以外は今アクティブなタブ
    /** @type {chrome.tabs.Tab | null | undefined} */
    let active = null;
    if (params.get("tab")) active = tabs.find((t) => t.id === Number(params.get("tab"))) || null;
    if (!active) [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    state.activeTabId = active?.id ?? null;
    state.prevHost = active ? hostOf(active.url) : "";
  }

  // MRU: lastAccessed があればそれを使い、無ければ SW の記録
  const hasLastAccessed = tabs.some((t) => typeof t.lastAccessed === "number");
  const order = hasLastAccessed
    ? [...tabs].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0)).map((t) => t.id)
    : mru;
  order
    .filter((id) => id !== state.selfTabId)
    .forEach((id, i) => {
      state.mruRank.set(id, i);
    });
  if (MODE === "newtab") {
    // Cmd+T を押す前に見ていたタブ = 自分を除いた MRU 先頭
    const prevId = order.find((id) => id !== state.selfTabId);
    const prev = tabs.find((t) => t.id === prevId);
    state.prevHost = prev ? hostOf(prev.url) : "";
  }

  const tabItems = tabs
    .filter((t) => t.id !== state.selfTabId)
    .map((t) => ({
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
    }));
  const bmItems = flattenBookmarks(tree, [], []);
  state.items = merge(tabItems, bmItems).map(prepare);
  // ウィンドウ ID（54478603 のような内部値）ではなく、出てきた順の番号で見せる。1 枚だけなら出さない
  const winIds = [...new Set(tabs.map((t) => t.windowId))];
  state.windowLabel = new Map(
    winIds.length > 1 ? winIds.map((id, i) => [id, `ウィンドウ ${i + 1}`]) : [],
  );
  const t3 = performance.now();

  const timing = {
    mode: MODE,
    tabs: tabs.length,
    bookmarks: bmItems.length,
    apiMs: Math.round(t2 - t1),
    prepareMs: Math.round(t3 - t2),
    sinceLoadMs: Math.round(t3 - T0),
    hasLastAccessed,
  };
  $status.textContent =
    `タブ ${timing.tabs} / ブックマーク ${timing.bookmarks} · API ${timing.apiMs}ms · 前処理 ${timing.prepareMs}ms` +
    ` · 読み込みから ${timing.sinceLoadMs}ms · lastAccessed ${hasLastAccessed ? "あり" : "なし"}`;
  send({ type: "log", kind: "timing", data: timing });
}

// ---------- 候補の組み立て ----------

function buildRows() {
  const text = $q.value;
  /** @type {Row[]} */
  const rows = [];
  const t = performance.now();

  if (state.chip?.kind === "search") {
    if (text.trim()) rows.push({ type: "kwsearch", kw: state.chip, text });
    const host = hostOf(state.chip.urlTemplate.replace("%s", "x"));
    if (text.trim()) {
      for (const r of rank(state.items, text, { ...rankOpts(), hostFilter: host }))
        rows.push({ type: "item", ...r });
    }
  } else {
    const kindFilter = state.chip?.kind === "filter" ? state.chip.filter : undefined;
    const kw = state.chip ? null : findKeyword(text, state.keywords);
    if (kw)
      rows.push({
        type: "hint",
        text: `Tab キーで「${kw.name}」${kw.kind === "search" ? "を検索" : "に絞り込み"}`,
      });
    if (!state.chip && looksLikeUrl(text))
      rows.push({
        type: "url",
        url: /^https?:/i.test(text) ? text.trim() : `https://${text.trim()}`,
      });
    for (const r of rank(state.items, text, { ...rankOpts(), kindFilter }))
      rows.push({ type: "item", ...r });
    if (!state.chip && text.trim()) {
      rows.push({ type: "web", text });
      if (state.prevHost) rows.push({ type: "site", text, host: state.prevHost });
    }
  }
  state.rows = rows;
  state.sel = rows.findIndex((r) => r.type !== "hint");
  render(performance.now() - t);
}

function rankOpts() {
  return { mruRank: state.mruRank, activeTabId: state.activeTabId };
}

// ---------- 描画 ----------

/** @param {string} url */
const favicon = (url) =>
  chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`);

/**
 * タイトルのうち、入力に一致した部分を太字にした要素を作る。
 * @param {string} title
 * @param {string} query
 * @returns {HTMLSpanElement}
 */
function highlight(title, query) {
  const terms = norm(query).split(" ").filter(Boolean);
  const span = document.createElement("span");
  span.className = "title";
  if (!terms.length) {
    span.textContent = title;
    return span;
  }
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
  let pos = 0;
  for (let ci = 0; ci < chars.length; ci++) {
    const len = normChars[ci].length;
    const on = marks.slice(pos, pos + len).some(Boolean);
    pos += len;
    if (on) {
      const m = document.createElement("mark");
      m.textContent = chars[ci];
      span.append(m);
    } else span.append(chars[ci]);
  }
  return span;
}

/**
 * @param {Row} row
 * @param {number} i
 * @returns {HTMLLIElement}
 */
function rowEl(row, i) {
  const li = document.createElement("li");
  li.className = `row${i === state.sel ? " selected" : ""}`;
  li.dataset.i = String(i);
  const sub = document.createElement("span");
  sub.className = "sub";
  const badge = document.createElement("span");
  badge.className = "badge";
  const img = document.createElement("img");
  /** @type {HTMLElement} */
  let icon = img;
  /** @type {HTMLElement} */
  let title;

  switch (row.type) {
    case "hint":
      li.className = "row hint";
      li.textContent = row.text;
      return li;
    case "item": {
      const it = row.item;
      img.src = favicon(it.url);
      title = highlight(it.title || it.url, $q.value);
      const where =
        it.kind === "tab" ? state.windowLabel?.get(it.windowId) : (it.folderPath || []).join(" / ");
      sub.textContent = where ? `${it.host} · ${where}` : it.host;
      badge.textContent =
        it.kind === "tab" ? (it.alsoBookmarked ? "タブ★" : "タブ") : "ブックマーク";
      if (it.pinned) badge.textContent += " 📌";
      if (it.drifted) {
        badge.textContent += " 固定時から移動";
        sub.textContent += ` · ホーム: ${(it.homeUrl ?? "").replace(/^https?:\/\//, "").slice(0, 50)}`;
      }
      if (it.audible) badge.textContent += " 🔊";
      break;
    }
    case "kwsearch":
      img.src = favicon(row.kw.urlTemplate.replace("%s", ""));
      title = document.createElement("span");
      title.className = "title";
      title.textContent = `${row.kw.name} で「${row.text}」を検索`;
      sub.textContent = buildSearchUrl(row.kw, row.text);
      badge.textContent = "サイト内検索";
      break;
    case "url":
      icon = document.createElement("span");
      icon.className = "icon";
      icon.textContent = "↗";
      title = document.createElement("span");
      title.className = "title";
      title.textContent = row.url;
      sub.textContent = "この URL を開く";
      badge.textContent = "URL";
      break;
    case "web":
      icon = document.createElement("span");
      icon.className = "icon";
      icon.textContent = "🔍";
      title = document.createElement("span");
      title.className = "title";
      title.textContent = `「${row.text}」をウェブで検索`;
      sub.textContent = "既定の検索エンジン";
      badge.textContent = "検索";
      break;
    case "site":
      icon = document.createElement("span");
      icon.className = "icon";
      icon.textContent = "🔍";
      title = document.createElement("span");
      title.className = "title";
      title.textContent = `${row.host} 内で「${row.text}」を検索`;
      sub.textContent = `site:${row.host} ${row.text}`;
      badge.textContent = "検索";
      break;
  }
  li.append(icon, title, badge, sub);
  return li;
}

/** @param {number} [rankMs] 検索にかかった時間。渡したときだけ表示を更新する */
function render(rankMs) {
  $list.replaceChildren(...state.rows.map(rowEl));
  requestAnimationFrame(() =>
    postToHost({
      type: "launcher:resize",
      height: /** @type {HTMLElement} */ (document.querySelector(".panel")).offsetHeight,
    }),
  );
  $list.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  if (rankMs != null) $status.dataset.rank = `${rankMs.toFixed(1)}ms`;
  const base = ($status.textContent ?? "").replace(/ · 検索 .*$/, "");
  $status.textContent = `${base} · 検索 ${$status.dataset.rank || "-"}`;
  // 選んでいる行がピン留めタブなら、固定時の URL に関する操作を案内する
  const row = state.rows[state.sel];
  const it = row?.type === "item" ? row.item : undefined;
  if (!$keyhint) return;
  $keyhint.hidden = !it?.pinned;
  if (it?.pinned) {
    $keyhint.textContent = it.homeUrl
      ? `⌥Enter: 固定時の URL に戻して切り替え · ⌥⇧Enter: 今の URL を固定時の URL にする`
      : `⌥⇧Enter: 今の URL を固定時の URL にする（まだ記録が無い）`;
  }
}

/** @param {number} d 動かす行数（1 か -1） */
function moveSel(d) {
  const n = state.rows.length;
  if (!n) return;
  let i = state.sel;
  for (let step = 0; step < n; step++) {
    i = (i + d + n) % n;
    if (state.rows[i].type !== "hint") break;
  }
  state.sel = i;
  render();
}

// ---------- 実行 ----------

function closeUi() {
  if (MODE === "popup" || MODE === "window") window.close();
  else if (MODE === "overlay") window.parent.postMessage({ type: "launcher:close" }, "*");
}

// overlay: ページ側ホストとのやり取り（overlay-protocol.md 4章）
/** @param {ToHostMessage} msg */
function postToHost(msg) {
  if (MODE === "overlay") window.parent.postMessage(msg, "*"); // 中身はページに見られて困らないものだけ
}
window.addEventListener("message", (e) => {
  if (MODE !== "overlay" || e.source !== window.parent) return;
  if (e.data?.type === "launcher:focus") {
    $q.focus();
    $q.select();
  }
});

/**
 * @param {Row | undefined} row
 * @param {Mods} mods
 */
async function execute(row, mods) {
  if (!row || row.type === "hint") return;
  // ピン留めタブ: ⌥Enter で固定時の URL に戻して切り替え、⌥⇧Enter で今の URL を固定時の URL にする
  if (mods.alt && row.type === "item" && row.item.pinned) {
    const it = row.item;
    if (mods.shift) {
      await send({ type: "setHome", tabId: it.tabId });
      it.homeUrl = it.url;
      it.drifted = false;
      return render();
    }
    if (it.homeUrl) {
      await send({ type: "resetPinned", tabId: it.tabId, activate: true });
      return closeUi();
    }
  }
  const newtab = MODE === "newtab";
  // where: current（このタブ）/ newTab / newWindow
  /** @type {Where} */
  let where;
  if (mods.shift) where = "newWindow";
  else if (newtab) where = mods.cmd ? "newTab" : "current";
  else where = "newTab";
  const currentTabId = state.selfTabId;

  if (row.type === "item" && row.item.kind === "tab" && !(mods.cmd || mods.shift)) {
    const it = row.item;
    await send({
      type: "switch",
      tabId: it.tabId,
      windowId: it.windowId,
      closeTabId: newtab ? state.selfTabId : null,
    });
    return closeUi();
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
  if (url) {
    await send({ type: "open", url, where, currentTabId, baseTabId: state.activeTabId });
  } else if (row.type === "web" || row.type === "site") {
    const text = row.type === "site" ? `site:${row.host} ${row.text}` : row.text;
    await send({ type: "webSearch", text, where, currentTabId });
  }
  closeUi();
}

/** @param {Keyword | null} kw */
function setChip(kw) {
  state.chip = kw;
  $chip.hidden = !kw;
  $chip.textContent = kw ? kw.name : "";
  $q.value = "";
  buildRows();
}

$q.addEventListener("input", buildRows);
$q.addEventListener("keydown", (e) => {
  const cmd = e.metaKey || e.ctrlKey;
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
    e.preventDefault();
    moveSel(1);
  } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
    e.preventDefault();
    moveSel(-1);
  } else if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    execute(state.rows[state.sel], { cmd, shift: e.shiftKey, alt: e.altKey });
  } else if (e.key === "Tab" && !e.shiftKey) {
    const kw = state.chip ? null : findKeyword($q.value, state.keywords);
    if (kw) {
      e.preventDefault();
      setChip(kw);
    } else e.preventDefault(); // ランチャー内でフォーカスは動かさない
  } else if (e.key === "Backspace" && state.chip && $q.value === "") {
    e.preventDefault();
    setChip(null);
  } else if (e.key === "Escape") {
    e.preventDefault();
    if ($q.value || state.chip) {
      setChip(null);
    } else if (MODE === "newtab" && state.selfTabId != null)
      send({ type: "close", tabId: state.selfTabId });
    else closeUi();
  }
});
$list.addEventListener("click", (e) => {
  if (!(e.target instanceof Element)) return;
  const li = e.target.closest(".row");
  if (!(li instanceof HTMLElement)) return;
  execute(state.rows[Number(li.dataset.i)], {
    cmd: e.metaKey || e.ctrlKey,
    shift: e.shiftKey,
    alt: e.altKey,
  });
});

// ---------- 起動 ----------

(async () => {
  if (await applyFocusStrategy()) return; // 別 URL に移るのでここで終わり
  $q.focus();
  await collect();
  buildRows();
  postToHost({ type: "launcher:ready" });
})();
