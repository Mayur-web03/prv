import products from "../data/product";
import { isSupportedUnit, normUnit } from "./units";

// Includes words we don't offer as units (set, pair, dozen) so they are still
// recognised; they are mapped to Pcs and flagged for the dealer to check.
const UNIT_RE =
  "wholesale\\s+packs?|wholesale|pieces|piece|pcs|pc|nos|no|units|unit|boxes|box|cartons|carton|ctn|packs|pack|sets|set|pairs|pair|dozen|doz";
const NUM = "(\\d+(?:\\.\\d+)?)";

// "20 pcs angle valve", "2 cartons of taps"
const LEAD_UNIT = new RegExp(`^${NUM}\\s*(?:x\\s+|×\\s*)?(${UNIT_RE})\\b\\.?\\s*(?:of\\s+)?(.+)$`, "i");
// "5 x tap", "5x tap"
const LEAD_X = new RegExp(`^${NUM}\\s*(?:x\\s+|×\\s*)(.+)$`, "i");
// "angle valve 20 pcs", "angle valve - 20", "health faucet x 10"
const TRAIL = new RegExp(`^(.+?)(\\s+[x×]\\s*|\\s*[-:–@]\\s*|\\s+)${NUM}\\s*(?:(${UNIT_RE})\\b\\.?)?\\s*$`, "i");
// "20 angle valve" (bare number first; not a size like 15mm)
const LEAD_BARE = new RegExp(`^${NUM}\\s+(?!(?:mm|cm|inch|inches|in|ft)\\b)(.+)$`, "i");
const UNIT_ONLY = new RegExp(`^(?:${UNIT_RE})$`, "i");

// Speech has no line breaks. Split after "<number> <unit>" when more words follow,
// so "angle valve 20 pcs health faucet 10 pcs" becomes two lines.
const SPLIT_AFTER = new RegExp(`(\\d+(?:\\.\\d+)?\\s*(?:${UNIT_RE})\\b(?!\\s+packs?\\b))\\s*(?:,|and|then|aur)?\\s+(?=\\p{L})`, "giu");
export const formatDictation = (text) => String(text || "").trim().replace(SPLIT_AFTER, "$1\n");

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `r_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const FRACTIONS = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅛": "1/8", "⅜": "3/8" };

// Makes sizes uniform before parsing: 1/2", ½, 1/2 inch, 1/2”, 1/2"20pcs all become 1/2" followed by a space.
export function normalizeLine(line) {
  return String(line)
    .replace(/(\d)([½¼¾⅛⅜])/g, "$1 $2")
    .replace(/[½¼¾⅛⅜]/g, (c) => FRACTIONS[c])
    .replace(/(\d)\s*(?:″|”|“|''|’’)/g, '$1"')
    .replace(/(\d\/\d+)\s*['’](?!')/g, '$1"')   // 1/2' -> 1/2"
    .replace(/(\d+\/\d+)\s*in\b\.?/gi, '$1"')   // 1/2 in -> 1/2"
    .replace(/(\d+(?:\/\d+)?)\s*(?:inches|inch)\b\.?/gi, '$1"')
    .replace(/"(?=\d)/g, '" ')
    .replace(/\b(pes|pcz)\b/gi, "pcs"); // common handwriting misreads
}

// Inch sizes like 1/2", 3/4", 1 1/2", 1.5". Pulled out of the name and put in the note.
const SIZE_RE = /(?<![\d/.])((?:\d\s+)?\d+\/\d+|\d+(?:\.\d+)?)\s*"/g;

export function extractSizes(line) {
  const sizes = [];
  const rest = line.replace(SIZE_RE, (_, s) => {
    const size = `${s.replace(/\s+/g, " ")}"`;
    if (!sizes.includes(size)) sizes.push(size);
    return " ";
  });
  return { sizes, rest: rest.replace(/\s+/g, " ").trim() };
}

const clean = (s) => String(s || "").replace(/^[\s\-–:•*.]+|[\s\-–:,]+$/g, "").replace(/\s+/g, " ");

const tokens = (s) =>
  String(s).toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);

// Suggestion only. The dealer confirms or changes it.
export function suggestMatch(name) {
  const a = tokens(name);
  if (!a.length) return "";
  let best = { score: 0, name: "" };
  for (const p of products) {
    const b = tokens(p.name);
    if (!b.length) continue;
    const common = a.filter((t) => b.includes(t)).length;
    const score = common / Math.max(a.length, b.length);
    if (score > best.score) best = { score, name: p.name };
  }
  return best.score >= 0.6 ? best.name : "";
}

export function newRow(p = {}) {
  return {
    id: uid(),
    sourceText: "",
    name: "",
    matchName: "",
    sku: "",
    quantity: "",
    unit: "pcs",
    note: "",
    confidence: 1,
    needsReview: false,
    confirmed: false,
    source: "manual",
    ...p,
  };
}

function build(name, qty, unit, conf) {
  const q = qty === "" ? "" : Number(qty);
  let c = conf;
  let note = "";
  const raw = String(unit || "").trim();
  // Unit we don't offer (set / pair / dozen): keep what they wrote in the note and flag it.
  if (raw && !isSupportedUnit(raw)) {
    note = `Dealer wrote: ${raw}`;
    c = Math.min(c, 0.5);
  }
  // Odd quantities are exactly what OCR/typing/speech gets wrong, so never trust them.
  if (q !== "" && (!Number.isInteger(q) || q <= 0 || q > 5000)) c = Math.min(c, 0.5);
  return { name: clean(name), quantity: q, unit: normUnit(raw), note, confidence: c };
}

function parseLine(line) {
  let m;
  if ((m = line.match(LEAD_UNIT))) return build(m[3], m[1], m[2], 0.92);
  if ((m = line.match(LEAD_X))) return build(m[2], m[1], "", 0.88);
  if ((m = line.match(TRAIL))) {
    const explicitSep = m[2].trim() !== "";
    const conf = m[4] ? 0.92 : explicitSep ? 0.85 : 0.65;
    return build(m[1], m[3], m[4] || "", conf);
  }
  if ((m = line.match(LEAD_BARE)) && !UNIT_ONLY.test(clean(m[2]))) return build(m[2], m[1], "", 0.6);
  return build(line, "", "", 0.3); // no quantity found: keep the text, flag it
}

export function parseOrderText(text) {
  return String(text || "")
    .split(/[\n;,]+/)
    .map((l) => l.replace(/^\s*(?:[-•*]+|\d{1,2}[.)])\s+/, "").trim())
    .filter(Boolean)
    .map((raw) => {
      const line = normalizeLine(raw);
      const { sizes, rest } = extractSizes(line);
      const p = parseLine(rest || line);
      const sizeNote = sizes.length ? `Size: ${sizes.join(", ")}` : "";
      const note = [p.note, sizeNote].filter(Boolean).join("; ");
      return newRow({
        sourceText: raw,
        ...p,
        note,
        matchName: suggestMatch(p.name),
        needsReview: p.confidence < 0.8,
        confirmed: false,
        source: "typed",
      });
    });
}
