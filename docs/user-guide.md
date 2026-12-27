# User guide

- [Finding your way around](#finding-your-way-around)
- [Where the prices come from](#where-the-prices-come-from)
- [Connect Upstox (optional, free)](#connect-upstox-optional-free)
- [Use your own data key (optional)](#use-your-own-data-key-optional)
- [Where your lists are kept](#where-your-lists-are-kept)
- [Bring in your own data](#bring-in-your-own-data)
- [Test a strategy](#test-a-strategy)

## Finding your way around

The bar on the left switches between the six pages, and so do Alt+1 to Alt+6.

Ctrl+K (Cmd+K on a Mac) finds any share, page or command. For example, `reliance 15m` opens that chart on that timeframe.

Alerts are checked every 15 seconds while the app is open. When it's closed, they stop.

You can write your own scan on the Scanner page, for example `rsi < 30 and dma50 > 0 and turnover > 10cr`. Scans can be saved, turned into a watchlist or downloaded.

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

All of these are free and none needs an account. They can be late, be wrong or stop working.

The first time it opens, the app downloads about 130 days of exchange files (roughly 20 MB). After that it fetches only new days.

## Connect Upstox (optional, free)

A free Upstox account adds the five best buyers and sellers, live option chains, whole-market updates and minute charts back to 2022.

Click the market status at the top right and follow the steps. It uses a read-only token that lasts a year and can't place orders. It is saved on your computer and sent only to Upstox. **Disconnect** in the same window removes it.

## Use your own data key (optional)

If you have a key from Alpaca, Polygon or OANDA, charts can use it first and the free sources after it.

Close the app, put this in `data/feeds.json` inside the app's own folder ([below](#where-your-lists-are-kept)), leave out what you don't use, and open the app again:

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

## Bring in your own data

- **Indicators.** Each one is a small JavaScript file. Write one in the Indicator editor tab; three examples come with the app. [Custom indicators](custom-indicators.md) explains the format.
- **Bars from a CSV file.** Strategy tester, **Import bars**. Columns `time, open, high, low, close, volume`, one symbol per file. Exports from Alpaca, TradingView and MetaTrader read as they are. The file charts as `CSV:NAME`, on its own timeframe and any longer one.
- **A signal from a CSV file.** Strategy tester, **Import signal**. Columns `time, position`, where position is `1` (long), `0` (flat) or `-1` (short), held from that bar's close and filled at the next bar's open. Open the bars it was made on first.

## Test a strategy

Build rules in the Strategy tester, or press **Edit as JSON**:

```json
{
  "indicators": { "fast": { "id": "ema", "params": { "length": 9 } }, "slow": { "id": "ema", "params": { "length": 21 } } },
  "entryLong": [{ "left": "fast", "op": "crossesAbove", "right": "slow" }],
  "exitLong": [{ "left": "fast", "op": "crossesBelow", "right": "slow" }],
  "stopLossPct": 5, "feePct": 0.1, "slippagePct": 0.05
}
```

All entry conditions must be true. So must all exit conditions, unless `"exitMatch"` is `"any"`. The comparisons are `>`, `<`, `>=`, `<=`, `crossesAbove`, `crossesBelow` and `crosses`.

Each side is a number, a price (`close`, `high`, `hl2` and so on), an indicator, or one of its outputs, such as `macd.signal`. Signals are read at a bar's close and filled at the next bar's open. The top of [`app/lib/backtest.js`](../app/lib/backtest.js) lists every setting.

A backtest shows how rules did on past prices. It doesn't tell you whether the result was luck.
