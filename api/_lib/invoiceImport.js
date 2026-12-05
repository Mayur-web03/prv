import crypto from "node:crypto";
import { extractText, getDocumentProxy } from "unpdf";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";

const MAX_B64 = 4_200_000;
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, "0");

function toIso(d, m, y) {
  y = Number(y);
  if (y < 100) y += 2000;
  d = Number(d);
  m = Number(m);
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function findDates(text) {
  const out = [];
  const num = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/g;
  const word = /\b(\d{1,2})[\s\-]([A-Za-z]{3})[a-z]*[\s\-,]+(\d{4})\b/g;
  let m;
  while ((m = num.exec(text))) {
    const iso = toIso(m[1], m[2], m[3]);
    if (iso) out.push({ at: m.index, iso });
  }
  while ((m = word.exec(text))) {
    const mon = MONTHS[m[2].toLowerCase()];
    const iso = mon && toIso(m[1], mon, m[3]);
    if (iso) out.push({ at: m.index, iso });
  }
  return out.sort((a, b) => a.at - b.at);
}

function parseInvoiceNo(text) {
  const re = /(?:invoice|bill|inv)\s*(?:no|number|num|#)\b\.?\s*[:\-#]?\s*([A-Z0-9][A-Z0-9\/\-]{2,24})/gi;
  let m;
  while ((m = re.exec(text))) if (/\d/.test(m[1])) return m[1];
  return "";
}

function parseDate(text) {
  const label = /(?:invoice|bill)\s*date\s*[:\-]?/i.exec(text);
  const dates = findDates(text);
  if (label) {
    const after = dates.find((d) => d.at >= label.index && d.at - label.index < 60);
    if (after) return after.iso;
  }
  return dates[0]?.iso || "";
}

function parseAmount(text) {
  const re = /(?:grand\s*total|net\s*(?:amount|payable)|total\s*(?:amount|payable|invoice\s*value)?|amount\s*payable|invoice\s*(?:value|total))\s*(?:\(₹\)|\(rs\.?\))?\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/gi;
  let best = 0;
  let m;
  while ((m = re.exec(text))) {
    const v = Number(m[1].replace(/,/g, ""));
    if (Number.isFinite(v) && v > best) best = v;
  }
  return best > 0 ? best : "";
}

function parseGsts(text) {
  const own = String(process.env.PRV_GSTIN || "").toUpperCase();
  const found = text.toUpperCase().match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g) || [];
  return [...new Set(found)].filter((g) => g !== own);
}

export async function extractInvoice(user, body) {
  const b64 = String(body.pdf || "");
  if (!b64) throw new ApiError(422, "No PDF received.");
  if (b64.length > MAX_B64) throw new ApiError(413, "That PDF is too large (max about 3 MB).");
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 100 || buf.toString("latin1", 0, 5) !== "%PDF-") {
    throw new ApiError(422, "That file doesn't look like a valid PDF.");
  }

  let text = "";
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    text = (await extractText(pdf, { mergePages: true })).text || "";
  } catch (e) {
    console.error("PDF read failed:", e?.message);
    throw new ApiError(422, "We couldn't read this PDF. Please enter the details manually.");
  }

  const sql = getSql();
  const fileId = crypto.randomUUID();
  await sql`insert into invoice_files (id, size_bytes, data_b64, uploaded_by)
            values (${fileId}::uuid, ${buf.length}, ${b64}, ${user.id}::uuid)`;

  if (text.replace(/\s/g, "").length < 40) {
    return {
      fileId,
      scanned: true,
      message: "This looks like a scanned PDF, so nothing could be read. The PDF is attached; please type the details.",
      fields: {},
    };
  }

  const gsts = parseGsts(text);
  let dealerId = "";
  if (gsts.length) {
    const rows = await sql`select id from dealers where upper(gst_number) = any(${gsts}::text[]) limit 2`;
    if (rows.length === 1) dealerId = rows[0].id;
  }
  const fields = {
    invoiceNo: parseInvoiceNo(text),
    invoiceDate: parseDate(text),
    amount: parseAmount(text),
    dealerId,
  };
  return { fileId, scanned: false, message: "", fields };
}

// Dealers: own invoice PDFs only. Staff: any.
export async function sendInvoicePdf(user, invoiceId, res) {
  const sql = getSql();
  const isDealer = user.role === "dealer";
  if (!isDealer && !["super_admin", "accounts"].includes(user.role)) throw new ApiError(403, "Forbidden.");
  const rows = await sql`
    select f.data_b64, i.invoice_no from invoices i join invoice_files f on f.id = i.file_id
    where i.id = ${invoiceId}::uuid and i.status <> 'cancelled'
      and (${isDealer}::boolean = false or i.dealer_id = ${user.dealerId ?? null}::uuid)`;
  if (!rows[0]) throw new ApiError(404, "Not found.");
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${rows[0].invoice_no.replace(/[^\w.-]/g, "_")}.pdf"`);
  res.setHeader("Cache-Control", "private, max-age=600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(Buffer.from(rows[0].data_b64, "base64"));
}
