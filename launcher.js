// ランチャー UI。mode=overlay（ページ中央の iframe）/ popup / window（独立ウィンドウ）/ newtab（新しいタブの置き換え、既定）。
import { flattenBookmarks, tabToItem, windowLabels } from "./core/collect.js";
import { DEFAULT_KEYWORDS, findKeyword } from "./core/keyword.js";
import { merge, prepare } from "./core/merge.js";
import { mruOrder, mruRankOf } from "./core/mru.js";
import { planExecute } from "./core/open.js";
import {
  describeRow,
  firstSelectable,
  highlightMarks,
  nextSelectable,
  pinnedKeyHint,
  buildRows as rowsFor,
} from "./core/rows.js";
import { statusText, withSearchTime } from "./core/status.js";
import { hostOf } from "./core/url.js";

// ---------- 型 ----------

/** @typedef {import("./core/types.js").Keyword} Keyword */
/** @typedef {import("./core/types.js").LauncherItem} LauncherItem */
/** @typedef {import("./core/types.js").Mods} Mods */
/** @typedef {import("./core/types.js").PinHome} PinHome */
/** @typedef {import("./core/types.js").Row} Row */
/** @typedef {import("./background.js").Message} Message */

/**
 * ID を持つタブ。tabs.query などが返すタブは必ず ID を持つ。
 * @typedef {chrome.tabs.Tab & { id: number }} TabWithId
 */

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
  const { hasLastAccessed, order } = mruOrder(tabs, mru);
  for (const [id, i] of mruRankOf(order, state.selfTabId)) state.mruRank.set(id, i);
  if (MODE === "newtab") {
    // Cmd+T を押す前に見ていたタブ = 自分を除いた MRU 先頭
    const prevId = order.find((id) => id !== state.selfTabId);
    const prev = tabs.find((t) => t.id === prevId);
    state.prevHost = prev ? hostOf(prev.url) : "";
  }

  const tabItems = tabs.filter((t) => t.id !== state.selfTabId).map((t) => tabToItem(t, pinHome));
  const bmItems = flattenBookmarks(tree, [], []);
  state.items = merge(tabItems, bmItems).map(prepare);
  state.windowLabel = windowLabels(tabs);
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
  $status.textContent = statusText(timing);
  send({ type: "log", kind: "timing", data: timing });
}

// ---------- 候補の組み立て ----------

function buildRows() {
  const t = performance.now();
  const rows = rowsFor({
    text: $q.value,
    chip: state.chip,
    items: state.items,
    keywords: state.keywords,
    prevHost: state.prevHost,
    rankOpts: rankOpts(),
  });
  state.rows = rows;
  state.sel = firstSelectable(rows);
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
  const marks = highlightMarks(title, query);
  const span = document.createElement("span");
  span.className = "title";
  if (!marks) {
    span.textContent = title;
    return span;
  }
  for (const { ch, on } of marks) {
    if (on) {
      const m = document.createElement("mark");
      m.textContent = ch;
      span.append(m);
    } else span.append(ch);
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
  if (row.type === "hint") {
    li.className = "row hint";
    li.textContent = row.text;
    return li;
  }
  const view = describeRow(row, state.windowLabel);
  const sub = document.createElement("span");
  sub.className = "sub";
  sub.textContent = view.sub;
  const badge = document.createElement("span");
  badge.className = "badge";
  badge.textContent = view.badge;
  /** @type {HTMLElement} */
  let icon;
  if ("pageUrl" in view.icon) {
    const img = document.createElement("img");
    img.src = favicon(view.icon.pageUrl);
    icon = img;
  } else {
    icon = document.createElement("span");
    icon.className = "icon";
    icon.textContent = view.icon.text;
  }
  /** @type {HTMLElement} */
  let title;
  if (row.type === "item") title = highlight(view.title, $q.value);
  else {
    title = document.createElement("span");
    title.className = "title";
    title.textContent = view.title;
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
  $status.textContent = withSearchTime($status.textContent ?? "", $status.dataset.rank);
  // 選んでいる行がピン留めタブなら、固定時の URL に関する操作を案内する
  const hint = pinnedKeyHint(state.rows[state.sel]);
  if (!$keyhint) return;
  $keyhint.hidden = hint === null;
  if (hint !== null) $keyhint.textContent = hint;
}

/** @param {number} d 動かす行数（1 か -1） */
function moveSel(d) {
  const i = nextSelectable(state.rows, state.sel, d);
  if (i === null) return;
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
  const newtab = MODE === "newtab";
  const act = planExecute(row, mods, newtab);
  const currentTabId = state.selfTabId;
  switch (act.do) {
    case "none":
      return;
    case "setHome": {
      const it = act.item;
      await send({ type: "setHome", tabId: it.tabId });
      it.homeUrl = it.url;
      it.drifted = false;
      return render();
    }
    case "resetPinned":
      await send({ type: "resetPinned", tabId: act.tabId, activate: true });
      return closeUi();
    case "switch":
      await send({
        type: "switch",
        tabId: act.tabId,
        windowId: act.windowId,
        closeTabId: newtab ? state.selfTabId : null,
      });
      return closeUi();
    case "open":
      await send({
        type: "open",
        url: act.url,
        where: act.where,
        currentTabId,
        baseTabId: state.activeTabId,
      });
      return closeUi();
    case "webSearch":
      await send({ type: "webSearch", text: act.text, where: act.where, currentTabId });
      return closeUi();
    case "close":
      return closeUi();
  }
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
