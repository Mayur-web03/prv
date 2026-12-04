import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api/client";
import useApi from "../../hooks/useApi";
import { invalidateProducts } from "../../hooks/useProducts";
import { useToast } from "../../components/ui/useToast";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import categories from "../../data/categories";
import { prepareImage } from "../../utils/image";
import "../../styles/catalog.css";

const UNIT_OPTIONS = [
  ["pcs", "Pcs"],
  ["carton", "Carton"],
  ["wholesale pack", "Wholesale pack"],
];

// ---------- list ----------
export default function AdminProducts() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("active");
  const toast = useToast();

  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  if (category) qs.set("category", category);
  if (status) qs.set("status", status);
  const { data, error, loading, retry } = useApi(`/admin/products?${qs}`);
  const products = data?.products || [];
  const canEdit = !!data?.canEdit;

  const toggle = async (p) => {
    try {
      await api.post(`/admin/products/${p.id}/${p.active ? "archive" : "restore"}`);
      invalidateProducts();
      toast(p.active ? `${p.name} archived.` : `${p.name} restored.`);
      retry();
    } catch (e) {
      toast(e.message, "error");
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>Products</h1>
        {canEdit && (
          <Link className="btn btn-primary" to="/admin/products/new">
            Add product
          </Link>
        )}
      </div>

      <form
        className="queue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(search.trim());
        }}
      >
        <div className="field grow">
          <label htmlFor="p-search">Name or SKU</label>
          <input id="p-search" className="input" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="p-cat">Category</label>
          <select id="p-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-status">Status</label>
          <select id="p-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="">All</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      {loading && !data && <Skeleton lines={5} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {!loading && !error && products.length === 0 && <EmptyView title="No products" text="Nothing matches these filters." />}

      {products.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr>
                <th>Image</th>
                <th>Name</th>
                <th>SKU</th>
                <th>Category</th>
                <th>Price shown</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td data-label="Image">{p.imageUrl ? <img className="thumb" src={p.imageUrl} alt={p.imageAlt} /> : "—"}</td>
                  <td data-label="Name">
                    <strong>{p.name}</strong>
                  </td>
                  <td data-label="SKU">{p.sku || "—"}</td>
                  <td data-label="Category">{p.category}</td>
                  <td data-label="Price shown">{p.priceText || "—"}</td>
                  <td data-label="Status">
                    <span className={`pill ${p.active ? "" : "off"}`}>{p.active ? "Active" : "Archived"}</span>
                  </td>
                  <td data-label="Action">
                    <div className="row-actions">
                      <Link className="btn btn-outline btn-sm" to={`/admin/products/${p.id}/edit`}>
                        {canEdit ? "Edit" : "View"}
                      </Link>
                      {canEdit && (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => toggle(p)}>
                          {p.active ? "Archive" : "Restore"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------- add / edit ----------
const EMPTY = {
  name: "", slug: "", sku: "", category: categories[0]?.slug || "bath-fittings", unit: "pcs", priceText: "",
  description: "", specs: [], imageId: null, imageUrl: null, imageAlt: "", focalX: 50, focalY: 50,
};

export function AdminProductForm() {
  const { id } = useParams();
  return id ? <EditLoader id={id} /> : <ProductForm initial={EMPTY} />;
}

function EditLoader({ id }) {
  const { data, error, loading, retry } = useApi(`/admin/products/${id}`);
  if (loading) return <Skeleton lines={6} />;
  if (error) return <ErrorView message={error} onRetry={retry} />;
  return <ProductForm initial={data.product} productId={id} />;
}

function ProductForm({ initial, productId }) {
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = (patch) => setF((s) => ({ ...s, ...patch }));
  const err = (k) => errors[k] && <div className="field-error" role="alert">{errors[k]}</div>;

  const onFile = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const { base64, mimeType } = await prepareImage(file, 1600);
      const r = await api.post("/admin/product-images", { base64, mimeType });
      set({ imageId: r.id, imageUrl: r.url });
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const setSpec = (i, patch) => set({ specs: f.specs.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const body = { ...f, slug: productId ? f.slug : undefined };
      if (productId) await api.put(`/admin/products/${productId}`, body);
      else await api.post("/admin/products", body);
      invalidateProducts();
      toast("Product saved.");
      nav("/admin/products");
    } catch (e2) {
      setErrors(e2.details || {});
      toast(e2.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>{productId ? "Edit product" : "New product"}</h1>
        <Link className="btn btn-outline" to="/admin/products">
          Back
        </Link>
      </div>

      <form onSubmit={save} noValidate>
        <div className="cat-card">
          <h2>Details</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="pf-name">Name *</label>
              <input id="pf-name" className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} />
              {err("name")}
            </div>
            <div className="field">
              <label htmlFor="pf-sku">SKU</label>
              <input id="pf-sku" className="input" value={f.sku} onChange={(e) => set({ sku: e.target.value })} />
              {err("sku")}
            </div>
            <div className="field">
              <label htmlFor="pf-cat">Category *</label>
              <select id="pf-cat" className="input" value={f.category} onChange={(e) => set({ category: e.target.value })}>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.title}
                  </option>
                ))}
              </select>
              {err("category")}
            </div>
            <div className="field">
              <label htmlFor="pf-unit">Default unit</label>
              <select id="pf-unit" className="input" value={f.unit} onChange={(e) => set({ unit: e.target.value })}>
                {UNIT_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pf-price">Price shown on website</label>
              <input id="pf-price" className="input" value={f.priceText} onChange={(e) => set({ priceText: e.target.value })} placeholder="Leave empty to hide the price" />
              <div className="muted">Typed by you only. Never filled in automatically.</div>
            </div>
            {productId && (
              <div className="field">
                <label htmlFor="pf-slug">Page link</label>
                <input id="pf-slug" className="input" value={f.slug} onChange={(e) => set({ slug: e.target.value })} />
                <div className="muted">/product/{f.slug}. Changing it breaks old shared links.</div>
                {err("slug")}
              </div>
            )}
            <div className="field wide">
              <label htmlFor="pf-desc">Description</label>
              <textarea id="pf-desc" className="input" rows={4} value={f.description} onChange={(e) => set({ description: e.target.value })} />
            </div>
          </div>
        </div>

        <div className="cat-card">
          <h2>Specifications</h2>
          {f.specs.map((s, i) => (
            <div className="spec-row" key={i}>
              <input className="input" aria-label={`Spec ${i + 1} name`} placeholder="e.g. Material" value={s.label} onChange={(e) => setSpec(i, { label: e.target.value })} />
              <input className="input" aria-label={`Spec ${i + 1} value`} placeholder="e.g. Brass" value={s.value} onChange={(e) => setSpec(i, { value: e.target.value })} />
              <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ specs: f.specs.filter((_, idx) => idx !== i) })}>
                Remove
              </button>
            </div>
          ))}
          {f.specs.length < 20 && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => set({ specs: [...f.specs, { label: "", value: "" }] })}>
              Add specification
            </button>
          )}
        </div>

        <div className="cat-card">
          <h2>Image</h2>
          <div className="form-grid">
            <div>
              {f.imageUrl ? (
                <img className="thumb-lg" src={f.imageUrl} alt={f.imageAlt || "Product preview"} style={{ objectPosition: `${f.focalX}% ${f.focalY}%` }} />
              ) : (
                <p className="muted">No image yet. The website shows the bundled picture, if any.</p>
              )}
            </div>
            <div>
              <div className="field">
                <label htmlFor="pf-file">{f.imageUrl ? "Replace image" : "Upload image"} (JPG, PNG or WEBP)</label>
                <input id="pf-file" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(e) => onFile(e.target.files?.[0])} />
                {uploading && <div className="muted" role="status">Uploading…</div>}
              </div>
              <div className="field">
                <label htmlFor="pf-alt">Alt text (describe the picture) {f.imageId && "*"}</label>
                <input id="pf-alt" className="input" value={f.imageAlt} onChange={(e) => set({ imageAlt: e.target.value })} />
                {err("imageAlt")}
              </div>
              <div className="field">
                <label htmlFor="pf-fx">Focus point, left to right ({f.focalX}%)</label>
                <input id="pf-fx" type="range" min="0" max="100" value={f.focalX} onChange={(e) => set({ focalX: Number(e.target.value) })} />
              </div>
              <div className="field">
                <label htmlFor="pf-fy">Focus point, top to bottom ({f.focalY}%)</label>
                <input id="pf-fy" type="range" min="0" max="100" value={f.focalY} onChange={(e) => set({ focalY: Number(e.target.value) })} />
              </div>
              <div className="muted">The focus point decides which part stays visible when the website crops the picture. Uploaded originals are kept.</div>
            </div>
          </div>
        </div>

        <div className="row-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || uploading}>
            {busy ? "Saving…" : "Save product"}
          </button>
          <Link className="btn btn-outline" to="/admin/products">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
