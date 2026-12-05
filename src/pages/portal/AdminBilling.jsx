import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import useApi from "../../hooks/useApi";
import { useToast } from "../../components/ui/useToast";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import { fmtDate } from "../../utils/format";
import { money } from "../../utils/money";
import { InvoiceBadge } from "./Billing";

const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function AdminBilling() {
  const { data, error, loading, retry } = useApi("/admin/billing");
  const list = data?.dealers || [];
  return (
    <>
      <div className="page-head">
        <h1>Billing &amp; dues</h1>
        <Link to="/admin/invoices" className="btn btn-primary">Invoices</Link>
      </div>
      {loading && <Skeleton lines={4} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && list.length === 0 && <EmptyView title="No dealers yet" text="Add a dealer first." />}
      {list.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr><th>Dealer</th><th>Outstanding</th><th>Overdue</th><th>Next due</th><th /></tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id}>
                  <td data-label="Dealer"><strong>{d.company}</strong></td>
                  <td data-label="Outstanding">{money(d.outstanding)}</td>
                  <td data-label="Overdue">{money(d.overdue)}</td>
                  <td data-label="Next due">{d.nextDue ? fmtDate(d.nextDue) : "-"}</td>
                  <td data-label="Action">
                    <Link className="btn btn-outline btn-sm" to={`/admin/invoices?dealerId=${d.id}`}>Invoices</Link>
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

export function AdminInvoices() {
  const toast = useToast();
  const [params] = useSearchParams();
  const dealerId = params.get("dealerId") || "";
  const [filter, setFilter] = useState("");
  const qs = new URLSearchParams();
  if (dealerId) qs.set("dealerId", dealerId);
  if (filter) qs.set("filter", filter);
  const { data, error, loading, retry } = useApi(`/admin/invoices${qs.toString() ? `?${qs}` : ""}`);
  const dealers = useApi("/admin/dealers");
  const list = data?.invoices || [];

  const blank = { dealerId, invoiceNo: "", amount: "", invoiceDate: today(), dueDate: "", note: "", fileId: "" };
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [importMsg, setImportMsg] = useState("");
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const importPdf = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.type !== "application/pdf") return toast("Please choose a PDF file.", "error");
    if (file.size > 3 * 1024 * 1024) return toast("PDF must be under 3 MB.", "error");
    setReading(true);
    setImportMsg("");
    try {
      const b64 = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(",")[1]);
        fr.onerror = reject;
        fr.readAsDataURL(file);
      });
      const r = await api.post("/admin/invoices/extract", { pdf: b64 });
      const f = r.fields || {};
      setForm((cur) => ({
        ...cur,
        fileId: r.fileId,
        invoiceNo: f.invoiceNo || cur.invoiceNo,
        amount: f.amount || cur.amount,
        invoiceDate: f.invoiceDate || cur.invoiceDate,
        dealerId: f.dealerId || cur.dealerId,
      }));
      setImportMsg(r.message || "Details filled from the PDF. Please check every field before saving.");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setReading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await api.post("/admin/invoices", form);
      toast("Invoice created.");
      setForm({ ...blank, dealerId: form.dealerId });
      setImportMsg("");
      retry();
    } catch (err) {
      setErrors(err.details || {});
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (inv) => {
    const reason = window.prompt(`Cancel ${inv.invoiceNo}? Enter a reason:`);
    if (!reason) return;
    try {
      await api.post(`/admin/invoices/${inv.id}/cancel`, { reason });
      toast("Invoice cancelled.");
      retry();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>Invoices</h1>
      </div>

      <section className="panel">
        <h2>New invoice</h2>
        <div className="form-row">
          <label>Import from PDF (optional)
            <input className="input" type="file" accept="application/pdf" onChange={importPdf} disabled={reading} />
          </label>
          {reading && <small className="muted">Reading PDF…</small>}
          {importMsg && <small className="muted">{importMsg}</small>}
          {form.fileId && <small className="muted">PDF attached.</small>}
        </div>
        <form onSubmit={submit} className="form-grid">
          <label>Dealer
            <select className="input" value={form.dealerId} onChange={set("dealerId")}>
              <option value="">Select dealer</option>
              {(dealers.data?.dealers || []).filter((d) => d.status === "active").map((d) => (
                <option key={d.id} value={d.id}>{d.company}</option>
              ))}
            </select>
            {errors.dealerId && <small className="form-error">{errors.dealerId}</small>}
          </label>
          <label>Bill number (blank = auto)
            <input className="input" maxLength={40} value={form.invoiceNo} onChange={set("invoiceNo")} />
            {errors.invoiceNo && <small className="form-error">{errors.invoiceNo}</small>}
          </label>
          <label>Amount (₹)
            <input className="input" type="number" min="0" step="0.01" value={form.amount} onChange={set("amount")} />
            {errors.amount && <small className="form-error">{errors.amount}</small>}
          </label>
          <label>Invoice date
            <input className="input" type="date" value={form.invoiceDate} onChange={set("invoiceDate")} />
          </label>
          <label>Due date
            <input className="input" type="date" value={form.dueDate} onChange={set("dueDate")} />
            {errors.dueDate && <small className="form-error">{errors.dueDate}</small>}
          </label>
          <label>Note (optional)
            <input className="input" maxLength={500} value={form.note} onChange={set("note")} />
          </label>
          <button className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Create invoice"}</button>
        </form>
      </section>

      <div className="filter-row">
        <label htmlFor="inv-filter">Show</label>
        <select id="inv-filter" className="input" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All</option>
          <option value="open">Open</option>
          <option value="overdue">Overdue</option>
          <option value="cancelled">Cancelled</option>
        </select>
        {dealerId && <Link to="/admin/invoices" className="btn btn-outline btn-sm">Clear dealer filter</Link>}
      </div>

      {loading && !data && <Skeleton lines={4} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && list.length === 0 && <EmptyView title="No invoices" text="Nothing matches this view." />}
      {list.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr><th>Invoice</th><th>Dealer</th><th>Due</th><th>Amount</th><th>Outstanding</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td data-label="Invoice"><strong>{i.invoiceNo}</strong></td>
                  <td data-label="Dealer">{i.dealer}</td>
                  <td data-label="Due">{fmtDate(i.dueDate)}</td>
                  <td data-label="Amount">{money(i.amount)}</td>
                  <td data-label="Outstanding">{money(i.outstanding)}</td>
                  <td data-label="Status"><InvoiceBadge invoice={i} /></td>
                  <td data-label="Action">
                    {i.hasFile && <a className="btn btn-outline btn-sm" href={`/api/admin/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>}
                    {i.status === "open" && i.paid === 0 && (
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => cancel(i)}>Cancel</button>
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
