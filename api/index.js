// One serverless function for the whole portal API. Lives at api/index.js (NOT inside api/_lib).
// Helper modules live in api/_lib/ (Vercel never turns underscore folders into functions).
import { ApiError, checkOrigin, readBody, sendJson } from "./_lib/http.js";
import { getUser, login, logout, requestPasswordReset, requireUser, resetPassword } from "./_lib/auth.js";
import { assertId } from "./_lib/orders.js";
import * as orders from "./_lib/orders.js";
import * as admin from "./_lib/admin.js";
import * as products from "./_lib/products.js";
import * as dealers from "./_lib/dealers.js";
import * as billing from "./_lib/billing.js";
import * as invImport from "./_lib/invoiceImport.js";
import * as payments from "./_lib/payments.js";

// Sirf Codespaces ke liye: CODESPACE_NAME Vercel production pe set nahi hota.
function isCodespacesLocal(req) {
  const name = process.env.CODESPACE_NAME;
  if (!name) return false;
  const origin = req.headers.origin;
  const host = String(req.headers.host || "");
  return /^http:\/\/localhost:\d+$/.test(origin || "") &&
    host.startsWith(`${name}-`) && host.endsWith(".app.github.dev");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    console.log("ORIGIN CHECK:", { origin: req.headers.origin, host: req.headers.host, fwd: req.headers["x-forwarded-host"] });
    if (!isCodespacesLocal(req)) checkOrigin(req);

    const url = new URL(req.url, "http://localhost");
    const query = Object.fromEntries(url.searchParams);
    const rewritten = query.__path;
    delete query.__path;
    delete query.path;
    const path = (rewritten ? `/${rewritten}` : url.pathname.replace(/^\/api/, "")).replace(/\/+$/, "") || "/";
    const body = readBody(req);
    const m = req.method;
    console.log("API HIT:", m, req.url, "=> path:", path, "query:", query);
    let r;

    // ----- public catalogue (no sign-in) -----
    if (m === "GET" && path === "/public/products") {
      const data = await products.publicList(query);
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
      return sendJson(res, 200, data);
    }
    if ((r = path.match(/^\/public\/product-images\/([^/]+)$/)) && m === "GET") return await products.publicImage(r[1], res);

    // ----- auth (public) -----
    if (m === "POST" && path === "/auth/login") return sendJson(res, 200, await login(req, res, body));
    if (m === "POST" && path === "/auth/logout") return sendJson(res, 200, await logout(req, res));
    if (m === "POST" && path === "/auth/forgot-password") return sendJson(res, 200, await requestPasswordReset(body));
    if (m === "POST" && path === "/auth/reset-password") return sendJson(res, 200, await resetPassword(req, res, body));
    if (m === "GET" && path === "/auth/me") {
      const user = await getUser(req);
      if (!user) throw new ApiError(401, "Not signed in.");
      return sendJson(res, 200, { user });
    }

    // ----- everything below needs a signed-in user -----
    const user = await requireUser(req);

    if (m === "GET" && path === "/dealer/summary") return sendJson(res, 200, await orders.dealerSummary(user));
    if (m === "GET" && path === "/admin/summary") return sendJson(res, 200, await orders.adminSummary(user));
    if (m === "GET" && path === "/catalogue/match") return sendJson(res, 200, await products.match(user, query));

    // ----- dealer orders -----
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
    if (m === "GET" && path === "/dealer/payments") return sendJson(res, 200, await payments.dealerList(user));
    if ((r = path.match(/^\/dealer\/notifications\/(\d{1,18})\/read$/)) && m === "POST")
      return sendJson(res, 200, await payments.markSeen(user, r[1]));

    // ----- dealer billing -----
    if (m === "GET" && path === "/dealer/invoices") return sendJson(res, 200, await billing.dealerList(user));
    if ((r = path.match(/^\/dealer\/invoices\/([^/]+)\/pdf$/)) && m === "GET") { assertId(r[1]); return await invImport.sendInvoicePdf(user, r[1], res); }
    if ((r = path.match(/^\/dealer\/invoices\/([^/]+)$/)) && m === "GET")
      return sendJson(res, 200, await billing.dealerGet(user, r[1]));

    // ----- admin: order review, processing, dispatch -----
    if (m === "GET" && path === "/admin/orders") return sendJson(res, 200, await admin.listAdminOrders(user, query));
    if ((r = path.match(/^\/admin\/orders\/([^/]+)\/review$/)) && m === "PUT")
      return sendJson(res, 200, await admin.saveReview(user, r[1], body));
    if ((r = path.match(/^\/admin\/orders\/([^/]+)\/action$/)) && m === "POST")
      return sendJson(res, 200, await admin.performAction(user, r[1], body));
    if ((r = path.match(/^\/admin\/orders\/([^/]+)$/)) && m === "GET")
      return sendJson(res, 200, await admin.getAdminOrder(user, r[1]));

    // ----- admin: billing -----
    if (m === "GET" && path === "/admin/billing") return sendJson(res, 200, await billing.dealerDues(user));
    if (m === "POST" && path === "/admin/invoices/extract") return sendJson(res, 200, await invImport.extractInvoice(user, body));
    if ((r = path.match(/^\/admin\/invoices\/([^/]+)\/pdf$/)) && m === "GET") { assertId(r[1]); return await invImport.sendInvoicePdf(user, r[1], res); }
    if (path === "/admin/invoices") {
      if (m === "GET") return sendJson(res, 200, await billing.adminList(user, query));
      if (m === "POST") return sendJson(res, 201, await billing.create(user, body));
    }
    if ((r = path.match(/^\/admin\/invoices\/([^/]+)\/cancel$/)) && m === "POST")
      return sendJson(res, 200, await billing.cancel(user, r[1], body));
    if (path === "/admin/payments") {
      if (m === "GET") return sendJson(res, 200, await payments.adminList(user, query));
      if (m === "POST") return sendJson(res, 201, await payments.record(user, body));
    }
    if ((r = path.match(/^\/admin\/payments\/([^/]+)\/reverse$/)) && m === "POST")
      return sendJson(res, 200, await payments.reverse(user, r[1], body));

    // ----- admin: products (Phase 2) -----
    if (path === "/admin/products") {
      if (m === "GET") return sendJson(res, 200, await products.adminList(user, query));
      if (m === "POST") return sendJson(res, 201, await products.create(user, body));
    }
    if (m === "POST" && path === "/admin/product-images") return sendJson(res, 201, await products.uploadImage(user, body));
    if ((r = path.match(/^\/admin\/products\/([^/]+)\/(archive|restore)$/)) && m === "POST")
      return sendJson(res, 200, await products.setActive(user, r[1], r[2] === "restore"));
    if ((r = path.match(/^\/admin\/products\/([^/]+)$/))) {
      if (m === "GET") return sendJson(res, 200, await products.adminGet(user, r[1]));
      if (m === "PUT") return sendJson(res, 200, await products.update(user, r[1], body));
    }

    // ----- admin: dealers (Phase 2) -----
    if (path === "/admin/dealers") {
      if (m === "GET") return sendJson(res, 200, await dealers.list(user, query));
      if (m === "POST") return sendJson(res, 201, await dealers.create(user, body));
    }
    if ((r = path.match(/^\/admin\/dealers\/([^/]+)\/status$/)) && m === "POST")
      return sendJson(res, 200, await dealers.setStatus(user, r[1], body));
    if ((r = path.match(/^\/admin\/dealers\/([^/]+)\/logins$/)) && m === "POST")
      return sendJson(res, 201, await dealers.addLogin(user, r[1], body));
    if ((r = path.match(/^\/admin\/dealers\/([^/]+)$/))) {
      if (m === "GET") return sendJson(res, 200, await dealers.get(user, r[1]));
      if (m === "PUT") return sendJson(res, 200, await dealers.update(user, r[1], body));
    }
    if ((r = path.match(/^\/admin\/users\/([^/]+)\/password$/)) && m === "POST")
      return sendJson(res, 200, await dealers.resetPassword(user, r[1], body));
    if ((r = path.match(/^\/admin\/users\/([^/]+)\/active$/)) && m === "POST")
      return sendJson(res, 200, await dealers.setLoginActive(user, r[1], body));

    if ((r = path.match(/^\/(?:dealer|admin)\/uploads\/([^/]+)$/)) && m === "GET")
      return await orders.sendUpload(user, r[1], res);

    throw new ApiError(404, "Not found.");
  } catch (e) {
    if (e instanceof ApiError) return sendJson(res, e.status, { message: e.message, details: e.details });
    console.error("Portal API error:", e?.message); // reason only, never request data
    return sendJson(res, 500, { message: "Something went wrong on our side. Please try again shortly." });
  }
}