import { useState } from "react";
import { api } from "../../api/client";
import useApi from "../../hooks/useApi";
import { useToast } from "../../components/ui/useToast";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import { fmtDate } from "../../utils/format";
import { money } from "../../utils/money";
import { MODE_LABEL } from "../../utils/payments";

const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const timing = (d) => {
  if (d === 0) return "Paid on the due date";
  const n = Math.abs(d);
  return `${n} day${n === 1 ? "" : "s"} ${d > 0 ? "after" : "before"} due date`;
};

export default function AdminPayments() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const { data, error, loading, retry } = useApi(`/admin/payments${applied ? `?q=${encodeURIComponent(applied)}` : ""}`);
  const dealers = useApi("/admin/dealers");

  const blank = { dealerId: "", invoiceId: "", amount: "", receivedOn: today(), mode: "upi", referenceNo: "", upiId: "", note: "" };
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState([]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const inv = open.find((i) => i.id === form.invoiceId);

  const pickDealer = async (e) => {
    const dealerId = e.target.value;
    setForm({ ...blank, dealerId, receivedOn: form.receivedOn, mode: form.mode });
    setOpen([]);
    if (!dealerId) return;
    try {
      const r = await api.get(`/admin/invoices?dealerId=${dealerId}&filter=open`);
      setOpen(r.invoices || []);
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const pickInvoice = (e) => {
    const picked = open.find((i) => i.id === e.target.value);
    setForm({ ...form, invoiceId: e.target.value, amount: picked ? String(picked.outstanding / 100) : "" });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await api.post("/admin/payments", form);
      toast("Payment recorded. Dealer has been notified.");
      setForm({ ...blank, receivedOn: form.receivedOn, mode: form.mode });
      setOpen([]);
      retry();
    } catch (err) {
      setErrors(err.details || {});
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const reverse = async (p) => {
    const reason = window.prompt(`Reverse payment of ${money(p.amount)} for ${p.invoiceNo}? Enter a reason:`);
    if (!reason) return;
    try {
      await api.post(`/admin/payments/${p.id}/reverse`, { reason });
      toast("Payment reversed.");
      retry();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const list = data?.payments || [];
  return (
    <>
      <div className="page-head">
        <h1>Payments</h1>
      </div>

      <section className="panel">
        <h2>Record received payment</h2>
        <form onSubmit={submit} className="form-grid">
          <label>Dealer
            <select className="input" value={form.dealerId} onChange={pickDealer}>
              <option value="">Select dealer</option>
              {(dealers.data?.dealers || []).map((d) => (
                <option key={d.id} value={d.id}>{d.company}</option>
              ))}
            </select>
          </label>
          <label>Invoice (bill no.)
            <select className="input" value={form.invoiceId} onChange={pickInvoice} disabled={!form.dealerId}>
              <option value="">{form.dealerId && open.length === 0 ? "No open invoices" : "Select invoice"}</option>
              {open.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNo} · due {fmtDate(i.dueDate)} · pending {money(i.outstanding)}
                </option>
              ))}
            </select>
            {errors.invoiceId && <small className="form-error">{errors.invoiceId}</small>}
          </label>
          <label>Amount received (₹)
            <input className="input" type="number" min="0" step="0.01" value={form.amount} onChange={set("amount")} />
            {errors.amount && <small className="form-error">{errors.amount}</small>}
          </label>
          <label>Received on
            <input className="input" type="date" max={today()} value={form.receivedOn} onChange={set("receivedOn")} />
            {errors.receivedOn && <small className="form-error">{errors.receivedOn}</small>}
            {inv && form.receivedOn && <small className="muted">{timing(dayDiff(form.receivedOn, inv.dueDate))}</small>}
          </label>
          <label>Mode
            <select className="input" value={form.mode} onChange={set("mode")}>
              {Object.entries(MODE_LABEL).map(([k, v]) => (<option key={k} value={k}>{v}</option>))}
            </select>
          </label>
          <label>{form.mode === "cash" ? "Reference (optional)" : "UTR / reference / cheque no."}
            <input className="input" maxLength={60} value={form.referenceNo} onChange={set("referenceNo")} />
            {errors.referenceNo && <small className="form-error">{errors.referenceNo}</small>}
          </label>
          {form.mode === "upi" && (
            <label>Payer UPI ID (optional)
              <input className="input" maxLength={80} placeholder="name@bank" value={form.upiId} onChange={set("upiId")} />
              {errors.upiId && <small className="form-error">{errors.upiId}</small>}
            </label>
          )}
          <label>Note (optional)
            <input className="input" maxLength={300} value={form.note} onChange={set("note")} />
          </label>
          <button className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Record payment"}</button>
        </form>
      </section>

      <form className="filter-row" onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); }}>
        <label htmlFor="pay-q">Search</label>
        <input id="pay-q" className="input" placeholder="Reference, UPI ID, bill no. or dealer" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-outline btn-sm">Search</button>
        {applied && <button type="button" className="btn btn-outline btn-sm" onClick={() => { setQ(""); setApplied(""); }}>Clear</button>}
      </form>

      {loading && !data && <Skeleton lines={4} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && list.length === 0 && <EmptyView title="No payments" text="Nothing matches this view." />}
      {list.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr><th>Received</th><th>Invoice</th><th>Dealer</th><th>Amount</th><th>Mode</th><th>Reference / UPI</th><th>Timing</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td data-label="Received">{fmtDate(p.receivedOn)}</td>
                  <td data-label="Invoice"><strong>{p.invoiceNo}</strong></td>
                  <td data-label="Dealer">{p.dealer}</td>
                  <td data-label="Amount">{money(p.amount)}</td>
                  <td data-label="Mode">{MODE_LABEL[p.mode] || p.mode}</td>
                  <td data-label="Reference / UPI">{[p.referenceNo, p.upiId].filter(Boolean).join(" · ") || "-"}</td>
                  <td data-label="Timing">{timing(p.daysLate)}</td>
                  <td data-label="Status">
                    <span className={`badge badge-${p.status}`}>{p.status === "reversed" ? "Reversed" : "Received"}</span>
                  </td>
                  <td data-label="Action">
                    {p.status === "received" && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => reverse(p)}>Reverse</button>
                    )}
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