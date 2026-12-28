<div align="center">

<img src="docs/images/logo.png" width="96" alt="StockSkyline logo">

# StockSkyline

**Indian and US markets, in one small desktop app.**

Charts, a scanner for every NSE and BSE share, option chains, portfolio risk and a trade planner.<br>
Free, with no account and no adverts.

![Works on Windows, Mac and Linux](https://img.shields.io/badge/works%20on-Windows%20%7C%20Mac%20%7C%20Linux-2962ff)
![MIT licence](https://img.shields.io/badge/licence-MIT-089981)
![Download size under 4 MB](https://img.shields.io/badge/download-under%204%20MB-f7a600)

[**Download**](https://github.com/Sigma-Rule/StockSkyline/releases/latest) · [User guide](docs/user-guide.md) · [Build it yourself](docs/building.md)

<img src="docs/images/charts.png" alt="The Charts page: a daily Nifty 50 chart with a moving average, RSI and a watchlist">

</div>

## Download

Get the file for your computer from the [**latest release**](https://github.com/Sigma-Rule/StockSkyline/releases/latest).

| Your computer | File | Size |
|---|---|---|
| Windows 10 or 11 | `.exe` | 2.4 MB |
| Mac with an Apple chip, macOS 14 or newer | `.dmg` | 2.9 MB |
| Ubuntu 24.04 or newer, Debian 13, Linux Mint 22 | `.deb` | 3.8 MB |
| Fedora 40 or newer | `.rpm` | 3.8 MB |

The first time you open it, your computer shows a warning, because the app isn't signed with a paid developer account:

- **Windows:** click **More info**, then **Run anyway**.
- **Mac:** open **System Settings**, **Privacy & Security**, then click **Open Anyway**.

## What it does

| Page | What you can do there |
|---|---|
| **Charts** | 15 chart types, any timeframe, up to 16 charts at once, 89 indicators, 13 drawing tools, bar replay, price alerts and a strategy tester |
| **Markets** | Read a short daily brief, then see sectors, the biggest movers, a heatmap, company events, big deals and what foreign and Indian funds hold in index futures |
| **Scanner** | Search every NSE and BSE share with a ready-made scan, or write your own: `rsi < 30 and dma50 > 0 and turnover > 10cr` |
| **Options** | See the chain, open interest, volatility and max pain for NSE indices and shares, and draw the payoff of a strategy |
| **Portfolio** | Add holdings by hand or from a broker's CSV file, and see how much a bad day could cost and where the risk comes from |
| **Planner** | Work out how many shares fit the loss you'll accept, with Indian charges counted |

<table>
  <tr>
    <td width="50%"><img src="docs/images/markets.png" alt="The Markets page: a daily brief, the main indices and how many shares rose or fell"></td>
    <td width="50%"><img src="docs/images/scanner.png" alt="The Scanner page: every NSE share with price, volume, delivery and signals"></td>
  </tr>
  <tr>
    <td align="center">Markets</td>
    <td align="center">Scanner</td>
  </tr>
</table>

<img src="docs/images/options.png" alt="The Options page: the Nifty 50 option chain with open interest, volatility and delta">

## Good to know

- **It can't place orders.** StockSkyline is for studying the market. It never trades.
- **Your lists stay with you.** Watchlists, drawings, alerts and holdings are saved only on your computer.
- **Prices can be late or wrong.** They come from free public sources such as Yahoo Finance, NSE, BSE, Nasdaq and Binance. The [user guide](docs/user-guide.md#where-the-prices-come-from) shows how fresh each one is.
- **Alerts need the app open.** They stop when you close it.

## Build it yourself

You need [Node.js](https://nodejs.org) 22 or newer and [Rust](https://rustup.rs). Then, in this folder:

```bash
npm start
```

It works out which system you're on, builds the app and opens it. [Building StockSkyline](docs/building.md) explains the rest: what each system needs, making the installers, and how the code is laid out.

## Guides

| Guide | What's in it |
|---|---|
| [User guide](docs/user-guide.md) | Price sources, connecting Upstox, your own data, testing a strategy, where your lists are kept |
| [Custom indicators](docs/custom-indicators.md) | Writing your own indicator |
| [Building](docs/building.md) | Running from the code, making the installers, the code layout |

## Help out

Found a bug or have an idea? Open an [issue](https://github.com/Sigma-Rule/StockSkyline/issues). To change the code, read [Helping with StockSkyline](CONTRIBUTING.md) first. For a security problem, follow [SECURITY.md](SECURITY.md) instead of posting it publicly.

## Disclaimer

StockSkyline is for personal study and education. Nothing in it is financial advice or a recommendation to buy or sell. Each price source has its own terms, and using this app doesn't give you permission to pass its prices on.

StockSkyline is an independent project. It isn't affiliated with or endorsed by TradingView, NSE, BSE, Yahoo or any other price source.

## Licence

[MIT](LICENSE). Third-party notices are in [NOTICE](NOTICE).
