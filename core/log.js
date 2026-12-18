// 検証ログの整形。chrome.* も DOM も使わない。

/** @typedef {import("./types.js").LogEntry} LogEntry */

/**
 * 例外を文字列にする。
 * @param {unknown} e
 * @returns {string}
 */
export const errMsg = (e) =>
  String(/** @type {{ message?: unknown } | null | undefined} */ (e)?.message || e);

/**
 * ログに 1 件足す。新しいほうから 200 件だけ残す。
 * @param {LogEntry[]} list 今のログ
 * @param {string} at 記録した時刻（ISO 8601）
 * @param {string} kind
 * @param {Record<string, unknown>} data
 * @returns {LogEntry[]}
 */
export function appendLog(list, at, kind, data) {
  return [...list, { at, kind, ...data }].slice(-200);
}
