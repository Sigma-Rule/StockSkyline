// The scanner's sentence box: "rsi < 30 and volume > 2x and sector is bank". Read by a small parser,
// never run as code.
const FIELDS = {
  price: "p", ltp: "p", close: "p", open: "o", high: "h", low: "l", change: "chg", chg: "chg", gap: "gap", week: "r5", month: "r21", quarter: "r63", halfyear: "r126", rsi: "rsi", atr: "atr", volatility: "vol", beta: "beta", strength: "rs", rs: "rs",
  volume: "vr", turnover: "to", delivery: "dp", cap: "cap", marketcap: "cap", dma20: "s20", dma50: "s50", dma100: "s100", fromhigh: "fhi", fromlow: "flo", oi: "oic", pcr: "pcr", sector: "sec", name: "n", signal: "sig",
};
export const HELP = [["rsi < 30", "RSI under 30"], ["volume > 2x", "volume at least twice its 20-day average"], ["cap > 5000cr", "market value over ₹5,000 crore"], ["delivery > 60", "over 60% of shares delivered"], ["month > 10", "up over 10% in a month"], ["dma50 > 0", "above its 50-day average"], ["fromhigh > -5", "within 5% of the 52-week high"], ["sector is bank", "sector name contains “bank”"], ["signal is breakout", "carries that tag"]];
const UNIT = { x: 1, "%": 1, k: 1e3, l: 1e5, lakh: 1e5, lac: 1e5, cr: 1e7, crore: 1e7, m: 1e6, b: 1e9 };
export function parseQuery(text) {
  const src = String(text || "").trim().toLowerCase();
  if (!src) return () => true;
  const tokens = src.match(/\(|\)|<=|>=|!=|=|<|>|"[^"]*"|-?\d[\d,]*(?:\.\d+)?\s?(?:x|%|k|lakh|lac|l|crore|cr|m|b)?(?![a-z])|[a-z][a-z0-9&\-]*/g) || [];
  if (tokens.join("").replace(/\s/g, "") !== src.replace(/\s/g, "")) throw new Error("I couldn't read part of that. Try: rsi < 30 and volume > 2x");
  let i = 0;
  const peek = () => tokens[i], next = () => tokens[i++];
  const or = () => { let a = and(); while (peek() === "or") { next(); const l = a, r = and(); a = (x) => l(x) || r(x); } return a; };
  const and = () => { let a = term(); while (peek() && peek() !== "or" && peek() !== ")") { if (peek() === "and") next(); const l = a, r = term(); a = (x) => l(x) && r(x); } return a; };
  const term = () => {
    if (peek() === "not") { next(); const t = term(); return (x) => !t(x); }
    if (peek() === "(") { next(); const t = or(); if (next() !== ")") throw new Error("A bracket isn't closed"); return t; }
    const word = next(), f = Object.hasOwn(FIELDS, word) ? FIELDS[word] : null;
    if (!f) throw new Error(word ? `I don't know “${word}”. Words you can use: ${Object.keys(FIELDS).slice(0, 14).join(", ")}…` : "Something is missing at the end");
    const op = next();
    if (["sec", "n", "sig"].includes(f)) {
      if (!["is", "=", "has"].includes(op)) throw new Error(`Write “${word} is …”`);
      const words = [];
      while (peek() && !["and", "or", ")", "not"].includes(peek())) words.push(next().replace(/"/g, ""));
      const want = words.join(" ");
      if (!want) throw new Error(`${word} is what?`);
      return (x) => (f === "sig" ? (x.sig || []).some((s) => s.includes(want.replace(/ /g, "-"))) : String(x[f] || "").toLowerCase().includes(want));
    }
    if (!["<", ">", "<=", ">=", "=", "!="].includes(op)) throw new Error(`After “${word}” I need <, > or =`);
    const raw = next(), m = /^(-?[\d,.]+)\s?([a-z%]*)$/.exec(raw || "");
    if (!m) throw new Error(`After “${word} ${op}” I need a number`);
    const v = Number(m[1].replace(/,/g, "")) * (UNIT[m[2]] ?? 1);
    return (x) => { const a = x[f]; if (!Number.isFinite(a)) return false; return op === "<" ? a < v : op === ">" ? a > v : op === "<=" ? a <= v : op === ">=" ? a >= v : op === "=" ? a === v : a !== v; };
  };
  const t = or();
  if (i < tokens.length) throw new Error(`I didn't expect “${peek()}” there`);
  return t;
}
export const PRESETS = [
  { id: "breakout", name: "Breakouts", about: "Closed above the highest price of the last 20 days on at least 1.5× normal volume", q: "signal is breakout and volume > 1.5x and turnover > 5cr", sort: "vr" },
  { id: "high52", name: "52-week highs", about: "Touched the highest price in a year", q: "signal is high52 and turnover > 1cr", sort: "rs" },
  { id: "low52", name: "52-week lows", about: "Touched the lowest price in a year", q: "signal is low52 and turnover > 1cr", sort: "to" },
  { id: "delivery", name: "Quiet buying", about: "Far more shares than usual were bought to keep, not to flip the same day", q: "signal is delivery and turnover > 5cr", sort: "dp" },
  { id: "volume", name: "Volume shocks", about: "Traded at least 3× its normal volume", q: "volume > 3x and turnover > 5cr", sort: "vr" },
  { id: "leaders", name: "Strong leaders", about: "Top 10% by 1, 3 and 6-month return, and above the 50-day average", q: "strength > 90 and dma50 > 0 and turnover > 10cr", sort: "rs" },
  { id: "pullback", name: "Dips in strong shares", about: "Strong over six months, but near the 20-day average with a cooled-off RSI", q: "strength > 75 and dma100 > 0 and dma20 < 2 and rsi < 50 and turnover > 10cr", sort: "rs" },
  { id: "oversold", name: "Oversold", about: "RSI under 30: fallen fast. It can keep falling", q: "rsi < 30 and turnover > 5cr", sort: "rsi", dir: 1 },
  { id: "squeeze", name: "Tight range", about: "Narrowest day in seven: often comes before a bigger move, in either direction", q: "signal is squeeze and turnover > 10cr", sort: "to" },
  { id: "longs", name: "Futures: new buyers", about: "Price up and futures open interest up: traders added long bets", q: "change > 0.5 and oi > 3", sort: "oic" },
  { id: "shorts", name: "Futures: new sellers", about: "Price down and futures open interest up: traders added short bets", q: "change < -0.5 and oi > 3", sort: "oic" },
  { id: "gapup", name: "Gap ups", about: "Opened at least 2% above the last close", q: "gap >= 2 and turnover > 5cr", sort: "gap" },
];
