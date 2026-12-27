// What the tests share: example prices to use instead of the internet, and a way to run an indicator's code.
import { readFileSync } from "node:fs";
import { settings } from "../app/engine/settings.js";

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
settings.codeUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
/** No internet from here on: every price comes from the example files. */
export function offline() {
  settings.offline = true;
  settings.examples = { bars: fixture("btc-1d"), crypto: fixture("screener-crypto"), us: fixture("screener-us") };
}
