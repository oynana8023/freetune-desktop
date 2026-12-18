import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* 端到端冒烟：默认跑全量（p1 → p1b → p2 → p3 → p4）；可传脚本名只跑子集，例如 `npm run e2e -- p4-smoke.mjs`
   - 需要先 `npm run build`（electron-vite 产物在 apps/desktop/out）
   - 截图 / 夹具落在 .e2e-tmp（可用 FT_E2E_DIR / FT_E2E_SHOTS 覆盖）
   - 依赖第三方公开接口的用例（p1/p2/p3 与 p4 的在线缓存段）在断网时会失败或跳过 */

const here = path.dirname(fileURLToPath(import.meta.url));
const all = ["p1-smoke.mjs", "p1b-smoke.mjs", "p2-smoke.mjs", "p3-smoke.mjs", "p4-smoke.mjs", "p5-v04-p1.mjs", "p5-v04-p2.mjs", "p5-v04-p3.mjs", "p5-v04-p4.mjs", "p5-v041.mjs", "p5-v042.mjs", "p5-v043.mjs", "p5-v044.mjs", "p5-v045.mjs", "p5-v046.mjs", "p5-v047.mjs", "p5-v0410.mjs", "p5-v0413.mjs"];
const picked = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const list = picked.length ? picked : all;

const failed = [];
for (const name of list) {
  const script = path.isAbsolute(name) ? name : path.join(here, name);
  console.log(`\n===== e2e ${path.basename(script)} =====`);
  const started = Date.now();
  const r = spawnSync(process.execPath, [script], { stdio: "inherit", env: process.env });
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  if (r.status !== 0) {
    failed.push(`${path.basename(script)} (exit ${r.status ?? r.signal}, ${sec}s)`);
    console.log(`----- e2e ${path.basename(script)} FAILED in ${sec}s`);
  } else {
    console.log(`----- e2e ${path.basename(script)} passed in ${sec}s`);
  }
}

console.log(`\n===== e2e summary: ${list.length - failed.length}/${list.length} passed =====`);
if (failed.length) {
  for (const f of failed) console.log("  FAILED:", f);
  process.exitCode = 1;
}
