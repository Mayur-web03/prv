// One serverless function for the whole portal API (/api/auth/*, /api/dealer/*, /api/admin/*).
// A single catch-all keeps you well under Vercel's per-project function limit. Your existing
// files in api/ (contact, dealer enquiry, etc.) keep working: specific files win over this catch-all.
import { ApiError, checkOrigin, readBody, sendJson } from "./lib/http.js";
import { getUser, login, logout, requireUser } from "./lib/auth.js";
import * as orders from "./lib/orders.js";
import * as admin from "./lib/admin.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    checkOrigin(req);

    const url = new URL(req.url, "http://localhost");
    const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "") || "/";
    const query = Object.fromEntries(url.searchParams);
    const body = readBody(req);
    const m = req.method;
    let r;

    // ----- auth (public) -----
    if (m === "POST" && path === "/auth/login") return sendJson(res, 200, await login(req, res, body));
    if (m === "POST" && path === "/auth/logout") return sendJson(res, 200, await logout(req, res));
    if (m === "GET" && path === "/auth/me") {
      const user = await getUser(req);
      if (!user) throw new ApiError(401, "Not signed in.");
      return sendJson(res, 200, { user });
    }

    // ----- everything below needs a signed-in user -----
    const user = await requireUser(req);

    if (m === "GET" && path === "/dealer/summary") return sendJson(res, 200, await orders.dealerSummary(user));
    if (m === "GET" && path === "/admin/summary") return sendJson(res, 200, await orders.adminSummary(user));

    if (m === "GET" && path === "/dealer/orders") return sendJson(res, 200, await orders.listOrders(user, query));
    if (m === "POST" && path === "/dealer/orders") return sendJson(res, 201, await orders.createOrder(user, body));
    if (m === "POST" && path === "/dealer/orders/extract") return sendJson(res, 200, await orders.extract(user, body));

    if ((r = path.match(/^\/dealer\/orders\/([^/]+)\/submit$/)) && m === "POST")
      return sendJson(res, 200, await orders.submitOrder(user, r[1]));
    if ((r = path.match(/^\/dealer\/orders\/([^/]+)\/respond$/)) && m === "POST")
      return sendJson(res, 200, await orders.respondToClarification(user, r[1], body));
    if ((r = path.match(/^\/dealer\/orders\/([^/]+)$/))) {
      if (m === "GET") return sendJson(res, 200, await orders.getOrder(user, r[1]));
      if (m === "PUT") return sendJson(res, 200, await orders.updateOrder(user, r[1], body));
    }

    if (m === "GET" && path === "/dealer/notifications") return sendJson(res, 200, await orders.listNotifications(user));
    if (m === "POST" && path === "/dealer/notifications/read") return sendJson(res, 200, await orders.markNotificationsRead(user));

    // ----- admin: order review, processing, dispatch -----
    if (m === "GET" && path === "/admin/orders") return sendJson(res, 200, await admin.listAdminOrders(user, query));
    if ((r = path.match(/^\/admin\/orders\/([^/]+)\/review$/)) && m === "PUT")
      return sendJson(res, 200, await admin.saveReview(user, r[1], body));
    if ((r = path.match(/^\/admin\/orders\/([^/]+)\/action$/)) && m === "POST")
      return sendJson(res, 200, await admin.performAction(user, r[1], body));
    if ((r = path.match(/^\/admin\/orders\/([^/]+)$/)) && m === "GET")
      return sendJson(res, 200, await admin.getAdminOrder(user, r[1]));

    if ((r = path.match(/^\/(?:dealer|admin)\/uploads\/([^/]+)$/)) && m === "GET")
      return await orders.sendUpload(user, r[1], res);

    throw new ApiError(404, "Not found.");
  } catch (e) {
    if (e instanceof ApiError) return sendJson(res, e.status, { message: e.message, details: e.details });
    console.error("Portal API error:", e?.message); // reason only, never request data
    return sendJson(res, 500, { message: "Something went wrong on our side. Please try again shortly." });
  }
}
