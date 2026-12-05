import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getSql } from "./db.js";
import { ApiError } from "./http.js";

const COOKIE = "prv_session";
const SESSION_DAYS = 7;
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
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

async function sendOtpEmail(toEmail, otp) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM || "PRV Portal <onboarding@resend.dev>";

  if (!apiKey) {
    console.warn("RESEND_API_KEY not set. Cannot send OTP email to:", toEmail);
    throw new ApiError(500, "Email service is not configured.");
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [toEmail],
      subject: "Your 4-digit password reset OTP",
      text: `Your 4-digit OTP to reset your password is ${otp}. It is valid for 15 minutes.`,
      html: `<p>Your 4-digit OTP to reset your password is <strong>${otp}</strong>.</p><p>It is valid for 15 minutes.</p>`,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("Failed to send OTP email:", res.status, errText);
    throw new ApiError(502, "Could not send OTP email. Please try again.");
  }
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
    where ok = false and lower(trim(email)) = ${email} and at > now() - interval '15 minutes'`;
  const [byIp] = await sql`
    select count(*)::int as n from login_attempts
    where ok = false and ip = ${ip} and at > now() - interval '15 minutes'`;
  if (byEmail.n >= 5 || byIp.n >= 20) {
    throw new ApiError(429, "Too many attempts. Please wait 15 minutes and try again.");
  }

  const rows = await sql`
    select u.*, d.company, d.status as dealer_status
    from users u left join dealers d on d.id = u.dealer_id
    where lower(trim(u.email)) = ${email}`;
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
    sql`delete from login_attempts where lower(trim(email)) = ${email} and ok = false`,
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

export async function requestPasswordReset(body) {
  const sql = getSql();
  const email = String(body?.email || "").trim().toLowerCase();
  if (!email) throw new ApiError(422, "Enter your email address.");

  const rows = await sql`
    select id, email, active
    from users
    where lower(trim(email)) = ${email}`;
  const u = rows[0];

  if (!u || !u.active) {
    return { ok: true, message: "If that account exists, a 4-digit OTP has been sent to your email." };
  }

  const [recent] = await sql`
    select count(*)::int as n from password_resets
    where user_id = ${u.id} and created_at > now() - interval '24 hours'`;
  if (recent.n >= 5) {
    return { ok: true, message: "If that account exists, a 4-digit OTP has been sent to your email." };
  }

  const otp = String(crypto.randomInt(1000, 10000));
  const tokenHash = sha(otp);

  await sql.transaction([
    sql`update password_resets set used_at = now() where user_id = ${u.id} and used_at is null`,
    sql`insert into password_resets (user_id, token_hash, expires_at)
        values (${u.id}, ${tokenHash}, now() + interval '15 minutes')`,
  ]);

  await sendOtpEmail(u.email, otp);

  return {
    ok: true,
    message: "A 4-digit OTP has been sent to your email (valid for 15 minutes).",
  };
}

export async function resetPassword(req, res, body) {
  const sql = getSql();
  const otp = String(body?.token ?? body?.otp ?? "").trim();
  const newPassword = String(body?.password || "");

  if (!/^\d{4}$/.test(otp) || !newPassword) {
    throw new ApiError(422, "Enter the 4-digit OTP and a new password.");
  }
  if (newPassword.length < 8) {
    throw new ApiError(422, "Password must be at least 8 characters.");
  }

  const email = String(body?.email || "").trim().toLowerCase();
  if (!email) throw new ApiError(422, "Enter your email address.");

  // Counts the attempt and fetches the code in one step
  const rows = await sql`
    update password_resets pr set attempts = pr.attempts + 1
    from users u
    where u.id = pr.user_id and u.active = true
      and lower(trim(u.email)) = ${email}
      and pr.used_at is null and pr.expires_at > now()
      and pr.attempts < 5
    returning pr.id, pr.user_id, pr.token_hash, u.email`;
  const rec = rows.find((r) => r.token_hash === sha(otp));
  if (!rec) throw new ApiError(400, "OTP is invalid or expired.");

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const cleanEmail = String(rec.email || "").trim().toLowerCase();

  await sql.transaction([
    sql`update users set password_hash = ${passwordHash} where id = ${rec.user_id}`,
    sql`update password_resets set used_at = now() where id = ${rec.id}`,
    sql`delete from sessions where user_id = ${rec.user_id}`,
    sql`delete from login_attempts where ok = false and lower(trim(email)) = ${cleanEmail}`,
  ]);

  setCookie(req, res, "", 0);
  return { ok: true, message: "Password updated. You can sign in now." };
}