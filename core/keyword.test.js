// node --test で実行。サイト内検索のキーワード。

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSearchUrl, DEFAULT_KEYWORDS, findKeyword } from "./keyword.js";

test("キーワード: 完全一致のときだけ", () => {
  assert.equal(findKeyword("yt", DEFAULT_KEYWORDS)?.name, "YouTube");
  assert.equal(findKeyword("y", DEFAULT_KEYWORDS), null);
  assert.equal(findKeyword("yt 猫", DEFAULT_KEYWORDS), null);
  const yt = DEFAULT_KEYWORDS[1];
  assert.ok(yt.kind === "search");
  assert.equal(
    buildSearchUrl(yt, "猫 動画"),
    "https://www.youtube.com/results?search_query=%E7%8C%AB%20%E5%8B%95%E7%94%BB",
  );
  assert.throws(() => buildSearchUrl({ urlTemplate: "javascript:alert(%s)" }, "x"));
});
