import { useState } from "react";
import { Link } from "react-router-dom";
import useApi from "../../hooks/useApi";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import StatusBadge from "../../components/orders/StatusBadge";
import { STATUS } from "../../utils/orderStatus";
import { fmtDateTime } from "../../utils/format";

const INPUT_LABEL = { typed: "Typed", image: "Photo", mixed: "Typed + photo" };

// Shared queue table. "Orders" and "Dispatch" are the same list with different status options.
function Queue({ title, options, defaultStatus, allLabel }) {
  const [status, setStatus] = useState(defaultStatus);
  const [date, setDate] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");

  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (date) qs.set("date", date);
  if (q) qs.set("q", q);
  const { data, error, loading, retry } = useApi(`/admin/orders${qs.toString() ? `?${qs}` : ""}`);
  const orders = data?.orders || [];
  const filtered = !!(status !== defaultStatus || date || q);

  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        <button type="button" className="btn btn-outline" onClick={retry} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <form
        className="queue-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(search.trim());
        }}
      >
        <div className="field">
          <label htmlFor="q-status">Status</label>
          <select id="q-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {allLabel && <option value="">{allLabel}</option>}
            {options.map((s) => (
              <option key={s} value={s}>
                {STATUS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="q-date">Submitted on</label>
          <input id="q-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field grow">
          <label htmlFor="q-search">Dealer or order reference</label>
          <input
            id="q-search"
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. Sharma or PRV-20261201"
          />
        </div>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
        {filtered && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setStatus(defaultStatus);
              setDate("");
              setSearch("");
              setQ("");
            }}
          >
            Reset
          </button>
        )}
      </form>

      {loading && !data && <Skeleton lines={5} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {!loading && !error && orders.length === 0 && (
        <EmptyView
          title="Nothing here"
          text={filtered ? "No orders match these filters." : "No orders in this stage right now."}
        />
      )}

      {orders.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Dealer</th>
                <th>Submitted</th>
                <th>Items</th>
                <th>Input</th>
                <th>Status</th>
                <th>Reviewer</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td data-label="Reference">
                    <strong>{o.reference}</strong>
                  </td>
                  <td data-label="Dealer">{o.dealer}</td>
                  <td data-label="Submitted">{fmtDateTime(o.submittedAt)}</td>
                  <td data-label="Items">{o.itemCount}</td>
                  <td data-label="Input">{INPUT_LABEL[o.inputType] || o.inputType}</td>
                  <td data-label="Status">
                    <StatusBadge status={o.status} />
                  </td>
                  <td data-label="Reviewer">{o.reviewer || "—"}</td>
                  <td data-label="Action">
                    <Link className="btn btn-outline btn-sm" to={`/admin/orders/${o.id}`}>
                      Open
                    </Link>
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

export default function AdminOrders() {
  return (
    <Queue
      title="Orders"
      defaultStatus="pending_approval"
      allLabel="All orders"
      options={[
        "pending_approval",
        "needs_clarification",
        "approved",
        "processing",
        "ready_for_dispatch",
        "dispatched",
        "delivered",
        "rejected",
        "cancelled",
      ]}
    />
  );
}

export function AdminDispatch() {
  return (
    <Queue
      title="Dispatch"
      defaultStatus="ready_for_dispatch"
      options={["processing", "ready_for_dispatch", "dispatched", "delivered"]}
    />
  );
}

