import crypto from "node:crypto";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";
import { assertId, str } from "./orders.js";

const STAFF = ["super_admin", "accounts"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const needStaff = (user) => {
  if (!STAFF.includes(user.role)) throw new ApiError(403, "Forbidden.");
};
const needDealer = (user) => {
  if (user.role !== "dealer" || !user.dealerId) throw new ApiError(403, "Forbidden.");
};
const istToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const shape = (r) => {
  const amount = Number(r.amount_paise);
  const paid = Number(r.paid_paise);
  return {
    id: r.id,
    invoiceNo: r.invoice_no,
    dealerId: r.dealer_id,
    dealer: r.company,
    orderId: r.order_id,
    orderRef: r.order_ref || "",
    amount,
    paid,
    outstanding: r.status === "open" ? amount - paid : 0,
    invoiceDate: r.invoice_date,
    dueDate: r.due_date,
    status: r.status,
    overdue: !!r.overdue,
    hasFile: !!r.has_file,
    note: r.note || "",
  };
};

// Admin: all invoices (optionally one dealer / one filter)
export async function adminList(user, query) {
  needStaff(user);
  const dealerId = query.dealerId || null;
  if (dealerId) assertId(dealerId);
  const filter = ["open", "overdue", "cancelled"].includes(query.filter) ? query.filter : "";
  const rows = await getSql()`
    select i.id, i.invoice_no, i.dealer_id, i.order_id, i.amount_paise, i.paid_paise, i.status, i.note,
           to_char(i.invoice_date, 'YYYY-MM-DD') as invoice_date,
           to_char(i.due_date, 'YYYY-MM-DD') as due_date,
           (i.status = 'open' and i.amount_paise > i.paid_paise
              and i.due_date < (now() at time zone 'Asia/Kolkata')::date) as overdue,
           (i.file_id is not null) as has_file,
           d.company, o.reference as order_ref
    from invoices i
    join dealers d on d.id = i.dealer_id
    left join orders o on o.id = i.order_id
    where (${dealerId}::uuid is null or i.dealer_id = ${dealerId}::uuid)
    order by i.created_at desc limit 300`;
  let list = rows.map(shape);
  if (filter === "open") list = list.filter((i) => i.outstanding > 0);
  if (filter === "overdue") list = list.filter((i) => i.overdue);
  if (filter === "cancelled") list = list.filter((i) => i.status === "cancelled");
  return { invoices: list };
}

// Admin: dealer-wise dues
export async function dealerDues(user) {
  needStaff(user);
  const rows = await getSql()`
    select d.id, d.company, d.credit_days,
      coalesce(sum(i.amount_paise - i.paid_paise) filter (where i.status = 'open'), 0) as outstanding,
      coalesce(sum(i.amount_paise - i.paid_paise) filter (where i.status = 'open'
        and i.amount_paise > i.paid_paise
        and i.due_date < (now() at time zone 'Asia/Kolkata')::date), 0) as overdue,
      to_char(min(i.due_date) filter (where i.status = 'open' and i.amount_paise > i.paid_paise), 'YYYY-MM-DD') as next_due
    from dealers d left join invoices i on i.dealer_id = d.id
    group by d.id
    order by outstanding desc, d.company
    limit 300`;
  return {
    dealers: rows.map((r) => ({
      id: r.id,
      company: r.company,
      creditDays: r.credit_days,
      outstanding: Number(r.outstanding),
      overdue: Number(r.overdue),
      nextDue: r.next_due,
    })),
  };
}

export async function create(user, body) {
  needStaff(user);
  const errors = {};
  const dealerId = String(body.dealerId || "");
  if (!dealerId) errors.dealerId = "Choose a dealer.";
  const rupees = Number(body.amount);
  if (!(rupees > 0) || rupees > 100_000_000) errors.amount = "Enter an amount greater than 0.";
  const invoiceDate = DATE.test(body.invoiceDate || "") ? body.invoiceDate : istToday();
  const dueDate = DATE.test(body.dueDate || "") ? body.dueDate : null;
  if (dueDate && dueDate < invoiceDate) errors.dueDate = "Due date cannot be before the invoice date.";
  if (Object.keys(errors).length) throw new ApiError(422, "Please fix the highlighted fields.", errors);

  const invoiceNo = str(body.invoiceNo, 40).trim().replace(/\s+/g, " ") || null;
  let fileId = null;
  if (body.fileId) {
    assertId(body.fileId);
    fileId = body.fileId;
  }

  assertId(dealerId);
  const sql = getSql();
  const [dealer] = await sql`select id, credit_days from dealers where id = ${dealerId}::uuid`;
  if (!dealer) throw new ApiError(404, "Dealer not found.");
  if (!dueDate && dealer.credit_days == null) {
    throw new ApiError(422, "Please fix the highlighted fields.", {
      dueDate: "Enter a due date (this dealer has no credit days set).",
    });
  }
  let orderId = null;
  if (body.orderId) {
    assertId(body.orderId);
    const [o] = await sql`select id from orders where id = ${body.orderId}::uuid
                          and dealer_id = ${dealerId}::uuid and status <> 'draft'`;
    if (!o) throw new ApiError(422, "That order does not belong to this dealer.");
    orderId = o.id;
  }

  const id = crypto.randomUUID();
  const paise = Math.round(rupees * 100);
  const note = str(body.note, 500).trim() || null;
  try {
    await sql.transaction([
      sql`insert into invoices (id, invoice_no, dealer_id, order_id, amount_paise, invoice_date, due_date, note, created_by, file_id)
          values (${id}::uuid,
                  coalesce(${invoiceNo}::text, 'INV-' || lpad(nextval('invoice_seq')::text, 6, '0')),
                  ${dealerId}::uuid, ${orderId}::uuid, ${paise}, ${invoiceDate}::date,
                  coalesce(${dueDate}::date, ${invoiceDate}::date + ${dealer.credit_days ?? 0}::int),
                  ${note}, ${user.id}::uuid, ${fileId}::uuid)`,
      sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
          values (${user.id}::uuid, 'invoice.create', 'invoice', ${id},
                  ${JSON.stringify({ dealerId, amountPaise: paise, invoiceNo })}::jsonb)`,
    ]);
  } catch (e) {
    if (e?.code === "23505") throw new ApiError(409, "This bill number already exists.", { invoiceNo: "Bill number already exists." });
    if (e?.code === "23503") throw new ApiError(422, "The attached PDF could not be found. Please upload it again.");
    throw e;
  }
  return { id };
}

export async function cancel(user, id, body) {
  needStaff(user);
  assertId(id);
  const reason = str(body.reason, 300).trim();
  if (!reason) throw new ApiError(422, "Enter a reason for cancelling.");
  const sql = getSql();
  const [inv] = await sql`select id, status, paid_paise from invoices where id = ${id}::uuid`;
  if (!inv) throw new ApiError(404, "Not found.");
  if (inv.status !== "open") throw new ApiError(409, "This invoice is already cancelled.");
  if (Number(inv.paid_paise) > 0) throw new ApiError(409, "This invoice has payments and cannot be cancelled.");
  await sql.transaction([
    sql`update invoices set status = 'cancelled', cancel_reason = ${reason} where id = ${id}::uuid`,
    sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
        values (${user.id}::uuid, 'invoice.cancel', 'invoice', ${id}, ${JSON.stringify({ reason })}::jsonb)`,
  ]);
  return { ok: true };
}

// Dealer: own invoices only
const dealerSelect = (sql, dealerId, id) => sql`
  select i.id, i.invoice_no, i.dealer_id, i.order_id, i.amount_paise, i.paid_paise, i.status, i.note,
         to_char(i.invoice_date, 'YYYY-MM-DD') as invoice_date,
         to_char(i.due_date, 'YYYY-MM-DD') as due_date,
         (i.status = 'open' and i.amount_paise > i.paid_paise
            and i.due_date < (now() at time zone 'Asia/Kolkata')::date) as overdue,
         (i.file_id is not null) as has_file,
         d.company, o.reference as order_ref
  from invoices i
  join dealers d on d.id = i.dealer_id
  left join orders o on o.id = i.order_id
  where i.dealer_id = ${dealerId}::uuid and (${id}::uuid is null or i.id = ${id}::uuid)
  order by i.due_date desc, i.created_at desc limit 200`;

export async function dealerList(user) {
  needDealer(user);
  const list = (await dealerSelect(getSql(), user.dealerId, null)).map(shape);
  return {
    invoices: list,
    totals: {
      outstanding: list.reduce((s, i) => s + i.outstanding, 0),
      overdue: list.filter((i) => i.overdue).reduce((s, i) => s + i.outstanding, 0),
    },
  };
}

export async function dealerGet(user, id) {
  needDealer(user);
  assertId(id);
  const [r] = await dealerSelect(getSql(), user.dealerId, id);
  if (!r) throw new ApiError(404, "Invoice not found.");
  return { invoice: shape(r) };
}
