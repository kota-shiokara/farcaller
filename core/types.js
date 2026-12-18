// core/ のモジュールをまたぐデータの形。型だけを置く（実行時の中身は無い）。
// 他のファイルからは import("./core/types.js").Item のように参照する。

/**
 * 正規化済みの文字列と、その中の単語の先頭位置。
 * @typedef {{ s: string, w: number[] }} Field
 */

/**
 * 候補 1 件ぶんの、検索に使う欄。
 * @typedef {{ title: Field, altTitle: Field | null, host: Field, folder: Field | null, path: Field }} Fields
 */

/**
 * タブとブックマークに共通の項目。
 * @typedef {object} ItemBase
 * @property {string} [title]
 * @property {string} url
 * @property {string[]} [folderPath]
 * @property {string} [altTitle] 同じ URL のブックマークに付いていた別のタイトル
 */

/**
 * 開いているタブ。
 * @typedef {object} TabOnly
 * @property {"tab"} kind
 * @property {number} tabId
 * @property {number} [windowId]
 * @property {number} [index]
 * @property {boolean} [pinned]
 * @property {boolean} [audible]
 * @property {string} [homeUrl] ピン留めしたときの URL
 * @property {boolean} [drifted] 固定時の URL から移っているか
 * @property {boolean} [alsoBookmarked] 同じ URL のブックマークがあるか
 * @property {undefined} [bookmarkId]
 */

/**
 * ブックマーク。タブだけが持つ項目は「無い」と明示して、kind を見ずに読めるようにする。
 * @typedef {object} BookmarkOnly
 * @property {"bookmark"} kind
 * @property {string} [bookmarkId]
 * @property {undefined} [tabId]
 * @property {undefined} [windowId]
 * @property {undefined} [index]
 * @property {undefined} [pinned]
 * @property {undefined} [audible]
 * @property {undefined} [homeUrl]
 * @property {undefined} [drifted]
 * @property {undefined} [alsoBookmarked]
 */

/** @typedef {ItemBase & TabOnly} TabItem */
/** @typedef {ItemBase & BookmarkOnly} BookmarkItem */
/** @typedef {TabItem | BookmarkItem} RawItem 前処理の前の候補 */

/**
 * prepare() が足す項目。
 * @typedef {{ fields: Fields, host: string, key: string }} Prepared
 */

/** @typedef {RawItem & Prepared} Item 前処理を済ませた候補 */

/**
 * ランチャーが作るタブの候補。ウィンドウと並び順をいつも持つ。
 * @typedef {TabItem & { windowId: number, index: number }} LauncherTab
 */

/**
 * ランチャーが扱う、前処理を済ませた候補。
 * @typedef {(LauncherTab | BookmarkItem) & Prepared} LauncherItem
 */

/** @typedef {{ kind: "search", keyword: string, name: string, urlTemplate: string }} SearchKeyword */
/** @typedef {{ kind: "filter", keyword: string, name: string, filter: "tab" | "bookmark" }} FilterKeyword */
/** @typedef {SearchKeyword | FilterKeyword} Keyword */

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
 * URL をどこに開くか。
 * @typedef {"current" | "newTab" | "newWindow"} Where
 */

/**
 * ピン留めタブの固定時の URL（タブ ID → URL）。
 * @typedef {{ [tabId: number]: string | undefined }} PinHome
 */

/**
 * 再起動をまたぐ控え。タブ ID は変わるので、並び順で突き合わせる。
 * @typedef {{ windowIndex: number, pinnedIndex: number, homeUrl: string }} PinHomeBackup
 */

/**
 * 検証ログ 1 件。at と kind のほかは、記録する側が自由に足す。
 * @typedef {{ at: string, kind: string, [key: string]: unknown }} LogEntry
 */

export {};
