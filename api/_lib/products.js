// Phase 2: product catalogue. Public reads (active only) + staff CRUD.
// Prices are free text typed by authorised staff. Nothing is ever auto-filled or AI-suggested.
import { getSql } from "./db.js";
import { ApiError } from "./http.js";
import { assertId, iso, str } from "./orders.js";

const SA = "super_admin";
const CM = "catalog_manager";
const OM = "order_manager";
const READ = [SA, CM, OM];
const WRITE = [SA, CM];
const UNITS = ["carton", "pcs", "wholesale pack"];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_B64 = 4_200_000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const need = (user, roles) => {
  if (!roles.includes(user.role)) throw new ApiError(403, "Forbidden.");
};
const slugify = (t) =>
  String(t).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const like = (q) => `%${String(q).replace(/[\\%_]/g, "\\$&")}%`;

const shape = (p) => ({
  id: p.id,
  name: p.name,
  slug: p.slug,
  sku: p.sku || "",
  category: p.category,
  description: p.description || "",
  specs: Array.isArray(p.specs) ? p.specs : [],
  unit: p.unit,
  priceText: p.price_text || "",
  imageId: p.image_id || null,
  imageUrl: p.image_id ? `/api/public/product-images/${p.image_id}` : null,
  imageAlt: p.image_alt || "",
  focalX: p.focal_x,
  focalY: p.focal_y,
  active: p.active,
  updatedAt: iso(p.updated_at),
});

async function audit(sql, user, action, id, detail) {
  await sql`insert into audit_logs (actor_id, action, entity, entity_id, detail)
            values (${user.id}, ${action}, 'product', ${id}, ${JSON.stringify(detail || {})}::jsonb)`;
}

function clean(body) {
  const errors = {};
  const name = str(body.name, 120).trim();
  const category = str(body.category, 40).trim().toLowerCase();
  const sku = str(body.sku, 40).trim();
  const unit = UNITS.includes(body.unit) ? body.unit : "pcs";
  const priceText = str(body.priceText, 30).trim();
  const description = str(body.description, 2000).trim();
  const imageId = body.imageId || null;
  const imageAlt = str(body.imageAlt, 160).trim();
  const focal = (v) => Math.min(100, Math.max(0, Math.round(Number(v)) || 50));
  const specs = (Array.isArray(body.specs) ? body.specs : [])
    .slice(0, 20)
    .map((s) => ({ label: str(s?.label, 80).trim(), value: str(s?.value, 200).trim() }))
    .filter((s) => s.label && s.value);

  if (!name) errors.name = "Enter the product name.";
  if (!SLUG.test(category)) errors.category = "Choose a category.";
  if (imageId) {
    try {
      assertId(imageId);
    } catch {
      errors.imageId = "Invalid image.";
    }
    if (!imageAlt) errors.imageAlt = "Describe the image (alt text is required).";
  }
  if (Object.keys(errors).length) throw new ApiError(422, "Please fix the highlighted fields.", errors);
  return { name, category, sku: sku || null, unit, priceText: priceText || null, description: description || null,
    imageId, imageAlt: imageId ? imageAlt : null, focalX: focal(body.focalX), focalY: focal(body.focalY), specs };
}

async function uniqueSlug(sql, wanted, exceptId = null) {
  const base = wanted || "product";
  for (let i = 0; i < 30; i++) {
    const s = i === 0 ? base : `${base}-${i + 1}`;
    const r = await sql`select 1 from products where slug = ${s} and (${exceptId}::uuid is null or id <> ${exceptId}::uuid)`;
    if (!r.length) return s;
  }
  throw new ApiError(409, "Could not make a unique link for this product. Change the name.");
}

const dupe = (e) => {
  if (e?.code === "23505") {
    throw new ApiError(409, "Another product already uses this SKU or link.", { sku: "SKU already in use." });
  }
  throw e;
};

// ---------- public ----------

export async function publicList(query) {
  const sql = getSql();
  const category = query.category ? String(query.category).toLowerCase() : null;
  const rows = await sql`
    select * from products
    where active = true and (${category}::text is null or category = ${category})
    order by created_at, name`;
  return { products: rows.map(shape).map(({ sku, updatedAt, ...p }) => (void sku, void updatedAt, p)) };
}

export async function publicImage(id, res) {
  assertId(id);
  const [r] = await getSql()`select mime, data_b64 from product_images where id = ${id}`;
  if (!r) throw new ApiError(404, "Not found.");
  res.statusCode = 200;
  res.setHeader("Content-Type", r.mime);
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable"); // an id never changes its picture
  res.end(Buffer.from(r.data_b64, "base64"));
}

// For dealers' order lines and staff review: SKU / name search.
export async function match(user, query) {
  const q = str(query.q, 60).trim();
  if (!q) return { products: [] };
  const rows = await getSql()`
    select name, sku, unit, category from products
    where active = true and (name ilike ${like(q)} or sku ilike ${like(q)})
    order by (lower(name) = lower(${q})) desc, name limit 15`;
  return { products: rows };
}

// ---------- staff ----------

export async function adminList(user, query) {
  need(user, READ);
  const q = str(query.q, 60).trim();
  const category = query.category || null;
  const status = query.status === "archived" ? false : query.status === "active" ? true : null;
  const rows = await getSql()`
    select * from products
    where (${q}::text = '' or name ilike ${like(q)} or sku ilike ${like(q)})
      and (${category}::text is null or category = ${category})
      and (${status}::boolean is null or active = ${status})
    order by active desc, name limit 300`;
  return { products: rows.map(shape), canEdit: WRITE.includes(user.role) };
}

export async function adminGet(user, id) {
  need(user, READ);
  assertId(id);
  const [p] = await getSql()`select * from products where id = ${id}`;
  if (!p) throw new ApiError(404, "Not found.");
  return { product: shape(p) };
}

export async function create(user, body) {
  need(user, WRITE);
  const v = clean(body);
  const sql = getSql();
  const slug = await uniqueSlug(sql, SLUG.test(String(body.slug || "")) ? body.slug : slugify(v.name));
  try {
    const [p] = await sql`
      insert into products (name, slug, sku, category, description, specs, unit, price_text,
                            image_id, image_alt, focal_x, focal_y, created_by)
      values (${v.name}, ${slug}, ${v.sku}, ${v.category}, ${v.description}, ${JSON.stringify(v.specs)}::jsonb,
              ${v.unit}, ${v.priceText}, ${v.imageId}, ${v.imageAlt}, ${v.focalX}, ${v.focalY}, ${user.id})
      returning *`;
    await audit(sql, user, "product.create", p.id, { name: v.name, sku: v.sku });
    return { product: shape(p) };
  } catch (e) {
    dupe(e);
  }
}

export async function update(user, id, body) {
  need(user, WRITE);
  assertId(id);
  const v = clean(body);
  const sql = getSql();
  const [old] = await sql`select slug, price_text from products where id = ${id}`;
  if (!old) throw new ApiError(404, "Not found.");
  // The link stays stable unless staff explicitly type a different one.
  let slug = old.slug;
  if (body.slug && body.slug !== old.slug) {
    if (!SLUG.test(String(body.slug))) throw new ApiError(422, "Invalid link.", { slug: "Use lowercase letters, numbers and hyphens." });
    slug = await uniqueSlug(sql, body.slug, id);
  }
  try {
    const [p] = await sql`
      update products set name = ${v.name}, slug = ${slug}, sku = ${v.sku}, category = ${v.category},
        description = ${v.description}, specs = ${JSON.stringify(v.specs)}::jsonb, unit = ${v.unit},
        price_text = ${v.priceText}, image_id = ${v.imageId}, image_alt = ${v.imageAlt},
        focal_x = ${v.focalX}, focal_y = ${v.focalY}, updated_at = now()
      where id = ${id} returning *`;
    await audit(sql, user, "product.update", id, {
      name: v.name, slugChanged: slug !== old.slug,
      priceChanged: (old.price_text || null) !== v.priceText, oldPrice: old.price_text, newPrice: v.priceText,
    });
    return { product: shape(p) };
  } catch (e) {
    dupe(e);
  }
}

export async function setActive(user, id, active) {
  need(user, WRITE);
  assertId(id);
  const sql = getSql();
  const [p] = await sql`update products set active = ${active}, updated_at = now() where id = ${id} returning *`;
  if (!p) throw new ApiError(404, "Not found.");
  await audit(sql, user, active ? "product.restore" : "product.archive", id, { name: p.name });
  return { product: shape(p) };
}

// New upload = new id. Old images are never overwritten.
export async function uploadImage(user, body) {
  need(user, WRITE);
  const mime = String(body.mimeType || "");
  const data = String(body.base64 || "");
  if (!IMAGE_TYPES.includes(mime)) throw new ApiError(422, "Use a JPG, PNG or WEBP image.");
  if (!data || data.length > MAX_B64) throw new ApiError(422, "This image is too large. Try a smaller one.");
  if (!/^[A-Za-z0-9+/=]+$/.test(data)) throw new ApiError(422, "This image could not be read.");
  const [r] = await getSql()`
    insert into product_images (mime, data_b64, uploaded_by) values (${mime}, ${data}, ${user.id}) returning id`;
  return { id: r.id, url: `/api/public/product-images/${r.id}` };
}
