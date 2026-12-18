// 診断ページ（diag.js）が出す結果の整形。試作の検証用。chrome.* も DOM も使わない。

/** @typedef {import("./types.js").BookmarkItem} BookmarkItem */
/** @typedef {import("./types.js").LogEntry} LogEntry */
/** @typedef {import("./collect.js").BookmarkNode} BookmarkNode */

/**
 * 所要時間の計測用に、ブックマークツリーを平らにする。
 * ランチャーの flattenBookmarks（core/collect.js）と違い、ブックマークレットを除かず、bookmarkId も持たせない。
 * @param {BookmarkNode[]} nodes
 * @param {string[]} path
 * @param {BookmarkItem[]} out
 * @returns {BookmarkItem[]}
 */
export function flattenForTiming(nodes, path, out) {
  for (const n of nodes) {
    if (n.url) out.push({ kind: "bookmark", title: n.title, url: n.url, folderPath: path });
    else if (n.children) flattenForTiming(n.children, n.title ? [...path, n.title] : path, out);
  }
  return out;
}

/**
 * @param {string} userAgent
 * @returns {string | undefined} Chrome のバージョン。読み取れなければ undefined
 */
export function chromeVersionOf(userAgent) {
  return (userAgent.match(/Chrome\/([\d.]+)/) || [])[1];
}

/**
 * 「1. 新しいタブのフォーカス」に出す内容を、検証ログから拾う。
 * @param {LogEntry[]} log
 * @param {string} currentStrategy
 */
export function focusReport(log, currentStrategy) {
  const probes = log.filter((l) => l.kind === "focus-probe");
  return {
    currentStrategy,
    note: "docHasFocus / inputFocused が true なら、ページ側にフォーカスが来ている。firstKeyMs が null ならページは打鍵を受け取っていない",
    probes: probes.slice(-10),
    commandLog: log
      .filter((l) => l.kind === "openPopup-from-command" || l.kind === "open-launcher")
      .slice(-10),
    installed: log.filter((l) => l.kind === "installed").slice(-1),
  };
}

/**
 * 「3. lastAccessed」に出す内容。
 * @template {{ title?: string, lastAccessed?: number, active: boolean }} T
 * @param {T[]} tabs
 */
export function lastAccessedReport(tabs) {
  const withLA = tabs.filter(
    /** @returns {t is T & { lastAccessed: number }} */
    (t) => typeof t.lastAccessed === "number",
  );
  return {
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
  };
}

/**
 * 「4. ショートカット」に出す内容。
 * @param {{ name?: string, shortcut?: string }[]} cmds
 */
export function commandsReport(cmds) {
  return cmds.map((c) => ({ name: c.name, shortcut: c.shortcut || "(未割り当て)" }));
}

/**
 * 結果をまとめた Markdown。
 * @param {Record<string, unknown>} results
 * @param {string} date 日付（YYYY-MM-DD）
 * @returns {string}
 */
export function summaryMarkdown(results, date) {
  return [`## spike 結果（${date}）`, "", "```json", JSON.stringify(results, null, 2), "```"].join(
    "\n",
  );
}
