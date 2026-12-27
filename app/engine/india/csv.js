// CSV as the exchanges write it: quoted fields, padded cells, stray spaces in the header.
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    cell = "";
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

// Rows as objects keyed by the header line. `headerAt` finds the header when a file opens with notes.
export function csvObjects(text, headerAt = 0) {
  const rows = parseCsv(text);
  const at = typeof headerAt === "function" ? rows.findIndex(headerAt) : headerAt;
  if (at < 0 || !rows[at]) return [];
  const head = rows[at];
  return rows.slice(at + 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

// "1,234.50" -> 1234.5; "-" and blanks -> null.
export function num(v) {
  if (v == null) return null;
  const s = String(v).replace(/,/g, "").trim();
  if (!s || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
