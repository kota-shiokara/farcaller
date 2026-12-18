// ピン留めタブの「固定時の URL」（docs/pinned-tab-home.md）。chrome.* も DOM も使わない。
// storage.session "pinHome": { [tabId]: homeUrl }（このセッション用）
// storage.local  "pinHomeBackup": [{ windowIndex, pinnedIndex, homeUrl }]（再起動をまたぐ控え。並び順で突き合わせる）

/** @typedef {import("./types.js").PinHome} PinHome */
/** @typedef {import("./types.js").PinHomeBackup} PinHomeBackup */

/**
 * 突き合わせに使う、タブの項目。chrome.tabs.Tab をそのまま渡せる。
 * @typedef {{ id?: number, pinned: boolean, url?: string, pendingUrl?: string }} PinTab
 */

/**
 * 突き合わせに使う、ウィンドウの項目。chrome.windows.Window をそのまま渡せる。
 * @typedef {{ tabs?: PinTab[] }} PinWindow
 */

/**
 * 固定時の URL から「移った」か。オリジンが変わったときだけ移ったとみなす（pinned-tab-home.md 2章）
 * @param {string | undefined} homeUrl
 * @param {string | undefined} currentUrl
 * @returns {boolean}
 */
export function isDrifted(homeUrl, currentUrl) {
  if (!homeUrl || !currentUrl) return false;
  try {
    return new URL(homeUrl).origin !== new URL(currentUrl).origin;
  } catch {
    return false;
  }
}

/**
 * 控えを今の並びで作る。
 * @param {PinWindow[]} wins 普通のウィンドウ（タブ付き）
 * @param {PinHome} pinHome
 * @returns {PinHomeBackup[]}
 */
export function buildPinHomeBackup(wins, pinHome) {
  /** @type {PinHomeBackup[]} */
  const backup = [];
  wins.forEach((w, windowIndex) => {
    (w.tabs ?? [])
      .filter((t) => t.pinned)
      .forEach((t, pinnedIndex) => {
        const homeUrl = t.id === undefined ? undefined : pinHome[t.id];
        if (homeUrl) backup.push({ windowIndex, pinnedIndex, homeUrl });
      });
  });
  return backup;
}

/**
 * 控えと並び順で突き合わせ、無ければ今の URL を固定時の URL とみなす。
 * @param {PinWindow[]} wins 普通のウィンドウ（タブ付き）
 * @param {PinHomeBackup[]} pinHomeBackup 再起動をまたぐ控え
 * @param {PinHome} current このセッションで既に持っている記録（あればそれを優先）
 * @returns {{ pinHome: PinHome, fromBackup: number, fromCurrent: number }}
 */
export function rebuildPinHome(wins, pinHomeBackup, current) {
  /** @type {PinHome} */
  const pinHome = {};
  let fromBackup = 0;
  let fromCurrent = 0;
  wins.forEach((w, windowIndex) => {
    (w.tabs ?? [])
      .filter((t) => t.pinned)
      .forEach((t, pinnedIndex) => {
        if (t.id === undefined) return;
        const b = pinHomeBackup.find(
          (x) => x.windowIndex === windowIndex && x.pinnedIndex === pinnedIndex,
        );
        if (current[t.id]) pinHome[t.id] = current[t.id];
        else if (b) {
          pinHome[t.id] = b.homeUrl;
          fromBackup++;
        } else {
          pinHome[t.id] = t.url || t.pendingUrl;
          fromCurrent++;
        }
      });
  });
  return { pinHome, fromBackup, fromCurrent };
}
