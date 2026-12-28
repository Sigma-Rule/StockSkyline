# Helping with StockSkyline

Bug reports, ideas and code are all welcome.

## Report a bug or suggest something

Open an [issue](https://github.com/Sigma-Rule/StockSkyline/issues). Issues are public, so leave out your holdings, access tokens and data keys, and check your screenshots for them too.

Found a security problem? Don't open an issue. Follow [SECURITY.md](SECURITY.md).

## Change the code

1. For anything bigger than a small fix, open an issue first, so you don't spend time on something that won't be added.
2. Fork the project and get it running with [Building StockSkyline](docs/building.md).
3. Make one change per pull request, and say what it does and how you tried it. Add a picture if it changes how something looks.
4. Run `npm test` before you send it. It takes a few seconds and doesn't need the internet. The checks don't run on GitHub.

Please leave `version` in `package.json` alone. Changing it makes a new release.

## What won't be added

- Placing orders, or paper trading. StockSkyline is for studying the market.
- Adverts, tracking, or anything that needs an account.
- Prices or company data saved into this project. The app fetches them on each person's own computer. Small samples for the tests are fine.
- Code you don't have the right to share, including scripts copied from TradingView.

## Licence

By sending a change, you agree to share it under this project's [MIT licence](LICENSE).
