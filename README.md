# StockSkyline

A free desktop app for studying the Indian and US stock markets, for Mac, Windows and Linux. It has charts, a daily market page, a scanner for every NSE and BSE share, option chains, portfolio risk and a trade planner.

No account, no adverts, no subscription. Your lists stay on your computer. The app can't place orders.

## Start it

You need two free tools, once:

1. [Node.js](https://nodejs.org) 22 or newer.
2. [Rust](https://rustup.rs). On a Mac it also needs Apple's Command Line Tools (`xcode-select --install`), on Windows Microsoft's [C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), and on Ubuntu or Debian these packages:

```bash
sudo apt install build-essential libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev libssl-dev patchelf
```

Then, in this folder:

```bash
npm start
```

It works out which system you're on, builds the app and opens it in its own window. The first time takes a few minutes. After that it opens straight away, and builds again only when the code has changed.

## Make the installers

```bash
npm run build
```

Each system makes its own kind of file, in `src-tauri/target/release/bundle/`:

| Made on | You get |
|---|---|
| Mac (Apple silicon, macOS 14 or newer) | `.dmg` |
| Windows | `.exe` |
| Linux | `.deb`, `.rpm` and `.AppImage` |

**No Windows or Linux computer? GitHub can make those files.** [`build.yml`](.github/workflows/build.yml) tests the app on GitHub's own Windows and Linux computers and makes the files there. It never starts by itself:

1. Open the **Actions** tab, click **Build StockSkyline**, then **Run workflow**.
2. When it's done, open that run. The files are at the bottom of the page, for 14 days.
3. To offer them for download, open **Releases**, then **Draft a new release**, type a new tag such as `v1.0.0` and publish it. GitHub makes the Windows and Linux files and adds them to that release. Add the Mac `.dmg` from your own Mac. The version shown in the app is the one in `package.json`.

A private project gets a limited amount of free build time each month. A public one has no limit. GitHub's Macs use that time up about ten times as fast as Linux, which is why the `.dmg` isn't made there.

## Before you give it to other people

- Yahoo, NSE, BSE and the others have their own rules about using and passing on their prices. The app fetches them on each person's own computer, for that person's own study. That is not the same as having the companies' permission.
- The app isn't signed with a paid developer account, so each system warns the first time. On a Mac: System Settings, Privacy & Security, Open Anyway. On Windows: More info, Run anyway.
- Keep `LICENSE`, `NOTICE` and the credits in the About window. The licences ask for them. In particular, the chart engine is TradingView's free one, and its licence asks for its notice and a link to TradingView somewhere people can see them.
- Don't use TradingView's name or logo to promote the app. They are its trademarks.

## The six pages

The bar on the left switches between them, and so do Alt+1 to Alt+6. Ctrl+K (Cmd+K on a Mac) finds any share, page or command: `reliance 15m` opens that chart on that timeframe.

| Page | What it does |
|---|---|
| Charts | 15 chart types, any timeframe, up to 16 charts at once, 89 indicators, 13 drawing tools, bar replay, alerts and a strategy tester. The **Details** tab shows a share's range, returns, delivery, signals and exchange events |
| Markets | A short daily brief, the main indices, how many shares rose and fell, what foreign and Indian funds hold in index futures, sectors, biggest movers, a heatmap, sector rotation, company events and big deals |
| Scanner | Every NSE and BSE share. Pick a ready-made scan or write one: `rsi < 30 and dma50 > 0 and turnover > 10cr`. Save scans, turn the results into a watchlist, or download them |
| Options | Chain, open interest, volatility and max pain for NSE index and share options, plus a strategy builder with a payoff chart |
| Portfolio | Add holdings by hand or from a broker's CSV file. Shows value, the size of a bad day, stress tests, where the risk comes from and which holdings move together |
| Planner | How many shares to buy for the loss you'll accept, with Indian charges counted. The charges are estimates you can edit |

Alerts are checked every 15 seconds while the app is open. When it's closed, they stop.

## Where the prices come from

| Market | Source | How fresh |
|---|---|---|
| Indian shares and indices | Yahoo for prices and long history; the exchanges' own daily files for the scanner, options and Markets page; your own Upstox account if you connect one | Yahoo's NSE prices move during the day, BSE prices can be late. Without Upstox, the scanner and Markets page follow the 400 or so busiest NSE shares during the day; the rest, and all option prices, are from the last close |
| US shares and ETFs | Yahoo, then Nasdaq's public pages | During the day |
| Crypto | Binance, then Coinbase and Kraken | Live |
| Currencies | Yahoo, then Kraken | During the day |
| Index futures (type `NQ` or `ES`) | Yahoo | About 10 minutes late |
| World indices and shares (type `YAHOO:^FTSE`) | Yahoo | Varies |
| Deriv's synthetic indices (type `R_75`) | Deriv | Live |
| Russian shares (type `SBER.ME`) | Moscow Exchange | About 15 minutes late |
| Economic calendar | Forex Factory | This week only |

All of these are free and none needs an account. They can be late, be wrong or stop working. The first time it opens, the app downloads about 130 days of exchange files (roughly 20 MB). After that it fetches only new days.

### Upstox (optional, free)

A free Upstox account adds the five best buyers and sellers, live option chains, whole-market updates and minute charts back to 2022. Click the market status at the top right and follow the steps. It uses a read-only token that lasts a year and can't place orders. It is saved on your computer and sent only to Upstox. **Disconnect** in the same window removes it.

### Your own data key (optional)

If you have a key from Alpaca, Polygon or OANDA, charts can use it first and the free sources after it. Close the app, put this in `data/feeds.json` inside the app's own folder (below), leave out what you don't use, and open the app again:

```json
{
  "alpaca": { "keyId": "PK...", "secretKey": "...", "feed": "iex" },
  "polygon": { "apiKey": "..." },
  "oanda": { "token": "...", "account": "practice" }
}
```

Each key goes only to its own provider. `"account"` is `"practice"` for a demo account's token and `"live"` for a real one's.

## Where your lists are kept

| System | Folder |
|---|---|
| Mac | `~/Library/Application Support/com.stockskyline.desktop` |
| Windows | `%APPDATA%\com.stockskyline.desktop` |
| Linux | `~/.local/share/com.stockskyline.desktop` |

`data` holds your watchlists, drawings, alerts and holdings. `custom` holds your own indicators. To move to another computer, copy both.

## Your own indicators, data and strategies

- **Indicators.** Each one is a small JavaScript file. [`docs/custom-indicators.md`](docs/custom-indicators.md) explains the format. Write one in the Indicator editor tab; three examples come with the app.
- **Bars from a CSV file.** Strategy tester, **Import bars**. Columns `time, open, high, low, close, volume`, one symbol per file. Exports from Alpaca, TradingView and MetaTrader read as they are. The file charts as `CSV:NAME`, on its own timeframe and any longer one.
- **A signal from a CSV file.** Strategy tester, **Import signal**. Columns `time, position`, where position is `1` (long), `0` (flat) or `-1` (short), held from that bar's close and filled at the next bar's open. Open the bars it was made on first.
- **Strategies.** Build rules in the tester, or press **Edit as JSON**:

```json
{
  "indicators": { "fast": { "id": "ema", "params": { "length": 9 } }, "slow": { "id": "ema", "params": { "length": 21 } } },
  "entryLong": [{ "left": "fast", "op": "crossesAbove", "right": "slow" }],
  "exitLong": [{ "left": "fast", "op": "crossesBelow", "right": "slow" }],
  "stopLossPct": 5, "feePct": 0.1, "slippagePct": 0.05
}
```

All entry conditions must be true. So must all exit conditions, unless `"exitMatch"` is `"any"`. The comparisons are `>`, `<`, `>=`, `<=`, `crossesAbove`, `crossesBelow` and `crosses`. Each side is a number, a price (`close`, `high`, `hl2` and so on), an indicator, or one of its outputs, such as `macd.signal`. Signals are read at a bar's close and filled at the next bar's open. The top of [`app/lib/backtest.js`](app/lib/backtest.js) lists every setting.

A backtest shows how rules did on past prices. It doesn't tell you whether the result was luck.

## The code

| Folder | What's in it |
|---|---|
| `app/js`, `app/css`, `app/index.html` | What you see |
| `app/engine` | Fetches and keeps prices, runs alerts. `api.js` is its only door to the screens |
| `app/lib` | The maths: indicators, backtests, options, risk. No screens, no internet |
| `app/bridge` | Connects the two above to the desktop window |
| `src-tauri` | The small Rust part: the window, the internet, saving files, keeping time |
| `scripts` | `npm start`, `npm run build` and the logo |
| `test` | The tests |

| Command | What it does |
|---|---|
| `npm start` | Builds the app if needed and opens it |
| `npm run build` | Makes this system's installer |
| `npm test` | The tests that need no internet, a few seconds |
| `npm run test:window` | Builds a test copy and tries it in a real window |
| `npm run test:live` | Asks the real price sources |
| `npm run icons`, then `npm run installer-art` (on a Mac) | After changing the logo in `scripts/logo/draw.mjs` |
| `npm run licences` | After adding or updating a Rust package |

## Licence and credits

MIT, see [`LICENSE`](LICENSE). StockSkyline is based on Quant Terminal by Lewis Jackson (MIT). Charts are drawn by TradingView's open-source [Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0). StockSkyline isn't affiliated with or endorsed by TradingView, NSE, BSE or any of the price sources. See [`NOTICE`](NOTICE).

Nothing here is financial advice.
