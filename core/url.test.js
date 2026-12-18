// node --test で実行。URL の正規化と判定。

import assert from "node:assert/strict";
import { test } from "node:test";
import { hostOf, isRestrictedUrl, looksLikeUrl, pathOf, urlKey } from "./url.js";

test("URL キー: fragment と末尾スラッシュを無視、クエリは区別", () => {
  assert.equal(urlKey("https://Example.com/a/#x"), urlKey("https://example.com/a"));
  assert.notEqual(urlKey("https://example.com/?id=1"), urlKey("https://example.com/?id=2"));
});

test("URL らしさ", () => {
  assert.ok(looksLikeUrl("example.co.jp/path"));
  assert.ok(looksLikeUrl("https://x"));
  assert.ok(looksLikeUrl("localhost.test:8080"));
  assert.ok(!looksLikeUrl("react docs"));
  assert.ok(!looksLikeUrl("node.js 入門"));
});

test("ホスト名: www. を除いて小文字に。読めなければ空文字", () => {
  assert.equal(hostOf("https://WWW.Example.com/a"), "example.com");
  assert.equal(hostOf("chrome://extensions/"), "extensions");
  assert.equal(hostOf("not a url"), "");
  assert.equal(hostOf(undefined), "");
});

test("パス: 読めなければ空文字", () => {
  assert.equal(pathOf("https://example.com/a/b?x=1#y"), "/a/b");
  assert.equal(pathOf("not a url"), "");
});

test("注入できない URL: ブラウザ内部のページと Chrome ウェブストア", () => {
  for (const url of [
    "chrome://extensions/",
    "chrome-extension://abcdefg/diag.html",
    "devtools://devtools/bundled/inspector.html",
    "view-source:https://example.com/",
    "about:blank",
    "edge://settings",
    "https://chromewebstore.google.com/detail/x",
    "https://chrome.google.com/webstore/detail/x",
  ])
    assert.equal(isRestrictedUrl(url), true, url);
  for (const url of [
    "https://example.com/",
    "http://localhost:3000/",
    "file:///tmp/a.html",
    "https://chrome.google.com/other",
    "",
  ])
    assert.equal(isRestrictedUrl(url), false, url);
});
