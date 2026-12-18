// node --test で実行。候補の前処理と統合。

import assert from "node:assert/strict";
import { test } from "node:test";
import { merge, prepare } from "./merge.js";
import { rank } from "./score.js";

/** @typedef {import("./types.js").TabItem} TabItem */
/** @typedef {import("./types.js").BookmarkItem} BookmarkItem */
/** @typedef {import("./types.js").Prepared} Prepared */

let nextId = 1;
/**
 * @param {string} title
 * @param {string} url
 * @param {Partial<TabItem>} [extra]
 * @returns {TabItem & Prepared}
 */
const tab = (title, url, extra = {}) =>
  prepare({ kind: "tab", title, url, tabId: nextId++, ...extra });
/**
 * @param {string} title
 * @param {string} url
 * @param {string[]} [folderPath]
 * @returns {BookmarkItem & Prepared}
 */
const bm = (title, url, folderPath = ["ブックマークバー"]) =>
  prepare({ kind: "bookmark", title, url, folderPath });

test("同じ URL のタブとブックマークは1行（★付きタブ）", () => {
  const t = tab("Spec page", "https://wiki.example/spec#top");
  const b = bm("仕様書", "https://wiki.example/spec");
  const items = merge([t], [b]);
  assert.equal(items.length, 1);
  assert.equal(items[0].alsoBookmarked, true);
  prepare(items[0]); // altTitle を反映
  assert.equal(rank(items, "仕様書")[0].item.kind, "tab"); // ブックマーク名でもタブが引ける
});
