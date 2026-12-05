import crypto from "node:crypto";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";
import { ocrImage } from "./ocr.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = [
  "draft", "pending_approval", "needs_clarification", "approved", "processing",
  "ready_for_dispatch", "dispatched", "delivered", "rejected", "cancelled",
];
const UNITS = ["carton", "pcs", "wholesale pack"];
const SOURCES = ["typed", "ocr", "manual"];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_B64 = 4_200_000; // Vercel rejects request bodies over ~4.5 MB

export const str = (v, max) => String(v ?? "").slice(0, max);
export const iso = (v) => (v ? new Date(v).toISOString() : null);
export const assertId = (id) => {
  if (!UUID.test(String(id))) throw new ApiError(404, "Not found.");
};
const requireDealer = (user) => {
  if (user.role !== "dealer" || !user.dealerId) throw new ApiError(403, "Forbidden.");
};
const requireAdmin = (user) => {
  if (user.role === "dealer") throw new ApiError(403, "Forbidden.");
};

// ---------- cleaning and validation (server is the source of truth) ----------

export function cleanItems(items) {
  if (items == null) return [];
  if (!Array.isArray(items)) throw new ApiError(422, "Items must be a list.");
  if (items.length > 200) throw new ApiError(422, "An order can have at most 200 lines.");
  return items.map((i, idx) => {
    const q = i.quantity === "" || i.quantity == null ? null : Number(i.quantity);
    const conf = Number(i.confidence);
    return {
      position: idx,
      source_text: str(i.sourceText, 300),
      name: str(i.name, 200).trim(),
      match_name: str(i.matchName, 200),
      sku: str(i.sku, 60),
      quantity: q !== null && Number.isFinite(q) ? Math.min(Math.max(q, 0), 1_000_000) : null,
      unit: UNITS.includes(i.unit) ? i.unit : "pcs",
      note: str(i.note, 300),
      confidence: Number.isFinite(conf) ? Math.min(Math.max(conf, 0), 1) : 0,
      needs_review: !!i.needsReview,
      confirmed: !!i.confirmed,
      source: SOURCES.includes(i.source) ? i.source : "manual",
    };
  });
}

export function lineErrors(rows) {
  const errors = [];
  if (!rows.length) errors.push("Add at least one item.");
  rows.forEach((r, i) => {
    const n = i + 1;
    if (!String(r.name || "").trim()) errors.push(`Line ${n}: enter a product name.`);
    if (!(Number(r.quantity) > 0)) errors.push(`Line ${n}: quantity must be greater than 0.`);
    if (r.needs_review && !r.confirmed) errors.push(`Line ${n}: check this line and tick "Confirm" (or edit it).`);
  });
  return errors;
}

async function checkAttachment(sql, user, id) {
  if (!id) return null;
  assertId(id);
  const rows = await sql`select id from uploads where id = ${id}::uuid and dealer_id = ${user.dealerId}::uuid`;
  if (!rows[0]) throw new ApiError(422, "That photo could not be found. Please upload it again.");
  return id;
}

export const itemInsert = (sql, orderId, items) =>
  items.length
    ? [
        sql`insert into order_items
              (order_id, position, source_text, name, match_name, sku, quantity, unit, note,
               confidence, needs_review, confirmed, source)
            select ${orderId}::uuid, x.position, x.source_text, x.name, x.match_name, x.sku, x.quantity,
                   x.unit, x.note, x.confidence, x.needs_review, x.confirmed, x.source
            from jsonb_to_recordset(${JSON.stringify(items)}::jsonb) as x(
              position int, source_text text, name text, match_name text, sku text, quantity numeric,
              unit text, note text, confidence real, needs_review boolean, confirmed boolean, source text)`,
      ]
    : [];

const draftFields = (body) => ({
  input_type: ["typed", "image", "mixed"].includes(body.inputType) ? body.inputType : "typed",
  raw_text: str(body.rawText, 5000),
  notes: str(body.notes, 1000),
  po_ref: str(body.poRef, 100),
});

// ---------- shaping ----------

export function shapeItem(r) {
  return {
    id: r.id,
    sourceText: r.source_text || "",
    name: r.name,
    matchName: r.match_name || "",
    sku: r.sku || "",
    quantity: r.quantity === null || r.quantity === undefined ? "" : Number(r.quantity),
    unit: r.unit,
    note: r.note || "",
    confidence: Number(r.confidence) || 0,
    needsReview: r.needs_review,
    confirmed: r.confirmed,
    source: r.source,
  };
}

async function loadOrder(sql, user, id) {
  assertId(id);
  const rows = await sql`select * from orders where id = ${id}::uuid and dealer_id = ${user.dealerId}::uuid`;
  const o = rows[0];
  if (!o) throw new ApiError(404, "Order not found.");
  const items = await sql`select * from order_items where order_id = ${o.id} order by position`;
  const history = await sql`select new_status, note, at from order_status_history where order_id = ${o.id} order by at, id`;
  const disp = await sql`
    select transporter, tracking_no, dispatch_date, delivered_at from dispatches
    where order_id = ${o.id} order by created_at desc limit 1`;
  return {
    id: o.id,
    reference: o.reference,
    status: o.status,
    inputType: o.input_type,
    rawText: o.raw_text || "",
    notes: o.notes || "",
    poRef: o.po_ref || "",
    attachmentId: o.attachment_id,
    createdAt: iso(o.created_at),
    submittedAt: iso(o.submitted_at),
    updatedAt: iso(o.updated_at),
    clarification: o.status === "needs_clarification" ? { message: o.clarification_message || "" } : null,
    dispatch: disp[0]
      ? {
          transporter: disp[0].transporter,
          trackingNo: disp[0].tracking_no || "",
          dispatchDate: disp[0].dispatch_date ? new Date(disp[0].dispatch_date).toISOString().slice(0, 10) : null,
          deliveredAt: iso(disp[0].delivered_at),
        }
      : null,
    items: items.map(shapeItem),
    history: history.map((h) => ({ status: h.new_status, note: h.note || "", at: iso(h.at) })),
  };
}

// ---------- dealer order endpoints ----------

export async function listOrders(user, query) {
  requireDealer(user);
  const status = query.status || null;
  if (status && !STATUSES.includes(status)) throw new ApiError(422, "Unknown status.");
  const rows = await getSql()`
    select o.id, o.reference, o.status, o.input_type, o.created_at, o.submitted_at, o.updated_at,
           (select count(*)::int from order_items i where i.order_id = o.id) as item_count
    from orders o
    where o.dealer_id = ${user.dealerId}::uuid and (${status}::text is null or o.status = ${status}::text)
    order by o.updated_at desc
    limit 200`;
  return {
    orders: rows.map((o) => ({
      id: o.id,
      reference: o.reference,
      status: o.status,
      inputType: o.input_type,
      itemCount: o.item_count,
      createdAt: iso(o.created_at),
      submittedAt: iso(o.submitted_at),
      updatedAt: iso(o.updated_at),
    })),
  };
}

export async function createOrder(user, body) {
  requireDealer(user);
  const sql = getSql();
  const id = crypto.randomUUID();
  const f = draftFields(body);
  const items = cleanItems(body.items);
  const attachment = await checkAttachment(sql, user, body.attachmentId);
  await sql.transaction([
    sql`insert into orders (id, dealer_id, created_by, status, input_type, raw_text, notes, po_ref, attachment_id)
        values (${id}::uuid, ${user.dealerId}::uuid, ${user.id}::uuid, 'draft', ${f.input_type}, ${f.raw_text},
                ${f.notes}, ${f.po_ref}, ${attachment}::uuid)`,
    sql`insert into order_status_history (order_id, new_status, actor_id, note)
        values (${id}::uuid, 'draft', ${user.id}::uuid, 'Draft created')`,
    ...itemInsert(sql, id, items),
  ]);
  return { order: await loadOrder(sql, user, id) };
}

export async function getOrder(user, id) {
  requireDealer(user);
  return { order: await loadOrder(getSql(), user, id) };
}

export async function updateOrder(user, id, body) {
  requireDealer(user);
  const sql = getSql();
  const current = await loadOrder(sql, user, id);
  if (current.status !== "draft") throw new ApiError(409, "Only drafts can be edited.");
  const f = draftFields(body);
  const items = cleanItems(body.items);
  const attachment = await checkAttachment(sql, user, body.attachmentId);
  await sql.transaction([
    sql`update orders
        set input_type = ${f.input_type}, raw_text = ${f.raw_text}, notes = ${f.notes}, po_ref = ${f.po_ref},
            attachment_id = ${attachment}::uuid, updated_at = now()
        where id = ${id}::uuid and dealer_id = ${user.dealerId}::uuid and status = 'draft'`,
    sql`delete from order_items where order_id = ${id}::uuid`,
    ...itemInsert(sql, id, items),
  ]);
  return { order: await loadOrder(sql, user, id) };
}

const REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
function makeRef() {
  const day = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10).replaceAll("-", ""); // IST date
  let tail = "";
  for (let i = 0; i < 5; i++) tail += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  return `PRV-${day}-${tail}`;
}

export async function submitOrder(user, id) {
  requireDealer(user);
  const sql = getSql();
  const current = await loadOrder(sql, user, id);
  if (current.status !== "draft") throw new ApiError(409, "This order has already been submitted.");

  const rows = await sql`select * from order_items where order_id = ${id}::uuid order by position`;
  const errors = lineErrors(rows);
  if (errors.length) throw new ApiError(422, "Please fix the issues below.", errors);

  for (let attempt = 0; ; attempt++) {
    const ref = makeRef();
    try {
      await sql.transaction([
        sql`update orders
            set status = 'pending_approval', reference = ${ref}, submitted_at = now(), updated_at = now(),
                delivery_address = (select address from dealers where id = ${user.dealerId}::uuid)
            where id = ${id}::uuid and dealer_id = ${user.dealerId}::uuid and status = 'draft'`,
        sql`insert into order_status_history (order_id, old_status, new_status, actor_id, note)
            values (${id}::uuid, 'draft', 'pending_approval', ${user.id}::uuid, 'Submitted by you')`,
        sql`insert into order_snapshots (order_id, kind, items, actor_id)
            select ${id}::uuid, 'submitted',
                   (select coalesce(jsonb_agg(to_jsonb(i) - 'order_id' order by i.position), '[]'::jsonb)
                    from order_items i where i.order_id = ${id}::uuid),
                   ${user.id}::uuid`,
        sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
            values (${user.id}::uuid, 'order.submit', 'order', ${id},
                    ${JSON.stringify({ reference: ref, lines: rows.length })}::jsonb)`,
      ]);
      break;
    } catch (e) {
      if (e?.code === "23505" && attempt < 4) continue; // reference collision: try another
      throw e;
    }
  }
  return { order: await loadOrder(sql, user, id) };
}

export async function respondToClarification(user, id, body) {
  requireDealer(user);
  const sql = getSql();
  const current = await loadOrder(sql, user, id);
  if (current.status !== "needs_clarification") throw new ApiError(409, "This order is not waiting for a reply.");
  const message = str(body.message, 1000).trim();
  if (!message) throw new ApiError(422, "Write a reply first.");
  await sql.transaction([
    sql`update orders set status = 'pending_approval', updated_at = now()
        where id = ${id}::uuid and dealer_id = ${user.dealerId}::uuid and status = 'needs_clarification'`,
    sql`insert into order_status_history (order_id, old_status, new_status, actor_id, note)
        values (${id}::uuid, 'needs_clarification', 'pending_approval', ${user.id}::uuid, ${`You replied: ${message}`})`,
  ]);
  return { order: await loadOrder(sql, user, id) };
}

// ---------- photo upload + OCR ----------

function looksLikeImage(buf, mime) {
  if (buf.length < 12) return false;
  if (mime === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === "image/png") return buf.toString("latin1", 1, 4) === "PNG" && buf[0] === 0x89;
  if (mime === "image/webp") return buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP";
  return false;
}

export async function extract(user, body) {
  requireDealer(user);
  const sql = getSql();
  const mime = String(body.mimeType || "");
  const b64 = String(body.image || "");
  if (!IMAGE_TYPES.includes(mime)) throw new ApiError(422, "Please use a JPG, PNG or WEBP image.");
  if (!b64) throw new ApiError(422, "No image received.");
  if (b64.length > MAX_B64) throw new ApiError(413, "That image is too large. Please use a smaller photo.");
  const buf = Buffer.from(b64, "base64");
  if (!looksLikeImage(buf, mime)) throw new ApiError(422, "That file doesn't look like a valid image.");

  // Cost control: at most 30 photos per dealer per hour.
  const [recent] = await sql`
    select count(*)::int as n from uploads
    where dealer_id = ${user.dealerId}::uuid and created_at > now() - interval '1 hour'`;
  if (recent.n >= 30) throw new ApiError(429, "Too many photos in the last hour. Please try again later.");

  const id = crypto.randomUUID();
  await sql`
    insert into uploads (id, dealer_id, uploaded_by, mime, size_bytes, data_b64)
    values (${id}::uuid, ${user.dealerId}::uuid, ${user.id}::uuid, ${mime}, ${buf.length}, ${b64})`;

  // OCR problems never block the dealer: the photo stays attached and they type the items.
  let text = "";
  let message = "";
  try {
    const result = await ocrImage(b64);
    if (result === null) message = "Automatic reading isn't switched on yet. Your photo is attached; please type the items.";
    else if (!result.trim()) message = "We couldn't find any text in this photo. Please type the items, or retake the photo.";
    else text = result;
  } catch (e) {
    console.error("OCR failed:", e?.message);
    message = "We couldn't read this photo. It is attached to your order; please type the items.";
  }
  if (text) await sql`update uploads set ocr_text = ${text} where id = ${id}::uuid`;
  return { uploadId: id, text, message };
}

// Dealers can open only their own photos; only order/dispatch staff can open any.
export async function sendUpload(user, id, res) {
  assertId(id);
  if (!["dealer", "super_admin", "order_manager", "dispatch"].includes(user.role)) throw new ApiError(403, "Forbidden.");
  const sql = getSql();
  const rows =
    user.role === "dealer"
      ? await sql`select mime, data_b64 from uploads where id = ${id}::uuid and dealer_id = ${user.dealerId}::uuid`
      : await sql`select mime, data_b64 from uploads where id = ${id}::uuid`;
  if (!rows[0]) throw new ApiError(404, "Not found.");
  res.statusCode = 200;
  res.setHeader("Content-Type", rows[0].mime);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(Buffer.from(rows[0].data_b64, "base64"));
}

// ---------- dashboard summaries (real counts) ----------

export async function dealerSummary(user) {
  requireDealer(user);
  const sql = getSql();
  const [s] = await sql`
    select
      count(*) filter (where status = 'pending_approval')::int as pending_approval,
      count(*) filter (where status = 'processing')::int as processing,
      count(*) filter (where status = 'dispatched')::int as dispatched,
      count(*) filter (where submitted_at >= (date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'))::int as orders_this_month
    from orders where dealer_id = ${user.dealerId}::uuid`;
  const [b] = await sql`
    select coalesce(sum(amount_paise - paid_paise), 0) as outstanding,
           to_char(min(due_date), 'YYYY-MM-DD') as next_due
    from invoices
    where dealer_id = ${user.dealerId}::uuid and status = 'open' and amount_paise > paid_paise`;
  return {
    outstanding: Number(b.outstanding),
    nextDueDate: b.next_due,
    ordersThisMonth: s.orders_this_month,
    pendingApproval: s.pending_approval,
    processing: s.processing,
    dispatched: s.dispatched,
  };
}

export async function adminSummary(user) {
  requireAdmin(user);
  const [s] = await getSql()`
    select
      count(*) filter (where submitted_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'))::int as new_today,
      count(*) filter (where status = 'pending_approval')::int as pending_approval,
      count(*) filter (where status = 'needs_clarification')::int as needs_clarification,
      count(*) filter (where status = 'approved')::int as approved,
      count(*) filter (where status = 'processing')::int as processing,
      count(*) filter (where status = 'ready_for_dispatch')::int as ready_for_dispatch,
      count(*) filter (where status = 'dispatched'
        and updated_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'))::int as dispatched_today
    from orders`;
  const [od] = await getSql()`
    select count(*)::int as n from invoices
    where status = 'open' and amount_paise > paid_paise
      and due_date < (now() at time zone 'Asia/Kolkata')::date`;
  return {
    newToday: s.new_today,
    pendingApproval: s.pending_approval,
    needsClarification: s.needs_clarification,
    approved: s.approved,
    processing: s.processing,
    readyForDispatch: s.ready_for_dispatch,
    dispatchedToday: s.dispatched_today,
    overdueInvoices: od.n,
  };
}

// ---------- in-app notifications for dealers ----------

export async function listNotifications(user) {
  requireDealer(user);
  const rows = await getSql()`
    select id, order_id, kind, invoice_id, invoice_no, amount_paise, message, created_at, read_at
    from notifications
    where dealer_id = ${user.dealerId}::uuid order by id desc limit 20`;
  return {
    unread: rows.filter((n) => !n.read_at).length,
    notifications: rows.map((n) => ({
      id: String(n.id),
      kind: n.kind,
      orderId: n.order_id,
      invoiceId: n.invoice_id,
      invoiceNo: n.invoice_no || "",
      amount: n.amount_paise == null ? null : Number(n.amount_paise),
      message: n.message,
      createdAt: iso(n.created_at),
      read: !!n.read_at,
    })),
  };
}

export async function markNotificationsRead(user) {
  requireDealer(user);
  await getSql()`update notifications set read_at = now() where dealer_id = ${user.dealerId}::uuid and read_at is null`;
  return { ok: true };
}