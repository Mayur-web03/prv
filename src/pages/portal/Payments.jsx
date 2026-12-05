import { Link } from "react-router-dom";
import useApi from "../../hooks/useApi";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import { fmtDate } from "../../utils/format";
import { money } from "../../utils/money";

export const MODE_LABEL = { upi: "UPI", neft: "NEFT", rtgs: "RTGS", imps: "IMPS", cheque: "Cheque", cash: "Cash" };

export default function Payments() {
  const { data, error, loading, retry } = useApi("/dealer/payments");
  const list = data?.payments || [];
  return (
    <>
      <div className="page-head">
        <h1>Payments</h1>
      </div>
      {loading && <Skeleton lines={4} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && list.length === 0 && <EmptyView title="No payments yet" text="Payments we receive will appear here." />}
      {list.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr><th>Received on</th><th>Invoice</th><th>Amount</th><th>Mode</th><th>Reference</th><th /></tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td data-label="Received on">{fmtDate(p.receivedOn)}</td>
                  <td data-label="Invoice"><strong>{p.invoiceNo}</strong></td>
                  <td data-label="Amount">{money(p.amount)}</td>
                  <td data-label="Mode">{MODE_LABEL[p.mode] || p.mode}</td>
                  <td data-label="Reference">{p.referenceNo || p.upiId || "-"}</td>
                  <td data-label="Action">
                    <Link className="btn btn-outline btn-sm" to={`/dealer-portal/invoices/${p.invoiceId}`}>Invoice</Link>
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