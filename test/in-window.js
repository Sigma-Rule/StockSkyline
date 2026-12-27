// Runs inside the real app window (test build only). Each line of `log` is read by window.mjs.
(async () => {
  const { invoke } = window.__TAURI__.core, log = {};
  const report = (name, v) => invoke("selftest_report", { name, text: JSON.stringify(v) });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 50) { const v = f(); if (v) return v; await wait(50); } throw new Error(`Waited too long for ${f}`); };
  const step = async (name, f) => { try { log[name] = await f(); } catch (e) { log[name] = `FAILED ${e?.message || e} ${e?.stack || ""}`; } await report("log.json", log); };
  const answer = async (yes) => { (await until(() => $(yes ? ".askbox .btn:not([data-no])" : ".askbox [data-no]"))).click(); await until(() => !$(".askbox")); };
  const type = async (text) => { (await until(() => $(".askbox input"))).value = text; $(".askbox").requestSubmit(); await until(() => !$(".askbox")); };

  await until(() => document.documentElement.dataset.ready, 60000);
  const app = window.app, lists = () => Object.keys(app.state.watchlists);
  const licences = async () => { const m = await until(() => $(".licences")?.closest("details")); m.open = true; await until(() => /MIT License/.test(m.textContent)); m.open = false; };
  await step("welcome", async () => {
    await licences(); await wait(500);
    await invoke("selftest_picture", { name: "welcome.tiff" }); await wait(300);
    const out = [document.title, $(".hello h1").textContent, !$("#splash")];
    $("[data-ok]").click(); out.push($("#modal").classList.contains("hidden"));
    $(".brand").click(); await licences(); out.push($(".hello h1").textContent);
    await invoke("selftest_picture", { name: "about.tiff" }); await wait(300);
    // The charts carry no logo, so the credit under About must be in plain sight.
    out.push($("[data-credit] a[href='https://www.tradingview.com/']").checkVisibility(), $("#wsChart a[href*='tradingview.com']") === null); app.closeModal();
    $("#settingsBtn").click(); out.push(!!$(".hello")); app.closeModal();
    return out;
  });
  // What the menu bar and the look button do.
  await step("menu", async () => {
    const press = async (id) => { await window.__TAURI__.event.emit("menu", id); await wait(150); }, out = [], look = () => document.documentElement.dataset.theme;
    for (const id of ["go-markets", "go-chart"]) { await press(id); out.push($("#rail .active").dataset.ws); }
    for (const id of ["settings", "keys", "search", "about"]) { await press(id); out.push(!$("#modal").classList.contains("hidden")); app.closeModal(); }
    await press("look"); out.push(look()); await invoke("selftest_picture", { name: "light.tiff" }); await wait(300); await press("look"); out.push(look());
    return out;
  });
  await step("maths", async () => { await report("maths.json", await (__CALC__)("/lib/", __SETS__)); return true; });
  await step("list", async () => {
    const out = [];
    await until(() => $("#wlNew"));
    $("#wlNew").click(); await answer(false); out.push(lists().length);
    $("#wlNew").click(); await type("Test list"); out.push(lists().length);
    $("#wlDel").click(); await answer(false); out.push(lists().length);
    $("#wlDel").click(); await answer(true); out.push(lists().length);
    return out;
  });
  await step("drawings", async () => {
    const d = () => app.active.drawings.items.length, out = [];
    app.active.drawings.items.push({ id: "t", type: "hline", points: [{ time: 1, price: 1 }] });
    app.saveDrawings(app.active.cfg.symbol, app.active.drawings.items);
    $('[data-act="clear"]').click(); await answer(false); out.push(d());
    $('[data-act="clear"]').click(); await answer(true); out.push(d());
    return out;
  });
  await step("own indicator", async () => {
    const { api } = await import("/js/api.js"), { BY_ID } = await import("/lib/indicators.js");
    const files = async () => (await api.customList()).map((x) => `${x.file}${x.error || ""}`);
    const { file, id } = await api.saveCustom("zz test", await api.customSource("trend-signals.js"));
    const list = await files(), known = !!BY_ID[id];
    await api.removeCustom(file);
    return [list, id, known, (await files()).length, !!BY_ID[id]];
  });
  await step("pages", async () => {
    const seen = [];
    for (const b of [...document.querySelectorAll("#rail button")].slice(0, 6)) { b.click(); await wait(600); seen.push(b.textContent.trim()); }
    $("#rail button").click();
    for (const b of document.querySelectorAll("[data-tab]")) { b.click(); await wait(120); }
    return seen;
  });
  // The first chart is the Nifty, an index. The planner must not offer shares of it.
  await step("planner", async () => {
    $('#rail [data-ws="planner"]').click();
    const said = (await until(() => $("#plOut .empty b"))).textContent;
    $("#rail button").click();
    return said;
  });
  await step("tabs", async () => [...document.querySelectorAll("[data-tab]")].map((b) => b.textContent.trim()));
  await step("refused", async () => {
    const no = (p) => p.then(() => "ALLOWED", () => "refused");
    return Promise.all([
      no(invoke("file_write", new Uint8Array([1]), { headers: { path: encodeURIComponent("../outside.txt") } })), no(invoke("file_remove", { path: "data/../../x" })),
      no(fetch("http://example.com/")), no(invoke("net_fetch", { url: "file:///etc/hosts", method: "GET", headers: [], body: null })),
      no(invoke("open_link", { url: "file:///etc/hosts" })), no(invoke("plugin:opener|open_path", { path: "/etc/hosts" })), no(invoke("plugin:dialog|open", { options: {} })),
    ]);
  });
  // Without round buttons in full screen, the side bar closes the gap it leaves for them, and opens it again after.
  await step("full screen", async () => {
    const html = document.documentElement, out = [], full = () => html.hasAttribute("data-full");
    if (html.dataset.system !== "mac") return [true, false];
    for (const act of ["full", "unfull"]) { await invoke("selftest_window", { act }); await wait(4000); out.push(full()); }
    return out;
  });
  await step("minimised", async () => {
    let n = 0;
    const id = setInterval(() => n++, 1000);
    await invoke("selftest_window", { act: "minimize" });
    await wait(1500);
    const from = n, t = Date.now();
    await wait(12000);
    const counted = n - from, seconds = (Date.now() - t) / 1000;
    clearInterval(id);
    await invoke("selftest_window", { act: "restore" });
    return { counted, seconds };
  });
  // Only noted, never a failure: a test computer abroad can be turned away by some sites.
  await step("internet", async () => {
    const out = {};
    for (const [name, url] of [["yahoo", "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d"], ["nse", "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"], ["binance", "https://data-api.binance.vision/api/v3/ping"]])
      out[name] = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(12000) }).then(async (r) => `${r.status}, ${(await r.arrayBuffer()).byteLength} bytes`, (e) => String(e.cause?.message || e));
    return out;
  });
  log.errors = window.__errs;
  log.done = true;
  await report("log.json", log);
  // The last change, then straight out.
  app.state.watchlists["Saved on the way out"] = ["NSE:TCS"];
  app.persist();
  invoke("selftest_window", { act: "close" });
})();
