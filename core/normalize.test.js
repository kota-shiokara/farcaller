// node --test で実行。正規化（search-ranking.md 1章）。

import assert from "node:assert/strict";
import { test } from "node:test";
import { norm } from "./normalize.js";

test("正規化: 全角・半角カナ・カタカナ→ひらがな", () => {
  assert.equal(norm("ｶﾚﾝﾀﾞｰ"), "かれんだー");
  assert.equal(norm("カレンダー"), "かれんだー");
  assert.equal(norm("ＧｉｔＨｕｂ　Ｄｏｃｓ"), "github docs");
});
