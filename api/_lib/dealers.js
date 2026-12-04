// Phase 2: dealer management. Create/suspend dealers, edit details, manage dealer logins.
// No credit terms or prices here: those wait for the business decisions in the README.
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";
import { assertId, iso, str } from "./orders.js";

const SA = "super_admin";
const OM = "order_manager";
const AC = "accounts";
const READ = [SA, OM, AC];
const EDIT = [SA, OM];
const LOGINS = [SA];
const GST = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const need = (user, roles) => {
  if (!roles.includes(user.role)) throw new ApiError(403, "Forbidden.");
};
const like = (q) => `%${String(q).replace(/[\\%_]/g, "\\$&")}%`;

const shapeDealer = (d) => ({
  id: d.id,
  company: d.company,
  address: d.address || "",
  gst: d.gst_number || "",
  phone: d.phone || "",
  status: d.status,
  createdAt: iso(d.created_at),
});

async function audit(sql, user, action, id, detail) {
  await sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
            values (${user.id}, ${action}, 'dealer', ${id}, ${JSON.stringify(detail || {})}::jsonb)`;
}

function cleanDetails(b) {
  const errors = {};
  const company = str(b.company, 140).trim();
  const address = str(b.address, 400).trim();
  const gst = str(b.gst, 15).trim().toUpperCase();
  const phone = str(b.phone, 20).trim();
  if (!company) errors.company = "Enter the company name.";
  if (!address) errors.address = "Enter the delivery address (orders use it).";
  if (gst && !GST.test(gst)) errors.gst = "GST number looks wrong (15 characters).";
  if (phone && !/^[+\d][\d\s-]{7,18}$/.test(phone)) errors.phone = "Enter a valid phone number.";
  return { company, address, gst: gst || null, phone: phone || null, errors };
}

function cleanLogin(b, errors = {}, prefix = "") {
  const name = str(b?.name, 100).trim();
  const email = str(b?.email, 160).trim().toLowerCase();
  const password = String(b?.password || "");
  if (!name) errors[`${prefix}name`] = "Enter the person's name.";
  if (!EMAIL.test(email)) errors[`${prefix}email`] = "Enter a valid email.";
  if (password.length < 10) errors[`${prefix}password`] = "Password must be at least 10 characters.";
  return { name, email, password };
}

const fail = (errors) => {
  if (Object.keys(errors).length) throw new ApiError(422, "Please fix the highlighted fields.", errors);
};
const dupeEmail = (e) => {
  if (e?.code === "23505") throw new ApiError(409, "This email is already in use.", { email: "Email already in use." });
  throw e;
};

export async function list(user, query) {
  need(user, READ);
  const q = str(query.q, 60).trim();
  const status = ["active", "suspended"].includes(query.status) ? query.status : null;
  const rows = await getSql()`
    select d.*,
      (select count(*)::int from users u where u.dealer_id = d.id) as logins,
      (select count(*)::int from orders o where o.dealer_id = d.id and o.status <> 'draft') as orders
    from dealers d
    where (${q}::text = '' or d.company ilike ${like(q)} or d.gst_number ilike ${like(q)})
      and (${status}::text is null or d.status = ${status})
    order by d.company limit 300`;
  return {
    dealers: rows.map((d) => ({ ...shapeDealer(d), logins: d.logins, orders: d.orders })),
    canEdit: EDIT.includes(user.role),
    canCreate: LOGINS.includes(user.role),
  };
}

export async function get(user, id) {
  need(user, READ);
  assertId(id);
  const sql = getSql();
  const [d] = await sql`select * from dealers where id = ${id}`;
  if (!d) throw new ApiError(404, "Not found.");
  const users = await sql`select id, email, name, active, created_at from users where dealer_id = ${id} order by created_at`;
  const orders = await sql`
    select id, reference, status, submitted_at from orders
    where dealer_id = ${id} and status <> 'draft' order by submitted_at desc nulls last limit 10`;
  return {
    dealer: shapeDealer(d),
    users: users.map((u) => ({ id: u.id, email: u.email, name: u.name, active: u.active, createdAt: iso(u.created_at) })),
    orders: orders.map((o) => ({ id: o.id, reference: o.reference, status: o.status, submittedAt: iso(o.submitted_at) })),
    canEdit: EDIT.includes(user.role),
    canManageLogins: LOGINS.includes(user.role),
  };
}

// Dealer company + its first login, created together.
export async function create(user, body) {
  need(user, LOGINS);
  const d = cleanDetails(body);
  const errors = { ...d.errors };
  const login = cleanLogin(body.login, errors, "login.");
  fail(errors);
  const sql = getSql();
  const dealerId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const hash = await bcrypt.hash(login.password, 12);
  try {
    await sql.transaction([
      sql`insert into dealers (id, company, address, gst_number, phone) values (${dealerId}, ${d.company}, ${d.address}, ${d.gst}, ${d.phone})`,
      sql`insert into users (id, email, name, password_hash, role, dealer_id) values (${userId}, ${login.email}, ${login.name}, ${hash}, 'dealer', ${dealerId})`,
      sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
          values (${user.id}, 'dealer.create', 'dealer', ${dealerId}, ${JSON.stringify({ company: d.company, loginEmail: login.email })}::jsonb)`,
    ]);
  } catch (e) {
    dupeEmail(e);
  }
  return { id: dealerId };
}

export async function update(user, id, body) {
  need(user, EDIT);
  assertId(id);
  const d = cleanDetails(body);
  fail(d.errors);
  const sql = getSql();
  const [r] = await sql`
    update dealers set company = ${d.company}, address = ${d.address}, gst_number = ${d.gst}, phone = ${d.phone}
    where id = ${id} returning *`;
  if (!r) throw new ApiError(404, "Not found.");
  await audit(sql, user, "dealer.update", id, { company: d.company });
  return { dealer: shapeDealer(r) };
}

// Suspending also signs the dealer's people out right now (login alone only blocks new sign-ins).
export async function setStatus(user, id, body) {
  need(user, EDIT);
  assertId(id);
  const status = body.status === "suspended" ? "suspended" : body.status === "active" ? "active" : null;
  if (!status) throw new ApiError(422, "Invalid status.");
  const sql = getSql();
  const [d] = await sql`select id, company from dealers where id = ${id}`;
  if (!d) throw new ApiError(404, "Not found.");
  await sql.transaction([
    sql`update dealers set status = ${status} where id = ${id}`,
    ...(status === "suspended"
      ? [sql`delete from sessions where user_id in (select id from users where dealer_id = ${id})`]
      : []),
    sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
        values (${user.id}, ${"dealer." + status}, 'dealer', ${id}, ${JSON.stringify({ company: d.company, reason: str(body.reason, 300) })}::jsonb)`,
  ]);
  return { ok: true, status };
}

export async function addLogin(user, id, body) {
  need(user, LOGINS);
  assertId(id);
  const errors = {};
  const l = cleanLogin(body, errors);
  fail(errors);
  const sql = getSql();
  const [d] = await sql`select id from dealers where id = ${id}`;
  if (!d) throw new ApiError(404, "Not found.");
  const hash = await bcrypt.hash(l.password, 12);
  try {
    const [u] = await sql`
      insert into users (email, name, password_hash, role, dealer_id) values (${l.email}, ${l.name}, ${hash}, 'dealer', ${id})
      returning id`;
    await audit(sql, user, "dealer.add_login", id, { email: l.email });
    return { id: u.id };
  } catch (e) {
    dupeEmail(e);
  }
}

async function dealerUser(sql, userId) {
  assertId(userId);
  const [u] = await sql`select id, email, dealer_id from users where id = ${userId} and role = 'dealer'`;
  if (!u) throw new ApiError(404, "Not found.");
  return u;
}

export async function resetPassword(user, userId, body) {
  need(user, LOGINS);
  const password = String(body.password || "");
  if (password.length < 10) throw new ApiError(422, "Password must be at least 10 characters.", { password: "At least 10 characters." });
  const sql = getSql();
  const u = await dealerUser(sql, userId);
  const hash = await bcrypt.hash(password, 12);
  await sql.transaction([
    sql`update users set password_hash = ${hash} where id = ${u.id}`,
    sql`delete from sessions where user_id = ${u.id}`,
    sql`delete from login_attempts where email = ${u.email}`,
    sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
        values (${user.id}, 'user.reset_password', 'user', ${u.id}, ${JSON.stringify({ email: u.email })}::jsonb)`,
  ]);
  return { ok: true };
}

export async function setLoginActive(user, userId, body) {
  need(user, LOGINS);
  const active = !!body.active;
  const sql = getSql();
  const u = await dealerUser(sql, userId);
  await sql.transaction([
    sql`update users set active = ${active} where id = ${u.id}`,
    ...(active ? [] : [sql`delete from sessions where user_id = ${u.id}`]),
    sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
        values (${user.id}, ${active ? "user.enable" : "user.disable"}, 'user', ${u.id}, ${JSON.stringify({ email: u.email })}::jsonb)`,
  ]);
  return { ok: true, active };
}
