import { Link, useParams } from "react-router-dom";
import useApi from "../../hooks/useApi";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import { fmtDate } from "../../utils/format";
import { money } from "../../utils/money";

export function InvoiceBadge({ invoice }) {
  let tone = "open";
  let label = "Open";
  if (invoice.status === "cancelled") {
    tone = "cancelled";
    label = "Cancelled";
  } else if (invoice.overdue) {
    tone = "overdue";
    label = "Overdue";
  } else if (invoice.outstanding <= 0) {
    tone = "paid";
    label = "Paid";
  } else if (invoice.paid > 0) {
    tone = "partly";
    label = "Partly paid";
  }
  return <span className={`badge badge-${tone}`}>{label}</span>;
}

export default function Billing() {
  const { data, error, loading, retry } = useApi("/dealer/invoices");
  const list = data?.invoices || [];
  return (
    <>
      <div className="page-head">
        <h1>Billing &amp; Dues</h1>
      </div>
      {loading && <Skeleton lines={4} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && (
        <div className="card-grid">
          <div className="stat-card">
            <span className="stat-label">Outstanding</span>
            <strong className="stat-value">{money(data.totals.outstanding)}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Overdue</span>
            <strong className="stat-value">{money(data.totals.overdue)}</strong>
          </div>
        </div>
      )}
      {data && list.length === 0 && <EmptyView title="No invoices yet" text="Your invoices will appear here." />}
      {list.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr><th>Invoice</th><th>Date</th><th>Due</th><th>Amount</th><th>Outstanding</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td data-label="Invoice"><strong>{i.invoiceNo}</strong></td>
                  <td data-label="Date">{fmtDate(i.invoiceDate)}</td>
                  <td data-label="Due">{fmtDate(i.dueDate)}</td>
                  <td data-label="Amount">{money(i.amount)}</td>
                  <td data-label="Outstanding">{money(i.outstanding)}</td>
                  <td data-label="Status"><InvoiceBadge invoice={i} /></td>
                  <td data-label="Action">
                    <Link className="btn btn-outline btn-sm" to={`/dealer-portal/invoices/${i.id}`}>View</Link>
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

export function InvoiceDetail() {
  const { id } = useParams();
  const { data, error, loading, retry } = useApi(`/dealer/invoices/${id}`);
  const i = data?.invoice;
  return (
    <>
      <div className="page-head">
        <h1>{i ? i.invoiceNo : "Invoice"}</h1>
        <Link to="/dealer-portal/billing" className="btn btn-outline">Back to billing</Link>
      </div>
      {loading && <Skeleton lines={4} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {i && (
        <section className="panel">
          <dl className="detail-list">
            <dt>Status</dt><dd><InvoiceBadge invoice={i} /></dd>
            <dt>Invoice date</dt><dd>{fmtDate(i.invoiceDate)}</dd>
            <dt>Due date</dt><dd>{fmtDate(i.dueDate)}</dd>
            <dt>Amount</dt><dd>{money(i.amount)}</dd>
            <dt>Paid</dt><dd>{money(i.paid)}</dd>
            <dt>Outstanding</dt><dd>{money(i.outstanding)}</dd>
            {i.orderRef && (<><dt>Order</dt><dd>{i.orderRef}</dd></>)}
            {i.note && (<><dt>Note</dt><dd>{i.note}</dd></>)}
          </dl>
        </section>
      )}
    </>
  );
}