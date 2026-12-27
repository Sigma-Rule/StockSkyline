// npm run test:window: builds a test copy of the app and tries it in a real window. It uses an empty
// folder of its own, so your lists aren't touched.
// With --finished the test copy is built the same way as the app people get. An `npm run build` right after
// it then has very little left to do. GitHub uses this, so it doesn't build everything twice.
import path from "node:path";
import { finished, forgetBuild, node, root, tauri } from "./shared.mjs";

const full = process.argv.includes("--finished");
if (full) forgetBuild(); // the test copy lands where the real app was, so `npm start` must not open it
const status = tauri(["build", ...(full ? [] : ["--debug"]), "--no-bundle", "--features", "selftest"], full ? { extra: finished } : {});
if (status !== 0) process.exit(status ?? 1);
const app = path.join(root, "src-tauri/target", full ? "release" : "debug", process.platform === "win32" ? "stockskyline.exe" : "stockskyline");
process.exit(node("--test", ["test/window.mjs"], { extra: { SKYLINE_TEST_APP: app } }) ?? 1);
