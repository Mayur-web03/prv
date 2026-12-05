import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import { money } from "../../utils/money";

const SHOW_MS = 30000;

export default function PaymentThanks() {
  const [queue, setQueue] = useState([]);
  const seen = useRef(new Set());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await api.get("/dealer/notifications");
        if (!alive) return;
        const fresh = (r.notifications || [])
          .filter((n) => n.kind === "payment" && !n.read && !seen.current.has(n.id))
          .reverse(); // oldest first
        if (fresh.length) {
          fresh.forEach((n) => seen.current.add(n.id));
          setQueue((q) => [...q, ...fresh]);
        }
      } catch {
        /* popup is optional; ignore network errors */
      }
    };
    load();
    const t = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const current = queue[0];

  const dismiss = useCallback(() => {
    if (current) api.post(`/dealer/notifications/${current.id}/read`).catch(() => {});
    setQueue((q) => q.slice(1));
  }, [current]);

  useEffect(() => {
    if (!current) return undefined;
    const timer = setTimeout(dismiss, SHOW_MS);
    const onKey = (e) => e.key === "Escape" && dismiss();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [current, dismiss]);

  if (!current) return null;
  return (
    <div className="pay-thanks-scrim" onClick={dismiss}>
      <div
        className="pay-thanks"
        role="dialog"
        aria-modal="true"
        aria-label="Payment received"
        key={current.id}
        onClick={(e) => e.stopPropagation()}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle className="pt-circle" cx="50" cy="50" r="46" />
          <path className="pt-tick" d="M30 52 L45 66 L71 36" />
        </svg>
        <h2>Thank you!</h2>
        <p>
          We have received your payment{current.amount != null && <> of <strong>{money(current.amount)}</strong></>} for
          invoice <strong>{current.invoiceNo}</strong>.
        </p>
        <button type="button" className="btn btn-primary" onClick={dismiss}>
          Close
        </button>
        <span className="pay-thanks-bar" aria-hidden="true" />
      </div>
    </div>
  );
}