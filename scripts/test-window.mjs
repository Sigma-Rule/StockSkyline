// npm run test:window: builds a test copy of the app and tries it in a real window. It uses an empty
// folder of its own, so your lists aren't touched.
import { node, tauri } from "./shared.mjs";
process.exit(tauri(["build", "--debug", "--no-bundle", "--features", "selftest"]) || node("--test", ["test/window.mjs"]) || 0);
