import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api/client";
import useApi from "../../hooks/useApi";
import { useToast } from "../../components/ui/useToast";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import StatusBadge from "../../components/orders/StatusBadge";
import { fmtDate, fmtDateTime } from "../../utils/format";
import "../../styles/catalog.css";

const DEALER_EMPTY = { company: "", address: "", gst: "", phone: "", login: { name: "", email: "", password: "" } };

const FieldError = ({ errors, k }) => (errors[k] ? <div className="field-error" role="alert">{errors[k]}</div> : null);

// ---------- list + create ----------
export default function AdminDealers() {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState(DEALER_EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  if (status) qs.set("status", status);
  const { data, error, loading, retry } = useApi(`/admin/dealers?${qs}`);
  const dealers = data?.dealers || [];

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api.post("/admin/dealers", f);
      toast("Dealer created. Share the login details with them privately.");
      setF(DEALER_EMPTY);
      setCreating(false);
      retry();
    } catch (e2) {
      setErrors(e2.details || {});
      toast(e2.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const setLogin = (patch) => setF((s) => ({ ...s, login: { ...s.login, ...patch } }));

  return (
    <>
      <div className="page-head">
        <h1>Dealers</h1>
        {data?.canCreate && (
          <button type="button" className="btn btn-primary" onClick={() => setCreating((c) => !c)}>
            {creating ? "Close" : "Add dealer"}
          </button>
        )}
      </div>

      {creating && (
        <form className="cat-card" onSubmit={create} noValidate>
          <h2>New dealer and first login</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="d-company">Company *</label>
              <input id="d-company" className="input" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} />
              <FieldError errors={errors} k="company" />
            </div>
            <div className="field">
              <label htmlFor="d-phone">Phone</label>
              <input id="d-phone" className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
              <FieldError errors={errors} k="phone" />
            </div>
            <div className="field">
              <label htmlFor="d-gst">GST number</label>
              <input id="d-gst" className="input" value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })} />
              <FieldError errors={errors} k="gst" />
            </div>
            <div className="field wide">
              <label htmlFor="d-address">Delivery address *</label>
              <textarea id="d-address" className="input" rows={3} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
              <FieldError errors={errors} k="address" />
            </div>
            <div className="field">
              <label htmlFor="d-lname">Login: person's name *</label>
              <input id="d-lname" className="input" value={f.login.name} onChange={(e) => setLogin({ name: e.target.value })} />
              <FieldError errors={errors} k="login.name" />
            </div>
            <div className="field">
              <label htmlFor="d-lemail">Login: email *</label>
              <input id="d-lemail" type="email" className="input" value={f.login.email} onChange={(e) => setLogin({ email: e.target.value })} />
              <FieldError errors={errors} k="login.email" />
              <FieldError errors={errors} k="email" />
            </div>
            <div className="field">
              <label htmlFor="d-lpass">Login: temporary password * (min 10 characters)</label>
              <input id="d-lpass" type="text" autoComplete="off" className="input" value={f.login.password} onChange={(e) => setLogin({ password: e.target.value })} />
              <FieldError errors={errors} k="login.password" />
            </div>
          </div>
          <div className="row-actions" style={{ marginTop: "1rem" }}>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Creating…" : "Create dealer"}
            </button>
          </div>
        </form>
      )}

      <form
        className="queue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(search.trim());
        }}
      >
        <div className="field grow">
          <label htmlFor="dl-search">Company or GST</label>
          <input id="dl-search" className="input" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="dl-status">Status</label>
          <select id="dl-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      {loading && !data && <Skeleton lines={5} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {!loading && !error && dealers.length === 0 && <EmptyView title="No dealers" text="Nothing matches these filters." />}

      {dealers.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr>
                <th>Company</th>
                <th>GST</th>
                <th>Phone</th>
                <th>Logins</th>
                <th>Orders</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {dealers.map((d) => (
                <tr key={d.id}>
                  <td data-label="Company"><strong>{d.company}</strong></td>
                  <td data-label="GST">{d.gst || "—"}</td>
                  <td data-label="Phone">{d.phone || "—"}</td>
                  <td data-label="Logins">{d.logins}</td>
                  <td data-label="Orders">{d.orders}</td>
                  <td data-label="Status"><span className={`pill ${d.status === "active" ? "" : "off"}`}>{d.status === "active" ? "Active" : "Suspended"}</span></td>
                  <td data-label="Action"><Link className="btn btn-outline btn-sm" to={`/admin/dealers/${d.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------- detail ----------
export function AdminDealerDetail() {
  const { id } = useParams();
  const toast = useToast();
  const { data, error, loading, retry } = useApi(`/admin/dealers/${id}`);
  const [f, setF] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [newLogin, setNewLogin] = useState(null);
  const [pw, setPw] = useState({}); // userId -> new password being typed

  if (loading && !data) return <Skeleton lines={6} />;
  if (error) return <ErrorView message={error} onRetry={retry} />;
  const { dealer, users, orders, canEdit, canManageLogins } = data;
  const form = f || dealer;

  const run = async (fn, okMsg) => {
    setBusy(true);
    setErrors({});
    try {
      await fn();
      toast(okMsg);
      setF(null);
      retry();
    } catch (e) {
      setErrors(e.details || {});
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const save = (e) => {
    e.preventDefault();
    run(() => api.put(`/admin/dealers/${id}`, form), "Dealer details saved.");
  };
  const toggleStatus = () => {
    const suspend = dealer.status === "active";
    const ok = window.confirm(
      suspend ? "Suspend this dealer? Their people are signed out now and cannot sign in until you reactivate." : "Reactivate this dealer?"
    );
    if (ok) run(() => api.post(`/admin/dealers/${id}/status`, { status: suspend ? "suspended" : "active" }), suspend ? "Dealer suspended." : "Dealer reactivated.");
  };

  return (
    <>
      <div className="page-head">
        <h1>{dealer.company}</h1>
        <div className="row-actions">
          <span className={`pill ${dealer.status === "active" ? "" : "off"}`}>{dealer.status === "active" ? "Active" : "Suspended"}</span>
          {canEdit && (
            <button type="button" className={`btn btn-outline ${dealer.status === "active" ? "btn-danger" : ""}`} onClick={toggleStatus} disabled={busy}>
              {dealer.status === "active" ? "Suspend" : "Reactivate"}
            </button>
          )}
          <Link className="btn btn-outline" to="/admin/dealers">Back</Link>
        </div>
      </div>

      <form className="cat-card" onSubmit={save} noValidate>
        <h2>Company details</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="e-company">Company *</label>
            <input id="e-company" className="input" disabled={!canEdit} value={form.company} onChange={(e) => setF({ ...form, company: e.target.value })} />
            <FieldError errors={errors} k="company" />
          </div>
          <div className="field">
            <label htmlFor="e-phone">Phone</label>
            <input id="e-phone" className="input" disabled={!canEdit} value={form.phone} onChange={(e) => setF({ ...form, phone: e.target.value })} />
            <FieldError errors={errors} k="phone" />
          </div>
          <div className="field">
            <label htmlFor="e-gst">GST number</label>
            <input id="e-gst" className="input" disabled={!canEdit} value={form.gst} onChange={(e) => setF({ ...form, gst: e.target.value })} />
            <FieldError errors={errors} k="gst" />
          </div>
          <div className="field wide">
            <label htmlFor="e-address">Delivery address *</label>
            <textarea id="e-address" className="input" rows={3} disabled={!canEdit} value={form.address} onChange={(e) => setF({ ...form, address: e.target.value })} />
            <FieldError errors={errors} k="address" />
          </div>
        </div>
        {canEdit && (
          <div className="row-actions" style={{ marginTop: "1rem" }}>
            <button className="btn btn-primary" type="submit" disabled={busy || !f}>Save details</button>
          </div>
        )}
        <p className="muted">Changes apply to new orders. Orders already submitted keep the address they were sent with.</p>
      </form>

      <div className="cat-card">
        <h2>Logins</h2>
        {users.length === 0 && <p className="muted">No logins yet.</p>}
        {users.map((u) => (
          <div key={u.id} style={{ marginBottom: "1rem" }}>
            <div className="row-actions">
              <strong>{u.name}</strong>
              <span>{u.email}</span>
              <span className={`pill ${u.active ? "" : "off"}`}>{u.active ? "Enabled" : "Disabled"}</span>
              {canManageLogins && (
                <button type="button" className="btn btn-outline btn-sm" disabled={busy}
                  onClick={() => run(() => api.post(`/admin/users/${u.id}/active`, { active: !u.active }), u.active ? "Login disabled." : "Login enabled.")}>
                  {u.active ? "Disable" : "Enable"}
                </button>
              )}
            </div>
            {canManageLogins && (
              <div className="row-actions" style={{ marginTop: ".4rem" }}>
                <input className="input" style={{ maxWidth: 260 }} autoComplete="off" aria-label={`New password for ${u.email}`} placeholder="New password (min 10)"
                  value={pw[u.id] || ""} onChange={(e) => setPw({ ...pw, [u.id]: e.target.value })} />
                <button type="button" className="btn btn-outline btn-sm" disabled={busy || (pw[u.id] || "").length < 10}
                  onClick={() => run(async () => { await api.post(`/admin/users/${u.id}/password`, { password: pw[u.id] }); setPw({ ...pw, [u.id]: "" }); }, "Password reset. They are signed out everywhere.")}>
                  Reset password
                </button>
              </div>
            )}
          </div>
        ))}

        {canManageLogins && (
          newLogin ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => { await api.post(`/admin/dealers/${id}/logins`, newLogin); setNewLogin(null); }, "Login added.");
              }}
              noValidate
            >
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="n-name">Name *</label>
                  <input id="n-name" className="input" value={newLogin.name} onChange={(e) => setNewLogin({ ...newLogin, name: e.target.value })} />
                  <FieldError errors={errors} k="name" />
                </div>
                <div className="field">
                  <label htmlFor="n-email">Email *</label>
                  <input id="n-email" type="email" className="input" value={newLogin.email} onChange={(e) => setNewLogin({ ...newLogin, email: e.target.value })} />
                  <FieldError errors={errors} k="email" />
                </div>
                <div className="field">
                  <label htmlFor="n-pass">Temporary password * (min 10)</label>
                  <input id="n-pass" autoComplete="off" className="input" value={newLogin.password} onChange={(e) => setNewLogin({ ...newLogin, password: e.target.value })} />
                  <FieldError errors={errors} k="password" />
                </div>
              </div>
              <div className="row-actions" style={{ marginTop: ".75rem" }}>
                <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>Add login</button>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => setNewLogin(null)}>Cancel</button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setNewLogin({ name: "", email: "", password: "" })}>
              Add another login
            </button>
          )
        )}
        <p className="muted">Whether one company may have several logins is still an open business decision (README, decision 1).</p>
      </div>

      <div className="cat-card">
        <h2>Recent orders</h2>
        {orders.length === 0 ? (
          <p className="muted">No submitted orders yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="lines-table data-table">
              <thead><tr><th>Reference</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td data-label="Reference"><strong>{o.reference}</strong></td>
                    <td data-label="Submitted">{fmtDateTime(o.submittedAt)}</td>
                    <td data-label="Status"><StatusBadge status={o.status} /></td>
                    <td data-label="Action"><Link className="btn btn-outline btn-sm" to={`/admin/orders/${o.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">Dealer since {fmtDate(dealer.createdAt)}.</p>
      </div>
    </>
  );
}
