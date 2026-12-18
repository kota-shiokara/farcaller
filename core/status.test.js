// node --test で実行。ランチャー下端の状態表示。

import assert from "node:assert/strict";
import { test } from "node:test";
import { statusText, withSearchTime } from "./status.js";

test("状態表示: 件数と所要時間", () => {
  const timing = {
    mode: "popup",
    tabs: 12,
    bookmarks: 345,
    apiMs: 6,
    prepareMs: 3,
    sinceLoadMs: 20,
    hasLastAccessed: true,
  };
  assert.equal(
    statusText(timing),
    "タブ 12 / ブックマーク 345 · API 6ms · 前処理 3ms · 読み込みから 20ms · lastAccessed あり",
  );
  assert.ok(statusText({ ...timing, hasLastAccessed: false }).endsWith("lastAccessed なし"));
});

test("状態表示: 検索時間は末尾に付け、2 回目からは付け替える", () => {
  assert.equal(withSearchTime("タブ 1", undefined), "タブ 1 · 検索 -");
  assert.equal(withSearchTime("タブ 1", "0.4ms"), "タブ 1 · 検索 0.4ms");
  assert.equal(withSearchTime("タブ 1 · 検索 0.4ms", "1.2ms"), "タブ 1 · 検索 1.2ms");
  assert.equal(withSearchTime("", "1.2ms"), " · 検索 1.2ms");
});
