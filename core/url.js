// URL の正規化と判定。chrome.* も DOM も使わない。

/**
 * 同じページかどうかを比べるためのキー（fragment と末尾のスラッシュを無視）。
 * @param {string} url
 * @returns {string}
 */
export function urlKey(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    let s = `${u.protocol}//${u.host.toLowerCase()}${u.pathname}${u.search}`;
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return url;
  }
}

/**
 * @param {string | undefined} url
 * @returns {string} ホスト名（先頭の www. を除く）。URL として読めなければ空文字
 */
export function hostOf(url) {
  try {
    return new URL(url ?? "").hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * @param {string} url
 * @returns {string}
 */
export function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return "";
  }
}

/**
 * @param {string} input
 * @returns {boolean}
 */
export function looksLikeUrl(input) {
  const s = input.trim();
  if (/^https?:\/\//i.test(s)) return true;
  return /^[^\s/]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(s);
}

const RESTRICTED =
  /^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|view-source|about|edge):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/;

/**
 * 明らかにスクリプトを注入できないページの URL か（オーバーレイを最初から試さないための判定）。
 * @param {string} url
 * @returns {boolean}
 */
export function isRestrictedUrl(url) {
  return RESTRICTED.test(url);
}
