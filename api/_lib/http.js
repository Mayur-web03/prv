// Small helpers for the portal API (separate from the public form handler in handler.js).
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export const sendJson = (res, status, data) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
};

export const readBody = (req) => {
  const b = req.body;
  if (b && typeof b === "object") return b;
  if (typeof b === "string") {
    try {
      return JSON.parse(b);
    } catch {
      /* fall through */
    }
  }
  return {};
};

// CSRF defence for cookie auth: every state-changing request must come from our own site.
export function checkOrigin(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  let ok = false;
  try {
    ok = !!req.headers.origin && new URL(req.headers.origin).host === host;
  } catch {
    ok = false;
  }
  if (!ok) throw new ApiError(403, "Request blocked.");
}

