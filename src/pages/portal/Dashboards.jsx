import { Link } from "react-router-dom";
import { api } from "../../api/client";
import useApi from "../../hooks/useApi";
import { useAuth } from "../../auth/useAuth";
import { ROLES } from "../../auth/roles";
import { useToast } from "../../components/ui/useToast";
import { EmptyView, ErrorView, Skeleton } from "../../components/ui/StateViews";
import StatusBadge from "../../components/orders/StatusBadge";
import { fmtDate, fmtDateTime } from "../../utils/format";

const money = (paise) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format((paise || 0) / 100);

function Cards({ items }) {
  return (
    <div className="card-grid">
      {items.map((c) => (
        <div className="stat-card" key={c.label}>
          <span className="stat-label">{c.label}</span>
          <strong className="stat-value">{c.value}</strong>
        </div>
      ))}
    </div>
  );
}

// Latest updates from PRV about the dealer's orders and payments.
function Notifications() {
  const toast = useToast();
  const { data, error, loading, retry } = useApi("/dealer/notifications");
  const list = data?.notifications || [];

  const markRead = async () => {
    try {
      await api.post("/dealer/notifications/read");
      retry();
    } catch (e) {
      toast(e.message, "error");
    }
  };

  const notifTarget = (n) => {
    if (n.kind === "payment") {
      return n.invoiceId ? `/dealer-portal/invoices/${n.invoiceId}` : "/dealer-portal/billing";
    }
    return `/dealer-portal/orders/${n.orderId}`;
  };

  return (
    <section className="panel" aria-labelledby="notif-h">
      <div className="page-head tight">
        <h2 id="notif-h">
          Recent updates {data?.unread > 0 && <span className="badge">{data.unread} new</span>}
        </h2>
        {data?.unread > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={markRead}>
            Mark all as read
          </button>
        )}
      </div>
      {loading && !data && <Skeleton lines={3} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {!loading && !error && list.length === 0 && <p className="muted">No updates yet. Order progress shows up here.</p>}
      {list.length > 0 && (
        <ul className="notif-list">
          {list.map((n) => (
            <li key={n.id} className={n.read ? "" : "is-new"}>
              <Link to={notifTarget(n)}>{n.message}</Link>
              <small className="muted">{fmtDateTime(n.createdAt)}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DealerDashboard() {
  const { user } = useAuth();
  const { data, error, loading, retry } = useApi("/dealer/summary");

  return (
    <>
      <div className="page-head">
        <h1>{user.company}</h1>
        <Link to="/dealer-portal/orders/new" className="btn btn-primary">
          Place New Order
        </Link>
      </div>
      {loading && <Skeleton lines={3} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && (
        <Cards
          items={[
            { label: "Outstanding", value: money(data.outstanding) },
            { label: "Next due date", value: data.nextDueDate ? fmtDate(data.nextDueDate) : "None" },
            { label: "Orders this month", value: data.ordersThisMonth },
            { label: "Pending approval", value: data.pendingApproval },
            { label: "Processing", value: data.processing },
            { label: "Dispatched", value: data.dispatched },
          ]}
        />
      )}
      <Notifications />
    </>
  );
}

// A short list of the orders that need attention, for the admin dashboard.
function QueuePreview({ status, title, to }) {
  const { data, error, loading, retry } = useApi(`/admin/orders?status=${status}`);
  const rows = (data?.orders || []).slice(0, 6);
  return (
    <section className="panel">
      <div className="page-head tight">
        <h2>{title}</h2>
        <Link to={to} className="btn btn-outline btn-sm">
          View all
        </Link>
      </div>
      {loading && !data && <Skeleton lines={3} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {!loading && !error && rows.length === 0 && <EmptyView title="All clear" text="Nothing waiting here." />}
      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="lines-table data-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Dealer</th>
                <th>Submitted</th>
                <th>Items</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td data-label="Reference">
                    <strong>{o.reference}</strong>
                  </td>
                  <td data-label="Dealer">{o.dealer}</td>
                  <td data-label="Submitted">{fmtDateTime(o.submittedAt)}</td>
                  <td data-label="Items">{o.itemCount}</td>
                  <td data-label="Status">
                    <StatusBadge status={o.status} />
                  </td>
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
    </section>
  );
}

export function AdminDashboard() {
  const { user } = useAuth();
  const { data, error, loading, retry } = useApi("/admin/summary");
  const reviewer = [ROLES.SUPER_ADMIN, ROLES.ORDER_MANAGER].includes(user.role);
  const dispatcher = [ROLES.SUPER_ADMIN, ROLES.DISPATCH].includes(user.role);

  return (
    <>
      <div className="page-head">
        <h1>Today's operations</h1>
      </div>
      {loading && <Skeleton lines={3} />}
      {error && <ErrorView message={error} onRetry={retry} />}
      {data && (
        <Cards
          items={[
            { label: "New orders today", value: data.newToday },
            { label: "Pending approval", value: data.pendingApproval },
            { label: "Needs clarification", value: data.needsClarification },
            { label: "Approved / confirmed", value: data.approved },
            { label: "Processing", value: data.processing },
            { label: "Ready for dispatch", value: data.readyForDispatch },
            { label: "Dispatched today", value: data.dispatchedToday },
            { label: "Overdue invoices", value: data.overdueInvoices },
          ]}
        />
      )}
      {reviewer && <QueuePreview status="pending_approval" title="Approval queue" to="/admin/orders" />}
      {dispatcher && <QueuePreview status="ready_for_dispatch" title="Dispatch queue" to="/admin/dispatch" />}
    </>
  );
}

export function Placeholder({ title, phase }) {
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
      </div>
      <div className="state-view">
        <h3>Coming in Phase {phase}</h3>
        <p>This screen is routed and protected, and will be built in that phase.</p>
      </div>
    </>
  );
}