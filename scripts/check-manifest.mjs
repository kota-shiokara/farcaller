// manifest.json が MV3 として最低限まともで、参照しているファイルが実在するかを見る。
// `npm run check` の最初の段。依存なし。
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const path = join(root, "manifest.json");

/** @type {string[]} */
const errors = [];
/** @type {any} */
let m = {};
try {
  m = JSON.parse(readFileSync(path, "utf8"));
} catch (e) {
  errors.push(`manifest.json を読めません: ${e}`);
}

if (errors.length === 0) {
  if (m.manifest_version !== 3) errors.push("manifest_version は 3 にする");
  for (const key of ["name", "version"]) if (!m[key]) errors.push(`${key} がありません`);

  /** @type {unknown[]} */
  const refs = [
    m.background?.service_worker,
    m.action?.default_popup,
    m.options_page,
    m.options_ui?.page,
    m.side_panel?.default_path,
    m.devtools_page,
    ...Object.values(m.chrome_url_overrides ?? {}),
    ...Object.values(m.icons ?? {}),
    ...Object.values(typeof m.action?.default_icon === "object" ? m.action.default_icon : {}),
    ...(m.content_scripts ?? []).flatMap((/** @type {any} */ c) => [
      ...(c.js ?? []),
      ...(c.css ?? []),
    ]),
    ...(m.web_accessible_resources ?? []).flatMap((/** @type {any} */ w) => w.resources ?? []),
  ];
  for (const ref of refs) {
    if (typeof ref !== "string" || ref.includes("*")) continue;
    const file = ref.replace(/[?#].*$/, "").replace(/^\//, "");
    if (!existsSync(join(root, file))) errors.push(`参照先がありません: ${ref}`);
  }
}

for (const e of errors) console.error(`manifest: ${e}`);
process.exit(errors.length === 0 ? 0 : 1);
