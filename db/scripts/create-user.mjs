// Creates a login. Run on YOUR computer (never commit your DATABASE_URL):
//
//   DATABASE_URL="postgres://..." node scripts/create-user.mjs <email> <password> <role> [company] [address]
//
// Roles: dealer | super_admin | order_manager | catalog_manager | accounts | dispatch
// A dealer login needs a company name; the company is created if it doesn't exist.
import { neon } from "@neondatabase/serverless";
import bcrypt from "bcryptjs";

const ROLES = ["dealer", "super_admin", "order_manager", "catalog_manager", "accounts", "dispatch"];
const [, , emailArg, password, role, company, address] = process.argv;

const fail = (m) => {
  console.error(`\n${m}\n`);
  process.exit(1);
};

if (!process.env.DATABASE_URL) fail("Set DATABASE_URL first.");
if (!emailArg || !password || !role) fail("Usage: node scripts/create-user.mjs <email> <password> <role> [company] [address]");
if (!ROLES.includes(role)) fail(`Role must be one of: ${ROLES.join(", ")}`);
if (password.length < 10) fail("Use a password of at least 10 characters.");
if (role === "dealer" && !company) fail("A dealer login needs a company name.");

const sql = neon(process.env.DATABASE_URL);
const email = emailArg.trim().toLowerCase();
const hash = await bcrypt.hash(password, 12);

let dealerId = null;
if (role === "dealer") {
  const found = await sql`select id from dealers where lower(company) = lower(${company}) limit 1`;
  if (found[0]) {
    dealerId = found[0].id;
    if (address) await sql`update dealers set address = ${address} where id = ${dealerId}`;
  } else {
    const made = await sql`insert into dealers (company, address) values (${company}, ${address || null}) returning id`;
    dealerId = made[0].id;
  }
}

const name = role === "dealer" ? company : email.split("@")[0];
await sql`
  insert into users (email, name, password_hash, role, dealer_id)
  values (${email}, ${name}, ${hash}, ${role}, ${dealerId})
  on conflict (email) do update
    set password_hash = excluded.password_hash, role = excluded.role, dealer_id = excluded.dealer_id, active = true
`;
console.log(`Done: ${role} login saved for ${email}${dealerId ? ` (${company})` : ""}.`);

