import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, "../../..");
export const appRoot = path.join(repo, "apps/desktop");
/** 运行期临时目录（截图、夹具）：可用 FT_E2E_DIR 覆盖，默认仓库内 .e2e-tmp（已 gitignore） */
export const work = process.env.FT_E2E_DIR ? path.resolve(process.env.FT_E2E_DIR) : path.join(repo, ".e2e-tmp");
export const shots = process.env.FT_E2E_SHOTS ? path.resolve(process.env.FT_E2E_SHOTS) : path.join(work, "shots");
export const fixtures = path.join(work, "fixtures");
export const userData = path.join(appRoot, ".userdata");

fs.mkdirSync(shots, { recursive: true });
fs.mkdirSync(fixtures, { recursive: true });
