// Phase 4: admin review, approval, processing and dispatch. All rules are enforced here on the server.
import { getSql } from "./db.js";
import { ApiError } from "./http.js";
import { assertId, cleanItems, iso, itemInsert, shapeItem, str } from "./orders.js";

const SA = "super_admin";
const OM = "order_manager";
const DP = "dispatch";
const ORDER_STAFF = [SA, OM, DP];
const EDITABLE = ["pending_approval", "needs_clarification"];
const DP_STATUSES = ["processing", "ready_for_dispatch", "dispatched", "delivered"];

// action -> where it leads, who may do it, and what extra input it needs
const ACTIONS = {
  request_clarification: { to: "needs_clarification", roles: [SA, OM], label: "Request clarification", input: "message" },
  reject: { to: "rejected", roles: [SA, OM], label: "Reject", input: "reason", danger: true },
  approve: { to: "approved", roles: [SA, OM], label: "Approve / confirm", primary: true },
  start_processing: { to: "processing", roles: [SA, OM], label: "Start processing", primary: true },
  ready_for_dispatch: { to: "ready_for_dispatch", roles: [SA, OM, DP], label: "Mark ready for dispatch", primary: true },
  dispatch: { to: "dispatched", roles: [SA, DP], label: "Dispatch", input: "dispatch", primary: true },
  deliver: { to: "delivered", roles: [SA, DP], label: "Confirm delivery", primary: true },
  cancel: { to: "cancelled", roles: [SA, OM], label: "Cancel order", input: "reason", danger: true },
};

// The only legal moves. Anything not listed here is refused (so dispatch can never happen before approval).
const FLOW = {
  pending_approval: ["request_clarification", "reject", "approve", "cancel"],
  needs_clarification: ["reject", "cancel"], // the dealer's reply moves it back to pending_approval
  approved: ["start_processing", "cancel"],
  processing: ["ready_for_dispatch", "cancel"],
  ready_for_dispatch: ["dispatch", "cancel"],
  dispatched: ["deliver"],
};

const allowedActions = (status, role) =>
  (FLOW[status] || [])
    .filter((a) => ACTIONS[a].roles.includes(role))
    .map((a) => ({
      action: a,
      label: ACTIONS[a].label,
      input: ACTIONS[a].input || null,
      danger: !!ACTIONS[a].danger,
      primary: !!ACTIONS[a].primary,
    }));

const requireStaff = (user) => {
  if (!ORDER_STAFF.includes(user.role)) throw new ApiError(403, "Forbidden.");
};
const requireReviewer = (user) => {
  if (![SA, OM].includes(user.role)) throw new ApiError(403, "Forbidden.");
};

// ---------- queue ----------

export async function listAdminOrders(user, query) {
  requireStaff(user);
  const status = query.status || null;
  const STATUSES = [
    "pending_approval", "needs_clarification", "approved", "processing",
    "ready_for_dispatch", "dispatched", "delivered", "rejected", "cancelled",
  ];
  if (status && !STATUSES.includes(status)) throw new ApiError(422, "Unknown status.");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(query.date || "") ? query.date : null;
  const q = str(query.q, 80).trim();
  const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const dispatchOnly = user.role === DP; // dispatch staff only see orders from processing onwards

  const rows = await getSql()`
    select o.id, o.reference, o.status, o.input_type, o.submitted_at, o.updated_at, d.company, u.name as reviewer,
           (select count(*)::int from order_items i where i.order_id = o.id) as item_count
    from orders o
    join dealers d on d.id = o.dealer_id
    left join users u on u.id = o.assigned_to
    where o.status <> 'draft'
      and (${status}::text is null or o.status = ${status}::text)
      and (${dispatchOnly}::boolean = false or o.status = any(${DP_STATUSES}::text[]))
      and (${like}::text is null or o.reference ilike ${like}::text or d.company ilike ${like}::text)
      and (${day}::text is null
           or (o.submitted_at at time zone 'Asia/Kolkata')::date = ${day}::date)
    order by (o.status = 'pending_approval') desc, coalesce(o.submitted_at, o.updated_at) desc
    limit 200`;

  return {
    orders: rows.map((o) => ({
      id: o.id,
      reference: o.reference,
      status: o.status,
      inputType: o.input_type,
      dealer: o.company,
      itemCount: o.item_count,
      submittedAt: iso(o.submitted_at),
      updatedAt: iso(o.updated_at),
      reviewer: o.reviewer || "",
    })),
  };
}

// ---------- one order ----------

async function loadAdminOrder(user, id) {
  assertId(id);
  const sql = getSql();
  const [o] = await sql`
    select o.*, d.company, d.address as dealer_address, d.phone as dealer_phone, d.gst_number,
           u.name as assigned_name, up.ocr_text
    from orders o
    join dealers d on d.id = o.dealer_id
    left join users u on u.id = o.assigned_to
    left join uploads up on up.id = o.attachment_id
    where o.id = ${id}::uuid and o.status <> 'draft'`;
  if (!o || (user.role === DP && !DP_STATUSES.includes(o.status))) throw new ApiError(404, "Order not found.");

  const items = await sql`select * from order_items where order_id = ${o.id} order by position`;
  const history = await sql`
    select h.new_status, h.note, h.at, u.name as actor
    from order_status_history h left join users u on u.id = h.actor_id
    where h.order_id = ${o.id} order by h.at, h.id`;
  const disp = await sql`select * from dispatches where order_id = ${o.id} order by created_at desc limit 1`;
  const snaps = await sql`
    select kind, items from order_snapshots where order_id = ${o.id} order by id desc`;
  const original = snaps.find((s) => s.kind === "submitted");

  return {
    id: o.id,
    reference: o.reference,
    status: o.status,
    inputType: o.input_type,
    rawText: o.raw_text || "",
    ocrText: o.ocr_text || "",
    notes: o.notes || "",
    poRef: o.po_ref || "",
    adminNote: o.admin_note || "",
    attachmentId: o.attachment_id,
    deliveryAddress: o.delivery_address || o.dealer_address || "",
    clarificationMessage: o.clarification_message || "",
    reason: o.rejection_reason || "",
    reviewer: o.assigned_name || "",
    submittedAt: iso(o.submitted_at),
    updatedAt: iso(o.updated_at),
    dealer: { name: o.company, phone: o.dealer_phone || "", gst: o.gst_number || "" },
    canEdit: [SA, OM].includes(user.role) && EDITABLE.includes(o.status),
    allowedActions: allowedActions(o.status, user.role),
    approvedSnapshot: snaps.some((s) => s.kind === "approved"),
    items: items.map(shapeItem),
    originalItems: original ? original.items.map((r) => shapeItem({ ...r, id: undefined })) : [],
    history: history.map((h) => ({ status: h.new_status, note: h.note || "", at: iso(h.at), actor: h.actor || "" })),
    dispatch: disp[0]
      ? {
          transporter: disp[0].transporter,
          trackingNo: disp[0].tracking_no || "",
          dispatchDate: disp[0].dispatch_date ? new Date(disp[0].dispatch_date).toISOString().slice(0, 10) : null,
          note: disp[0].note || "",
          deliveredAt: iso(disp[0].delivered_at),
        }
      : null,
  };
}

export async function getAdminOrder(user, id) {
  requireStaff(user);
  return { order: await loadAdminOrder(user, id) };
}

// ---------- save review (no status change) ----------

export async function saveReview(user, id, body) {
  requireReviewer(user);
  const current = await loadAdminOrder(user, id);
  if (!EDITABLE.includes(current.status)) throw new ApiError(409, "This order can no longer be edited.");
  const sql = getSql();
  const items = cleanItems(body.items);
  await sql.transaction([
    sql`update orders
        set admin_note = ${str(body.adminNote, 2000)}, assigned_to = coalesce(assigned_to, ${user.id}::uuid),
            updated_at = now()
        where id = ${id}::uuid and status in ('pending_approval', 'needs_clarification')`,
    sql`delete from order_items where order_id = ${id}::uuid`,
    ...itemInsert(sql, id, items),
    sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
        values (${user.id}::uuid, 'order.review_save', 'order', ${id}, ${JSON.stringify({ lines: items.length })}::jsonb)`,
  ]);
  return { order: await loadAdminOrder(user, id) };
}

// ---------- status actions ----------

export async function performAction(user, id, body) {
  requireStaff(user);
  assertId(id);
  const action = String(body.action || "");
  const act = ACTIONS[action];
  if (!act) throw new ApiError(422, "Unknown action.");

  const sql = getSql();
  const [o] = await sql`select id, status from orders where id = ${id}::uuid and status <> 'draft'`;
  if (!o) throw new ApiError(404, "Order not found.");
  if (!(FLOW[o.status] || []).includes(action)) {
    throw new ApiError(409, `That isn't possible while the order is "${o.status.replaceAll("_", " ")}". Please refresh.`);
  }
  if (!act.roles.includes(user.role)) throw new ApiError(403, "You don't have permission to do that.");

  let message = null;
  let reason = null;
  let transporter = null;
  let tracking = null;
  let dispatchDate = null;
  let dispatchNote = null;
  let note;

  if (act.input === "message") {
    message = str(body.message, 1000).trim();
    if (!message) throw new ApiError(422, "Write the question for the dealer first.");
  }
  if (act.input === "reason") {
    reason = str(body.reason, 1000).trim();
    if (!reason) throw new ApiError(422, "A reason is required.");
  }
  if (act.input === "dispatch") {
    transporter = str(body.transporter, 120).trim();
    if (!transporter) throw new ApiError(422, "Enter the transporter or courier.");
    tracking = str(body.trackingNo, 120).trim() || null;
    dispatchDate = /^\d{4}-\d{2}-\d{2}$/.test(body.dispatchDate || "") ? body.dispatchDate : null;
    dispatchNote = str(body.note, 500).trim() || null;
  }

  if (action === "approve") {
    const rows = await sql`select name, quantity from order_items where order_id = ${id}::uuid order by position`;
    const errors = [];
    if (!rows.length) errors.push("The order has no items.");
    rows.forEach((r, i) => {
      if (!String(r.name || "").trim()) errors.push(`Line ${i + 1}: enter a product name.`);
      if (!(Number(r.quantity) > 0)) errors.push(`Line ${i + 1}: quantity must be greater than 0.`);
    });
    if (errors.length) throw new ApiError(422, "Fix these lines before approving.", errors);
  }

  // What the dealer sees in their timeline and notifications.
  note = {
    request_clarification: "PRV needs more information. Please check your order and reply.",
    reject: `Rejected by PRV: ${reason}`,
    approve: "Approved and confirmed by PRV.",
    start_processing: "Your order is being processed.",
    ready_for_dispatch: "Your order is packed and ready for dispatch.",
    dispatch: `Dispatched via ${transporter}${tracking ? ` · LR / tracking ${tracking}` : ""}.`,
    deliver: "Delivered.",
    cancel: `Cancelled by PRV: ${reason}`,
  }[action];

  // One statement does everything or nothing; the WHERE on status stops two staff members racing.
  const [res] = await sql`
    with upd as (
      update orders
      set status = ${act.to}::text, updated_at = now(), assigned_to = coalesce(assigned_to, ${user.id}::uuid),
          clarification_message = case when ${action}::text = 'request_clarification' then ${message}::text
                                       else clarification_message end,
          rejection_reason = case when ${reason}::text is not null then ${reason}::text else rejection_reason end
      where id = ${id}::uuid and status = ${o.status}::text
      returning id, dealer_id, reference
    ), h as (
      insert into order_status_history (order_id, old_status, new_status, actor_id, note)
      select id, ${o.status}::text, ${act.to}::text, ${user.id}::uuid, ${note}::text from upd
    ), n as (
      insert into notifications (dealer_id, order_id, message)
      select dealer_id, id, reference || ': ' || ${note}::text from upd
    ), a as (
      insert into audit_logs (actor_id, action, entity, entity_id, detail)
      select ${user.id}::uuid, ${`order.${action}`}::text, 'order', id::text,
             ${JSON.stringify({ from: o.status, to: act.to })}::jsonb from upd
    ), s as (
      insert into order_snapshots (order_id, kind, items, actor_id)
      select id, 'approved',
             (select coalesce(jsonb_agg(to_jsonb(i) - 'order_id' order by i.position), '[]'::jsonb)
              from order_items i where i.order_id = upd.id),
             ${user.id}::uuid
      from upd where ${action}::text = 'approve'
    ), d as (
      insert into dispatches (order_id, transporter, tracking_no, dispatch_date, note, dispatched_by)
      select id, ${transporter}::text, ${tracking}::text, coalesce(${dispatchDate}::date, current_date),
             ${dispatchNote}::text, ${user.id}::uuid
      from upd where ${action}::text = 'dispatch'
    ), dl as (
      update dispatches set delivered_at = now(), delivered_by = ${user.id}::uuid
      where order_id in (select id from upd) and ${action}::text = 'deliver'
    )
    select count(*)::int as n from upd`;

  if (!res || res.n === 0) throw new ApiError(409, "This order was just changed by someone else. Please refresh.");
  return { order: await loadAdminOrder(user, id) };
}

