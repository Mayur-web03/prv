import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { API_BASE, api } from "../../api/client";
import useApi from "../../hooks/useApi";
import { useToast } from "../../components/ui/useToast";
import { ErrorView, Skeleton } from "../../components/ui/StateViews";
import StatusBadge from "../../components/orders/StatusBadge";
import useProducts from "../../hooks/useProducts";
import { newRow } from "../../utils/parseOrderText";
import { UNITS, normUnit, unitLabel } from "../../utils/units";
import { fmtDate, fmtDateTime } from "../../utils/format";
import { statusLabel } from "../../utils/orderStatus";

const todayIso = () => new Date().toISOString().slice(0, 10);
const INPUT_LABEL = { typed: "Typed", image: "Photo", mixed: "Typed + photo" };

const CONFIRM_TEXT = {
  approve: "Approve this order? The dealer is notified and the order becomes officially confirmed. Prices are added at invoicing.",
  start_processing: "Start processing this order?",
  ready_for_dispatch: "Mark this order as packed and ready for dispatch?",
  deliver: "Confirm that this order was delivered? Your name and the time are recorded.",
};

export default function AdminOrderReview() {
  const { id } = useParams();
  const toast = useToast();
  const { products } = useProducts();
  const productNames = [...new Set(products.map((p) => p.name))];
  const { data, error, loading, retry } = useApi(`/admin/orders/${id}`);
  const order = data?.order;

  const [items, setItems] = useState([]);
  const [adminNote, setAdminNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(null); // the action being confirmed
  const [form, setForm] = useState({ text: "", transporter: "", trackingNo: "", dispatchDate: todayIso(), note: "" });
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState("");
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!order) return;
    setItems(order.items);
    setAdminNote(order.adminNote);
    setDirty(false);
  }, [order]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (pending && !d.open) d.showModal();
    if (!pending && d.open) d.close();
  }, [pending]);

  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  if (loading && !order) return <Skeleton lines={6} />;
  if (error) return <ErrorView message={error} onRetry={retry} />;
  if (!order) return null;

  const edit = order.canEdit;
  const setItem = (i, patch) => {
    setItems(items.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  const setField = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = () => api.put(`/admin/orders/${id}/review`, { items, adminNote });

  const onSave = async () => {
    setBusy("save");
    try {
      await save();
      toast("Review saved. The order status is unchanged.");
      retry();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const openAction = (a) => {
    setForm({ text: "", transporter: "", trackingNo: "", dispatchDate: todayIso(), note: "" });
    setFormError("");
    setPending(a);
  };

  const confirmAction = async () => {
    const a = pending;
    const body = { action: a.action };
    if (a.input === "message" || a.input === "reason") {
      if (!form.text.trim()) return setFormError(a.input === "message" ? "Write the question for the dealer." : "A reason is required.");
      body[a.input] = form.text;
    }
    if (a.input === "dispatch") {
      if (!form.transporter.trim()) return setFormError("Enter the transporter or courier.");
      Object.assign(body, {
        transporter: form.transporter,
        trackingNo: form.trackingNo,
        dispatchDate: form.dispatchDate,
        note: form.note,
      });
    }
    setBusy("action");
    setFormError("");
    try {
      if (edit && dirty) await save(); // never lose edits made before the decision
      await api.post(`/admin/orders/${id}/action`, body);
      toast(`${a.label}: done.`);
      setPending(null);
      retry();
    } catch (e) {
      setFormError(Array.isArray(e.details) && e.details.length ? `${e.message} ${e.details.join(" ")}` : e.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>{order.reference}</h1>
        <StatusBadge status={order.status} />
      </div>
      <p>
        <Link to="/admin/orders">← Orders</Link>
      </p>

      <div className="review-grid">
        <section className="panel">
          <h2>Dealer and order</h2>
          <dl className="detail-list">
            <dt>Dealer</dt>
            <dd>{order.dealer.name}</dd>
            <dt>Phone</dt>
            <dd>{order.dealer.phone || "—"}</dd>
            <dt>GST number</dt>
            <dd>{order.dealer.gst || "—"}</dd>
            <dt>Delivery address</dt>
            <dd>{order.deliveryAddress || "—"}</dd>
            <dt>Submitted</dt>
            <dd>{fmtDateTime(order.submittedAt)}</dd>
            <dt>Input</dt>
            <dd>{INPUT_LABEL[order.inputType] || order.inputType}</dd>
            <dt>PO / reference</dt>
            <dd>{order.poRef || "—"}</dd>
            <dt>Dealer's notes</dt>
            <dd>{order.notes || "—"}</dd>
            <dt>Reviewer</dt>
            <dd>{order.reviewer || "Not assigned yet"}</dd>
            {order.status === "needs_clarification" && (
              <>
                <dt>Question sent</dt>
                <dd>{order.clarificationMessage}</dd>
              </>
            )}
            {["rejected", "cancelled"].includes(order.status) && (
              <>
                <dt>Reason</dt>
                <dd>{order.reason}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="panel">
          <h2>Source</h2>
          {order.attachmentId ? (
            <a href={`${API_BASE}/admin/uploads/${order.attachmentId}`} target="_blank" rel="noreferrer">
              <img
                className="drop-preview"
                src={`${API_BASE}/admin/uploads/${order.attachmentId}`}
                alt="Photo of the dealer's order list"
              />
            </a>
          ) : (
            <p className="muted">No photo. The dealer typed this order.</p>
          )}
          {order.rawText && (
            <details>
              <summary>Text the dealer typed</summary>
              <pre className="raw-text">{order.rawText}</pre>
            </details>
          )}
          {order.ocrText && (
            <details>
              <summary>Text read from the photo (machine-read, may contain errors)</summary>
              <pre className="raw-text">{order.ocrText}</pre>
            </details>
          )}
        </section>
      </div>

      <section className="panel">
        <h2>Items {edit ? "(editable)" : ""}</h2>
        <datalist id="admin-products">
          {productNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>

        <div className="table-scroll">
          <table className="lines-table admin-items">
            <thead>
              <tr>
                <th>#</th>
                <th>Product (as dealer wrote)</th>
                <th>Catalogue match</th>
                <th>SKU</th>
                <th className="col-qty">Qty</th>
                <th className="col-unit">Unit</th>
                <th>Dealer note</th>
                {edit && <th>Remove</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((r, i) =>
                edit ? (
                  <tr key={r.id || i}>
                    <td data-label="Line">{i + 1}</td>
                    <td data-label="Product">
                      <input className="input" aria-label={`Product, line ${i + 1}`} value={r.name} onChange={(e) => setItem(i, { name: e.target.value })} />
                    </td>
                    <td data-label="Match">
                      <input className="input" list="admin-products" aria-label={`Catalogue match, line ${i + 1}`} value={r.matchName} onChange={(e) => setItem(i, { matchName: e.target.value })} />
                    </td>
                    <td data-label="SKU">
                      <input className="input" aria-label={`SKU, line ${i + 1}`} value={r.sku} onChange={(e) => setItem(i, { sku: e.target.value })} />
                    </td>
                    <td data-label="Qty" className="col-qty">
                      <input className="input input-qty" type="number" min="1" step="1" inputMode="numeric" aria-label={`Quantity, line ${i + 1}`} value={r.quantity} onChange={(e) => setItem(i, { quantity: e.target.value === "" ? "" : Number(e.target.value) })} />
                    </td>
                    <td data-label="Unit" className="col-unit">
                      <select className="input input-unit" aria-label={`Unit, line ${i + 1}`} value={normUnit(r.unit)} onChange={(e) => setItem(i, { unit: e.target.value })}>
                        {UNITS.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Note">
                      <input className="input" aria-label={`Dealer note, line ${i + 1}`} value={r.note} onChange={(e) => setItem(i, { note: e.target.value })} />
                    </td>
                    <td data-label="Remove">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => { setItems(items.filter((_, idx) => idx !== i)); setDirty(true); }}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id || i}>
                    <td data-label="Line">{i + 1}</td>
                    <td data-label="Product">{r.name}</td>
                    <td data-label="Match">{r.matchName || "—"}</td>
                    <td data-label="SKU">{r.sku || "—"}</td>
                    <td data-label="Qty" className="col-qty"><strong>{r.quantity}</strong></td>
                    <td data-label="Unit" className="col-unit">{unitLabel(r.unit)}</td>
                    <td data-label="Note">{r.note || "—"}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>

        {edit && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setItems([...items, newRow({ source: "manual", confirmed: true })]);
              setDirty(true);
            }}
          >
            + Add item
          </button>
        )}
        <p className="muted small">
          Prices, discounts and tax are not part of this step yet. They are added when invoices are built.
        </p>

        {order.originalItems.length > 0 && (
          <details className="original">
            <summary>Original dealer submission ({order.originalItems.length} lines, never changed)</summary>
            <table className="lines-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Product</th>
                  <th>Qty</th>
                  <th>Unit</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {order.originalItems.map((r, i) => (
                  <tr key={i}>
                    <td data-label="Line">{i + 1}</td>
                    <td data-label="Product">{r.name}</td>
                    <td data-label="Qty">{r.quantity}</td>
                    <td data-label="Unit">{unitLabel(r.unit)}</td>
                    <td data-label="Note">{r.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </section>

      {order.dispatch && (
        <section className="panel">
          <h2>Dispatch</h2>
          <dl className="detail-list">
            <dt>Transporter / courier</dt>
            <dd>{order.dispatch.transporter}</dd>
            <dt>LR / tracking number</dt>
            <dd>{order.dispatch.trackingNo || "—"}</dd>
            <dt>Dispatch date</dt>
            <dd>{fmtDate(order.dispatch.dispatchDate)}</dd>
            <dt>Note</dt>
            <dd>{order.dispatch.note || "—"}</dd>
            <dt>Delivered</dt>
            <dd>{order.dispatch.deliveredAt ? fmtDateTime(order.dispatch.deliveredAt) : "Not yet"}</dd>
          </dl>
        </section>
      )}

      <section className="panel">
        <h2>Decision</h2>
        {edit && (
          <div className="field">
            <label htmlFor="admin-note">Internal note (never shown to the dealer)</label>
            <textarea id="admin-note" className="input" rows={2} value={adminNote} onChange={(e) => { setAdminNote(e.target.value); setDirty(true); }} />
          </div>
        )}
        {!edit && order.adminNote && (
          <p>
            <strong>Internal note:</strong> {order.adminNote}
          </p>
        )}
        <div className="action-bar">
          {edit && (
            <button type="button" className="btn btn-outline" onClick={onSave} disabled={!dirty || busy !== ""}>
              {busy === "save" ? "Saving…" : dirty ? "Save review" : "Saved"}
            </button>
          )}
          {order.allowedActions.map((a) => (
            <button
              key={a.action}
              type="button"
              className={`btn ${a.danger ? "btn-danger" : a.primary ? "btn-primary" : "btn-outline"}`}
              onClick={() => openAction(a)}
              disabled={busy !== ""}
            >
              {a.label}
            </button>
          ))}
          {order.allowedActions.length === 0 && (
            <span className="muted">No further actions: this order is {statusLabel(order.status).toLowerCase()}.</span>
          )}
        </div>
        {dirty && <p className="warn-text small">You have unsaved edits. They are saved automatically when you take a decision.</p>}
      </section>

      <section className="panel">
        <h2>History</h2>
        <ol className="timeline">
          {[...order.history].reverse().map((h, i) => (
            <li key={i}>
              <strong>{statusLabel(h.status)}</strong>
              <span className="muted">
                {" "}
                · {fmtDateTime(h.at)}
                {h.actor ? ` · ${h.actor}` : ""}
              </span>
              {h.note && <div>{h.note}</div>}
            </li>
          ))}
        </ol>
      </section>

      <dialog ref={dialogRef} className="confirm-dialog" onClose={() => setPending(null)} aria-labelledby="act-title">
        {pending && (
          <>
            <h2 id="act-title">{pending.label}</h2>
            {CONFIRM_TEXT[pending.action] && <p>{CONFIRM_TEXT[pending.action]}</p>}

            {(pending.input === "message" || pending.input === "reason") && (
              <div className="field">
                <label htmlFor="act-text">
                  {pending.input === "message" ? "Question for the dealer (they will see this)" : "Reason (the dealer will see this)"}
                </label>
                <textarea id="act-text" className="input" rows={4} value={form.text} onChange={setField("text")} />
              </div>
            )}

            {pending.input === "dispatch" && (
              <div className="field">
                <label htmlFor="d-tr">Transporter / courier</label>
                <input id="d-tr" className="input" value={form.transporter} onChange={setField("transporter")} />
                <label htmlFor="d-lr">LR / tracking number</label>
                <input id="d-lr" className="input" value={form.trackingNo} onChange={setField("trackingNo")} />
                <label htmlFor="d-date">Dispatch date</label>
                <input id="d-date" type="date" className="input" value={form.dispatchDate} onChange={setField("dispatchDate")} />
                <label htmlFor="d-note">Dispatch note (optional)</label>
                <input id="d-note" className="input" value={form.note} onChange={setField("note")} />
              </div>
            )}

            {formError && (
              <div className="form-error" role="alert">
                {formError}
              </div>
            )}
            <div className="btn-row">
              <button type="button" className="btn btn-outline" onClick={() => setPending(null)} disabled={busy === "action"}>
                Go back
              </button>
              <button type="button" className={`btn ${pending.danger ? "btn-danger" : "btn-primary"}`} onClick={confirmAction} disabled={busy === "action"}>
                {busy === "action" ? "Working…" : pending.label}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}

