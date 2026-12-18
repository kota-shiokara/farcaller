// node --test で実行。診断ページが出す結果の整形。

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chromeVersionOf,
  commandsReport,
  flattenForTiming,
  focusReport,
  lastAccessedReport,
  summaryMarkdown,
} from "./diag-report.js";

test("診断: 計測用の平坦化はブックマークレットも数え、bookmarkId を持たせない", () => {
  const tree = [
    {
      id: "0",
      title: "",
      children: [
        {
          id: "1",
          title: "バー",
          children: [
            { id: "10", title: "A", url: "https://a.example/" },
            { id: "11", title: "JS", url: "javascript:void(0)" },
          ],
        },
      ],
    },
  ];
  assert.deepEqual(flattenForTiming(tree, [], []), [
    { kind: "bookmark", title: "A", url: "https://a.example/", folderPath: ["バー"] },
    { kind: "bookmark", title: "JS", url: "javascript:void(0)", folderPath: ["バー"] },
  ]);
});

test("診断: UA から Chrome のバージョンを読む", () => {
  assert.equal(
    chromeVersionOf(
      "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/143.0.7499.41 Safari/537.36",
    ),
    "143.0.7499.41",
  );
  assert.equal(chromeVersionOf("Mozilla/5.0 Firefox/140.0"), undefined);
});

test("診断: フォーカスの結果は、種類ごとに新しいほうから拾う", () => {
  const at = "2026-12-18T00:00:00.000Z";
  const probes = Array.from({ length: 12 }, (_, i) => ({ at, kind: "focus-probe", i }));
  const log = [
    { at, kind: "installed", n: 1 },
    ...probes,
    { at, kind: "open-launcher", via: "overlay" },
    { at, kind: "timing" },
    { at, kind: "installed", n: 2 },
  ];
  const r = focusReport(log, "none");
  assert.equal(r.currentStrategy, "none");
  assert.equal(r.probes.length, 10);
  assert.deepEqual(r.probes[0], { at, kind: "focus-probe", i: 2 });
  assert.deepEqual(r.commandLog, [{ at, kind: "open-launcher", via: "overlay" }]);
  assert.deepEqual(r.installed, [{ at, kind: "installed", n: 2 }]);
});

test("診断: lastAccessed のあるタブを新しい順に 5 件まで", () => {
  const tabs = [
    { title: "古い", lastAccessed: 1000, active: false },
    { title: "無い", active: false },
    { title: "あ".repeat(40), lastAccessed: 3000, active: true },
  ];
  assert.deepEqual(lastAccessedReport(tabs), {
    tabs: 3,
    withLastAccessed: 2,
    sample: [
      { title: "あ".repeat(30), lastAccessed: "1970-01-01T00:00:03.000Z", active: true },
      { title: "古い", lastAccessed: "1970-01-01T00:00:01.000Z", active: false },
    ],
  });
});

test("診断: 未割り当てのショートカットはそう書く", () => {
  assert.deepEqual(
    commandsReport([
      { name: "open-launcher", shortcut: "⌘T" },
      { name: "reset-pinned", shortcut: "" },
    ]),
    [
      { name: "open-launcher", shortcut: "⌘T" },
      { name: "reset-pinned", shortcut: "(未割り当て)" },
    ],
  );
});

test("診断: まとめは JSON を包んだ Markdown", () => {
  assert.equal(
    summaryMarkdown({ a: 1 }, "2026-12-18"),
    '## spike 結果（2026-12-18）\n\n```json\n{\n  "a": 1\n}\n```',
  );
});
