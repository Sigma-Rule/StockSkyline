# Building StockSkyline

- [What you need](#what-you-need)
- [Run it](#run-it)
- [Make the installer](#make-the-installer)
- [Make the Windows and Linux files on GitHub](#make-the-windows-and-linux-files-on-github)
- [Commands](#commands)
- [The code](#the-code)
- [Before you share your own version](#before-you-share-your-own-version)

## What you need

Two free tools, once:

1. [Node.js](https://nodejs.org) 22 or newer.
2. [Rust](https://rustup.rs), plus your system's own building tools:

| System | Also needs |
|---|---|
| Mac | Apple's Command Line Tools: `xcode-select --install` |
| Windows | Microsoft's [C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) |
| Ubuntu, Debian | `sudo apt install build-essential libwebkit2gtk-4.1-dev librsvg2-dev libxdo-dev libssl-dev` |

## Run it

```bash
npm start
```

It works out which system you're on, builds the app and opens it in its own window. The first time takes a few minutes. After that it opens straight away, and builds again only when the code has changed.

## Make the installer

```bash
npm run build
```

Each system makes its own kind of file, in `src-tauri/target/release/bundle/`:

| Made on | You get |
|---|---|
| Mac (Apple chip, macOS 14 or newer) | `.dmg` |
| Windows | `.exe` |
| Linux | `.deb` and `.rpm` |

There is no AppImage. It would have to carry a whole web browser engine inside, which makes it over 80 MB instead of 4 MB.

## Make the Windows and Linux files on GitHub

No Windows or Linux computer? [`build.yml`](../.github/workflows/build.yml) makes those files on GitHub's computers. It never starts by itself:

1. For a new version, raise `version` in `package.json` and upload that change. Otherwise the current release's files are replaced.
2. Open the **Actions** tab, click **Build StockSkyline**, then **Run workflow**.
3. When it's done, the files are on the **Releases** page, on the right side of the project's front page. Only the newest release is kept; older ones are deleted.
4. Make the `.dmg` on a Mac and add it to the same release with **Edit**.

A private project gets a limited amount of free build time each month. A public one has no limit. GitHub's Macs use that time up about ten times as fast as Linux, which is why the `.dmg` isn't made there.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Builds the app if needed and opens it |
| `npm run build` | Makes this system's installer |
| `npm test` | Checks the code without the internet, in a few seconds |
| `npm run test:window` | Builds a test copy and tries it in a real window |
| `npm run test:live` | Asks the real price sources |
| `npm run icons`, then `npm run installer-art` (on a Mac) | After changing the logo in `scripts/logo/draw.mjs` |
| `npm run licences` | After adding or updating a Rust package |

The checks only run when you type these commands, never on GitHub.

## The code

| Folder | What's in it |
|---|---|
| `app/js`, `app/css`, `app/index.html` | What you see |
| `app/engine` | Fetches and keeps prices, runs alerts. `api.js` is its only door to the screens |
| `app/lib` | The maths: indicators, backtests, options, risk. No screens, no internet |
| `app/bridge` | Connects the two above to the desktop window |
| `src-tauri` | The small Rust part: the window, the internet, saving files, keeping time |
| `scripts` | `npm start`, `npm run build` and the logo |
| `test` | The checks |

## Before you share your own version

- Keep `LICENSE`, `NOTICE` and the credits in the About window. The licences ask for them. In particular, the chart engine is TradingView's free one, and its licence asks for its notice and a link to TradingView somewhere people can see them.
- Don't use TradingView's name or logo to promote the app. They are its trademarks.
- Yahoo, NSE, BSE and the others have their own rules about using and passing on their prices. The app fetches them on each person's own computer, for that person's own study. That is not the same as having the companies' permission.
