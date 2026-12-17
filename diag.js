// spike 診断ページ。結果は results に集め、最後に Markdown でコピーできる。
import { merge, prepare, rank } from "./core.js";

const results = {};
const $ = (id) => document.getElementById(id);
const show = (id, obj) => {
  $(id).textContent = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2);
};
const record = (key, id, obj) => {
  results[key] = obj;
  show(id, obj);
  renderSummary();
};
const errMsg = (e) => String(e?.message || e);

// 0. 環境
const env = {
  userAgent: navigator.userAgent,
  chromeVersion: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1],
  platform: navigator.userAgentData?.platform || navigator.platform,
  extensionId: chrome.runtime.id,
};
record("env", "env", env);

// 1. フォーカス
const { focusStrategy = "none" } = await chrome.storage.local.get("focusStrategy");
document.querySelector(`input[name=fs][value=${focusStrategy}]`).checked = true;
document
  .querySelectorAll("input[name=fs]")
  .forEach((r) =>
    r.addEventListener("change", () => chrome.storage.local.set({ focusStrategy: r.value })),
  );
async function getLog() {
  const { spikeLog = [] } = await chrome.storage.local.get("spikeLog");
  return spikeLog;
}
$("focusShow").onclick = async () => {
  const log = await getLog();
  const { focusStrategy: fs = "none" } = await chrome.storage.local.get("focusStrategy");
  const probes = log.filter((l) => l.kind === "focus-probe");
  record("focus", "focusOut", {
    currentStrategy: fs,
    note: "docHasFocus / inputFocused が true なら、ページ側にフォーカスが来ている。firstKeyMs が null ならページは打鍵を受け取っていない",
    probes: probes.slice(-10),
    commandLog: log
      .filter((l) => l.kind === "openPopup-from-command" || l.kind === "open-launcher")
      .slice(-10),
    installed: log.filter((l) => l.kind === "installed").slice(-1),
  });
};
$("logClear").onclick = async () => {
  await chrome.storage.local.set({ spikeLog: [] });
  show("focusOut", "消しました");
};

// 2. 所要時間
function flatten(nodes, path, out) {
  for (const n of nodes) {
    if (n.url) out.push({ kind: "bookmark", title: n.title, url: n.url, folderPath: path });
    else if (n.children) flatten(n.children, n.title ? [...path, n.title] : path, out);
  }
  return out;
}
$("timing").onclick = async () => {
  const runs = [];
  let items = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const [tabs, tree] = await Promise.all([chrome.tabs.query({}), chrome.bookmarks.getTree()]);
    const t1 = performance.now();
    const bms = flatten(tree, [], []);
    items = merge(
      tabs.map((t) => ({
        kind: "tab",
        title: t.title,
        url: t.url || "",
        tabId: t.id,
        windowId: t.windowId,
      })),
      bms,
    ).map(prepare);
    const t2 = performance.now();
    const rk = [];
    for (const q of ["a", "go", "react", "設計", "github issue"]) {
      const s = performance.now();
      rank(items, q);
      rk.push(performance.now() - s);
    }
    runs.push({
      tabs: tabs.length,
      bookmarks: bms.length,
      items: items.length,
      apiMs: +(t1 - t0).toFixed(1),
      prepareMs: +(t2 - t1).toFixed(1),
      rankMsMax: +Math.max(...rk).toFixed(1),
    });
  }
  record("timing", "timingOut", runs);
};

// 3. lastAccessed
$("lastAccessed").onclick = async () => {
  const tabs = await chrome.tabs.query({});
  const withLA = tabs.filter((t) => typeof t.lastAccessed === "number");
  record("lastAccessed", "lastAccessedOut", {
    tabs: tabs.length,
    withLastAccessed: withLA.length,
    sample: withLA
      .sort((a, b) => b.lastAccessed - a.lastAccessed)
      .slice(0, 5)
      .map((t) => ({
        title: (t.title || "").slice(0, 30),
        lastAccessed: new Date(t.lastAccessed).toISOString(),
        active: t.active,
      })),
  });
};

// 4. ショートカット
$("cmds").onclick = async () => {
  const cmds = await chrome.commands.getAll();
  record(
    "commands",
    "cmdsOut",
    cmds.map((c) => ({ name: c.name, shortcut: c.shortcut || "(未割り当て)" })),
  );
};
$("openShortcuts").onclick = async () => {
  try {
    await chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
    results.openShortcutsPage = "tabs.create で開けた";
  } catch (e) {
    results.openShortcutsPage = "失敗: " + errMsg(e);
  }
  show("cmdsOut", results.openShortcutsPage);
  renderSummary();
};

// 5. openPopup
$("openPopup").onclick = async () => {
  try {
    await chrome.action.openPopup();
    record("openPopupFromPage", "openPopupOut", "成功（ポップアップが開いたか目でも確認）");
  } catch (e) {
    record(
      "openPopupFromPage",
      "openPopupOut",
      "失敗: " +
        errMsg(e) +
        (typeof chrome.action.openPopup !== "function" ? "（関数が無い）" : ""),
    );
  }
};

// 6. favicon
$("favicon").onclick = async () => {
  const tabs = (await chrome.tabs.query({}))
    .filter((t) => /^https?:/.test(t.url || ""))
    .slice(0, 5);
  const out = $("faviconOut");
  out.textContent = "";
  const res = await Promise.all(
    tabs.map(
      (t) =>
        new Promise((resolve) => {
          const img = new Image();
          img.src = chrome.runtime.getURL(
            `/_favicon/?pageUrl=${encodeURIComponent(t.url)}&size=32`,
          );
          img.onload = () => resolve({ url: t.url.slice(0, 50), ok: true, w: img.naturalWidth });
          img.onerror = () => resolve({ url: t.url.slice(0, 50), ok: false });
          const line = document.createElement("div");
          line.append(img, t.title || t.url);
          out.append(line);
        }),
    ),
  );
  results.favicon = res;
  out.append("\n" + JSON.stringify(res, null, 2));
  renderSummary();
};

// 7. tabs.create
results.tabsCreate = {};
document.querySelectorAll("button[data-url]").forEach(
  (b) =>
    (b.onclick = async () => {
      const url = b.dataset.url;
      try {
        const t = await chrome.tabs.create({ url, active: false });
        results.tabsCreate[url] =
          `作成された（tab.url=${t.pendingUrl || t.url || "?"}）。実際に開いたかは目で確認`;
      } catch (e) {
        results.tabsCreate[url] = "失敗: " + errMsg(e);
      }
      show("createOut", results.tabsCreate);
      renderSummary();
    }),
);

// 8. %s ブックマーク
$("bmPercent").onclick = async () => {
  const input = "https://example.com/search?q=%s";
  let folder;
  try {
    folder = await chrome.bookmarks.create({ parentId: "2", title: "spike-tmp" }); // "2" = その他のブックマーク（要確認）
    const bm = await chrome.bookmarks.create({
      parentId: folder.id,
      title: "[ex] percent-s test",
      url: input,
    });
    const [readBack] = await chrome.bookmarks.get(bm.id);
    record("bookmarkPercentS", "bmPercentOut", {
      input,
      stored: readBack.url,
      same: readBack.url === input,
    });
  } catch (e) {
    record("bookmarkPercentS", "bmPercentOut", "失敗: " + errMsg(e));
  } finally {
    if (folder) await chrome.bookmarks.removeTree(folder.id).catch(() => {});
  }
};

// 9. search
$("search").onclick = () => {
  record("search", "searchOut", {
    hasSearchQuery: typeof chrome.search?.query === "function",
    note: "実際の検索はランチャーで「◯◯をウェブで検索」行を Enter して確認",
  });
};

// まとめ
function renderSummary() {
  const md = [
    `## spike 結果（${new Date().toISOString().slice(0, 10)}）`,
    "",
    "```json",
    JSON.stringify(results, null, 2),
    "```",
  ].join("\n");
  show("summary", md);
  return md;
}
$("copy").onclick = async () => {
  await navigator.clipboard.writeText(renderSummary());
  $("copy").textContent = "コピーしました";
};
