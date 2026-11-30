import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";

const COOKIE = "prv_session";
const SESSION_DAYS = 7;
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
// Compared against when the email doesn't exist, so response time doesn't reveal valid emails.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

export const clientIp = (req) =>
  String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "";

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  dealerId: u.dealer_id || null,
  company: u.company || null,
});

function cookieValue(req) {
  const m = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : null;
}

function setCookie(req, res, value, maxAge) {
  const local = /^(localhost|127\.0\.0\.1)/.test(String(req.headers.host || ""));
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${local ? "" : "; Secure"}`
  );
}

export async function login(req, res, body) {
  const sql = getSql();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const area = body.area === "admin" ? "admin" : "dealer";
  if (!email || !password) throw new ApiError(422, "Enter your email and password.");
  const ip = clientIp(req);

  // Throttle: 5 wrong passwords per email or 20 per IP in 15 minutes.
  const [byEmail] = await sql`
    select count(*)::int as n from login_attempts
    where ok = false and email = ${email} and at > now() - interval '15 minutes'`;
  const [byIp] = await sql`
    select count(*)::int as n from login_attempts
    where ok = false and ip = ${ip} and at > now() - interval '15 minutes'`;
  if (byEmail.n >= 5 || byIp.n >= 20) {
    throw new ApiError(429, "Too many attempts. Please wait 15 minutes and try again.");
  }

  const rows = await sql`
    select u.*, d.company, d.status as dealer_status
    from users u left join dealers d on d.id = u.dealer_id
    where u.email = ${email}`;
  const u = rows[0];
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok || !u.active) {
    await sql`insert into login_attempts (email, ip, ok) values (${email}, ${ip}, false)`;
    throw new ApiError(401, "Incorrect email or password.");
  }

  const isAdmin = u.role !== "dealer";
  if (area === "admin" && !isAdmin) throw new ApiError(403, "This account is not a staff account.");
  if (area === "dealer" && isAdmin) throw new ApiError(403, "Please use the staff login.");
  if (u.role === "dealer" && u.dealer_status !== "active") {
    throw new ApiError(403, "This dealer account is not active. Please contact PRV.");
  }

  const token = crypto.randomBytes(32).toString("hex");
  await sql.transaction([
    sql`delete from login_attempts where email = ${email} and ok = false`,
    sql`delete from login_attempts where at < now() - interval '2 days'`,
    sql`delete from sessions where expires_at < now()`,
    sql`insert into sessions (id, user_id, expires_at)
        values (${sha(token)}, ${u.id}, now() + (${SESSION_DAYS} * interval '1 day'))`,
  ]);
  setCookie(req, res, token, SESSION_DAYS * 86400);
  return { user: publicUser(u) };
}

export async function logout(req, res) {
  const token = cookieValue(req);
  if (token) await getSql()`delete from sessions where id = ${sha(token)}`;
  setCookie(req, res, "", 0);
  return { ok: true };
}

export async function getUser(req) {
  const token = cookieValue(req);
  if (!token) return null;
  const rows = await getSql()`
    select u.*, d.company
    from sessions s
    join users u on u.id = s.user_id
    left join dealers d on d.id = u.dealer_id
    where s.id = ${sha(token)} and s.expires_at > now() and u.active = true`;
  return rows[0] ? publicUser(rows[0]) : null;
}

export async function requireUser(req) {
  const user = await getUser(req);
  if (!user) throw new ApiError(401, "Not signed in.");
  return user;
}

