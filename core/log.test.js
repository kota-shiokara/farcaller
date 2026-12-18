// node --test で実行。検証ログの整形。

import assert from "node:assert/strict";
import { test } from "node:test";
import { appendLog, errMsg } from "./log.js";

test("例外の文字列化: message があればそれ、無ければそのまま文字列に", () => {
  assert.equal(errMsg(new Error("だめ")), "だめ");
  assert.equal(errMsg("文字列"), "文字列");
  assert.equal(errMsg({ message: "obj" }), "obj");
  assert.equal(errMsg(null), "null");
  assert.equal(errMsg(undefined), "undefined");
});

test("ログ: 末尾に足し、新しいほうから 200 件だけ残す", () => {
  const at = "2026-12-18T00:00:00.000Z";
  assert.deepEqual(appendLog([], at, "timing", { tabs: 3 }), [{ at, kind: "timing", tabs: 3 }]);
  const full = Array.from({ length: 200 }, (_, i) => ({ at, kind: "old", i }));
  const next = appendLog(full, at, "new", {});
  assert.equal(next.length, 200);
  assert.deepEqual(next[0], { at, kind: "old", i: 1 });
  assert.deepEqual(next.at(-1), { at, kind: "new" });
});
