import crypto from "node:crypto";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";
import { assertId, str } from "./orders.js";

const STAFF = ["super_admin", "accounts"];
const MODES = ["upi", "neft", "rtgs", "imps", "cheque", "cash"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UPI = /^[\w.\-]{2,64}@[a-zA-Z][a-zA-Z0-9]{1,30}$/;
const needStaff = (user) => {
  if (!STAFF.includes(user.role)) throw new ApiError(403, "Forbidden.");
};
const needDealer = (user) => {
  if (user.role !== "dealer" || !user.dealerId) throw new ApiError(403, "Forbidden.");
};
const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const like = (q) => `%${String(q).replace(/[\\%_]/g, "\\$&")}%`;
const rupees = (paise) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);

const shape = (r, forDealer = false) => ({
  id: r.id,
  invoiceId: r.invoice_id,
  invoiceNo: r.invoice_no,
  dealer: r.company,
  amount: Number(r.amount_paise),
  receivedOn: r.received_on,
  dueDate: r.due_date,
  daysLate: forDealer ? undefined : r.days_late, // + = after due date, - = before
  mode: r.mode,
  referenceNo: r.reference_no || "",
  upiId: r.upi_id || "",
  note: forDealer ? undefined : r.note || "",
  status: r.status,
  reverseReason: forDealer ? undefined : r.reverse_reason || "",
});

const SELECT = (sql, where) => sql`
  select p.id, p.invoice_id, p.amount_paise, p.mode, p.reference_no, p.upi_id, p.note, p.status, p.reverse_reason,
         to_char(p.received_on, 'YYYY-MM-DD') as received_on,
         to_char(i.due_date, 'YYYY-MM-DD') as due_date,
         (p.received_on - i.due_date)::int as days_late,
         i.invoice_no, d.company
  from payments p
  join invoices i on i.id = p.invoice_id
  join dealers d on d.id = p.dealer_id
  where ${where}
  order by p.received_on desc, p.created_at desc limit 300`;

export async function adminList(user, query) {
  needStaff(user);
  const sql = getSql();
  const q = str(query.q, 60).trim();
  const dealerId = query.dealerId || null;
  if (dealerId) assertId(dealerId);
  const rows = await sql`
    select p.id, p.invoice_id, p.amount_paise, p.mode, p.reference_no, p.upi_id, p.note, p.status, p.reverse_reason,
           to_char(p.received_on, 'YYYY-MM-DD') as received_on,
           to_char(i.due_date, 'YYYY-MM-DD') as due_date,
           (p.received_on - i.due_date)::int as days_late,
           i.invoice_no, d.company
    from payments p
    join invoices i on i.id = p.invoice_id
    join dealers d on d.id = p.dealer_id
    where (${dealerId}::uuid is null or p.dealer_id = ${dealerId}::uuid)
      and (${q}::text = '' or p.reference_no ilike ${like(q)} or p.upi_id ilike ${like(q)}
           or i.invoice_no ilike ${like(q)} or d.company ilike ${like(q)})
    order by p.received_on desc, p.created_at desc limit 300`;
  return { payments: rows.map((r) => shape(r)) };
}

export async function dealerList(user) {
  needDealer(user);
  const rows = await getSql()`
    select p.id, p.invoice_id, p.amount_paise, p.mode, p.reference_no, p.upi_id, p.status,
           to_char(p.received_on, 'YYYY-MM-DD') as received_on,
           to_char(i.due_date, 'YYYY-MM-DD') as due_date,
           i.invoice_no, d.company
    from payments p
    join invoices i on i.id = p.invoice_id
    join dealers d on d.id = p.dealer_id
    where p.dealer_id = ${user.dealerId}::uuid and p.status = 'received'
    order by p.received_on desc, p.created_at desc limit 300`;
  return { payments: rows.map((r) => shape(r, true)) };
}

export async function record(user, body) {
  needStaff(user);
  const errors = {};
  const invoiceId = String(body.invoiceId || "");
  if (!invoiceId) errors.invoiceId = "Choose an invoice.";
  const amount = Number(body.amount);
  if (!(amount > 0) || amount > 100_000_000) errors.amount = "Enter an amount greater than 0.";
  const receivedOn = String(body.receivedOn || "");
  if (!DATE.test(receivedOn)) errors.receivedOn = "Choose the date payment was received.";
  else if (receivedOn > istToday()) errors.receivedOn = "Received date cannot be in the future.";
  const mode = MODES.includes(body.mode) ? body.mode : null;
  if (!mode) errors.mode = "Choose a payment mode.";
  const ref = str(body.referenceNo, 60).trim().replace(/\s+/g, " ") || null;
  if (mode && mode !== "cash" && !ref) errors.referenceNo = "Enter the UTR / reference / cheque number.";
  const upi = str(body.upiId, 80).trim().toLowerCase() || null;
  if (upi && !UPI.test(upi)) errors.upiId = "UPI ID looks wrong (example: name@bank).";
  if (Object.keys(errors).length) throw new ApiError(422, "Please fix the highlighted fields.", errors);

  assertId(invoiceId);
  const sql = getSql();
  const [inv] = await sql`
    select status, amount_paise, paid_paise, to_char(invoice_date, 'YYYY-MM-DD') as invoice_date
    from invoices where id = ${invoiceId}::uuid`;
  if (!inv) throw new ApiError(404, "Invoice not found.");
  if (inv.status !== "open") throw new ApiError(409, "This invoice is cancelled.");
  const paise = Math.round(amount * 100);
  const outstanding = Number(inv.amount_paise) - Number(inv.paid_paise);
  if (paise > outstanding) {
    throw new ApiError(422, "Please fix the highlighted fields.", {
      amount: outstanding > 0 ? `Only ${rupees(outstanding)} is outstanding on this invoice.` : "This invoice is already fully paid.",
    });
  }
  if (receivedOn < inv.invoice_date) {
    throw new ApiError(422, "Please fix the highlighted fields.", { receivedOn: "Received date is before the invoice date." });
  }

  const id = crypto.randomUUID();
  const note = str(body.note, 300).trim() || null;
  const audit = JSON.stringify({ invoiceId, amountPaise: paise, mode, referenceNo: ref, receivedOn });
  let rows;
  try {
    // One statement: invoice paid amount, payment row, dealer notification and audit all succeed or none do.
    rows = await sql`
      with upd as (
        update invoices set paid_paise = paid_paise + ${paise}::bigint
        where id = ${invoiceId}::uuid and status = 'open' and paid_paise + ${paise}::bigint <= amount_paise
        returning id, invoice_no, dealer_id
      ),
      pay as (
        insert into payments (id, invoice_id, dealer_id, amount_paise, received_on, mode, reference_no, upi_id, note, recorded_by)
        select ${id}::uuid, upd.id, upd.dealer_id, ${paise}::bigint, ${receivedOn}::date, ${mode}::text,
               ${ref}::text, ${upi}::text, ${note}::text, ${user.id}::uuid
        from upd returning id
      ),
      nt as (
        insert into notifications (dealer_id, kind, invoice_id, invoice_no, amount_paise, payment_id, message)
        select upd.dealer_id, 'payment', upd.id, upd.invoice_no, ${paise}::bigint, ${id}::uuid,
               'Payment received for invoice ' || upd.invoice_no
        from upd returning id
      ),
      au as (
        insert into audit_logs (actor_id, action, entity, entity_id, detail)
        select ${user.id}::uuid, 'payment.record', 'payment', ${id}::text, ${audit}::jsonb from upd returning id
      )
      select id from pay`;
  } catch (e) {
    if (e?.code === "23505") {
      throw new ApiError(409, "This reference number is already recorded.", { referenceNo: "This reference number is already recorded." });
    }
    throw e;
  }
  if (!rows[0]) throw new ApiError(409, "The invoice changed while saving. Please refresh and try again.");
  return { id };
}

export async function reverse(user, id, body) {
  needStaff(user);
  assertId(id);
  const reason = str(body.reason, 300).trim();
  if (!reason) throw new ApiError(422, "Enter a reason for reversing.");
  const audit = JSON.stringify({ reason });
  const rows = await getSql()`
    with r as (
      update payments set status = 'reversed', reverse_reason = ${reason}::text,
             reversed_by = ${user.id}::uuid, reversed_at = now()
      where id = ${id}::uuid and status = 'received'
      returning invoice_id, amount_paise
    ),
    u as (
      update invoices i set paid_paise = i.paid_paise - r.amount_paise
      from r where i.id = r.invoice_id returning i.id
    ),
    del as (delete from notifications where payment_id = ${id}::uuid and read_at is null),
    au as (
      insert into audit_logs (actor_id, action, entity, entity_id, detail)
      select ${user.id}::uuid, 'payment.reverse', 'payment', ${id}::text, ${audit}::jsonb from r returning id
    )
    select id from u`;
  if (!rows[0]) throw new ApiError(409, "This payment is already reversed or does not exist.");
  return { ok: true };
}

// Dealer closes the thank-you popup for one payment.
export async function markSeen(user, id) {
  needDealer(user);
  await getSql()`update notifications set read_at = now()
                 where id = ${id}::bigint and dealer_id = ${user.dealerId}::uuid and read_at is null`;
  return { ok: true };
}