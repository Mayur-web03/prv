// DEV-ONLY mock backend. Replace with a real server before any real data.
import { ApiError } from "./client.js";
import { handleOrders, readOrders } from "./mockOrders.js";

const USERS = [
  { id: "u1", email: "dealer@prv.test", password: "dealer123", name: "Sharma Sanitary", role: "dealer", dealerId: "d1", company: "Sharma Sanitary Traders" },
  { id: "u2", email: "admin@prv.test", password: "admin123", name: "Super Admin", role: "super_admin" },
  { id: "u3", email: "orders@prv.test", password: "orders123", name: "Order Manager", role: "order_manager" },
  { id: "u4", email: "accounts@prv.test", password: "accounts123", name: "Accounts", role: "accounts" },
];

const KEY = "prv_mock_session";
const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const publicUser = ({ password, ...u }) => u;

const getSession = () => {
  try {
    const id = sessionStorage.getItem(KEY);
    return USERS.find((u) => u.id === id) || null;
  } catch {
    return null;
  }
};

const today = () => new Date().toDateString();
const sameDay = (iso) => !!iso && new Date(iso).toDateString() === today();
const sameMonth = (iso) => {
  if (!iso) return false;
  const d = new Date(iso);
  const n = new Date();
  return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear();
};
const count = (list, status) => list.filter((o) => o.status === status).length;

export async function mockHandle(method, path, body) {
  await wait();
  const user = getSession();

  if (method === "POST" && path === "/auth/login") {
    const found = USERS.find(
      (u) => u.email === String(body.email).trim().toLowerCase() && u.password === body.password
    );
    if (!found) throw new ApiError(401, "Incorrect email or password.");
    // Area check mirrors what the real server must enforce.
    const isAdmin = found.role !== "dealer";
    if (body.area === "admin" && !isAdmin) throw new ApiError(403, "This account is not a staff account.");
    if (body.area === "dealer" && isAdmin) throw new ApiError(403, "Please use the staff login.");
    sessionStorage.setItem(KEY, found.id);
    return { user: publicUser(found) };
  }

  if (method === "GET" && path === "/auth/me") {
    if (!user) throw new ApiError(401, "Not signed in.");
    return { user: publicUser(user) };
  }

  if (method === "POST" && path === "/auth/logout") {
    sessionStorage.removeItem(KEY);
    return { ok: true };
  }

  // Everything below needs a signed-in user.
  if (!user) throw new ApiError(401, "Not signed in.");

  // Dealer ordering (drafts, submit, list, detail). Checks the role itself.
  const orderResult = await handleOrders(method, path, body, user);
  if (orderResult !== undefined) return orderResult;

  if (method === "GET" && path === "/dealer/summary") {
    if (user.role !== "dealer") throw new ApiError(403, "Forbidden.");
    const mine = readOrders().filter((o) => !o.dealerId || o.dealerId === user.dealerId);
    return {
      outstanding: 0, // real value arrives with billing (Phase 5)
      nextDueDate: null,
      ordersThisMonth: mine.filter((o) => o.status !== "draft" && sameMonth(o.submittedAt)).length,
      pendingApproval: count(mine, "pending_approval"),
      processing: count(mine, "processing"),
      dispatched: count(mine, "dispatched"),
    };
  }

  if (method === "GET" && path === "/admin/summary") {
    if (user.role === "dealer") throw new ApiError(403, "Forbidden.");
    const all = readOrders();
    return {
      newToday: all.filter((o) => sameDay(o.submittedAt)).length,
      pendingApproval: count(all, "pending_approval"),
      needsClarification: count(all, "needs_clarification"),
      approved: count(all, "approved"),
      processing: count(all, "processing"),
      readyForDispatch: count(all, "ready_for_dispatch"),
      dispatchedToday: all.filter((o) => o.status === "dispatched" && sameDay(o.updatedAt)).length,
      overdueInvoices: 0, // real value arrives with billing (Phase 5)
    };
  }

  throw new ApiError(404, "Not found.");
}
