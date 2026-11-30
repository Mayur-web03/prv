import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { API_BASE, api } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { useToast } from "../../components/ui/Toast";
import { ErrorView, LoadingView } from "../../components/ui/StateViews";
import OrderLinesTable from "../../components/orders/OrderLinesTable";
import CameraCapture from "../../components/orders/CameraCapture";
import useSpeechRecognition from "../../hooks/useSpeechRecognition";
import { formatDictation, newRow, parseOrderText } from "../../utils/parseOrderText";
import { cleanOcrText, prepareImage } from "../../utils/image";
import { normUnit, unitLabel } from "../../utils/units";
import { validateLines } from "../../utils/validateOrder";

const MAX_BYTES = 10 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp"];
const EXAMPLE = "Angle valve 20 pcs\nHealth faucet 10 cartons\nOverhead shower 5 wholesale pack";
const LANGS = [
  { code: "en-IN", label: "English (India)" },
  { code: "hi-IN", label: "हिन्दी (Hindi)" },
];

export default function NewOrder() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const draftParam = params.get("draft");

  const [orderId, setOrderId] = useState(null);
  const [text, setText] = useState("");
  const [rows, setRows] = useState([]);
  const [notes, setNotes] = useState("");
  const [poRef, setPoRef] = useState("");
  const [file, setFile] = useState(null);
  const [attachmentId, setAttachmentId] = useState(null); // photo saved on the server
  const [previewUrl, setPreviewUrl] = useState("");
  const [fileError, setFileError] = useState("");
  const [extractMsg, setExtractMsg] = useState("");
  const [dragging, setDragging] = useState(false);
  const [load, setLoad] = useState({ loading: !!draftParam, error: "" });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(""); // "" | save | submit | extract
  const [problems, setProblems] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lang, setLang] = useState("en-IN");

  const loadedId = useRef(null);
  const lastParsed = useRef("");
  const dialogRef = useRef(null);
  const galleryInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const problemsRef = useRef(null);

  const field = (setter) => (e) => {
    setter(e.target.value);
    setDirty(true);
  };
  const setRowsDirty = (r) => {
    setRows(r);
    setDirty(true);
  };

  // Voice: spoken words are appended to the text box. The dealer still presses "Extract items".
  const onVoice = useCallback((spoken) => {
    if (!spoken) return;
    setText((prev) => `${prev && !prev.endsWith("\n") ? `${prev}\n` : prev}${formatDictation(spoken)}`);
    setDirty(true);
  }, []);
  const voice = useSpeechRecognition({ lang, onFinal: onVoice });

  // Resume a saved draft
  useEffect(() => {
    if (!draftParam || loadedId.current === draftParam) return undefined;
    let alive = true;
    setLoad({ loading: true, error: "" });
    api
      .get(`/dealer/orders/${draftParam}`)
      .then(({ order }) => {
        if (!alive) return;
        if (order.status !== "draft") {
          navigate(`/dealer-portal/orders/${order.id}`, { replace: true });
          return;
        }
        loadedId.current = order.id;
        setOrderId(order.id);
        setText(order.rawText || "");
        lastParsed.current = order.rawText || "";
        setRows((order.items || []).map((r) => ({ ...r, unit: normUnit(r.unit) })));
        setNotes(order.notes || "");
        setPoRef(order.poRef || "");
        setAttachmentId(order.attachmentId || null);
        setLoad({ loading: false, error: "" });
      })
      .catch((e) => alive && setLoad({ loading: false, error: e.message }));
    return () => {
      alive = false;
    };
  }, [draftParam, navigate, attempt]);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  // Image preview
  useEffect(() => {
    if (!file) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Confirm dialog
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (confirmOpen && !d.open) d.showModal();
    if (!confirmOpen && d.open) d.close();
  }, [confirmOpen]);

  useEffect(() => {
    if (problems.length) problemsRef.current?.focus();
  }, [problems]);

  const pickFile = (f) => {
    setFileError("");
    setExtractMsg("");
    if (!f) return;
    if (!OK_TYPES.includes(f.type)) return setFileError("Please use a JPG, PNG or WEBP image.");
    if (f.size > MAX_BYTES) return setFileError("That image is over 10 MB. Please choose a smaller one.");
    setFile(f);
    setDirty(true);
  };

  const onInputPick = (e) => {
    pickFile(e.target.files?.[0]);
    e.target.value = ""; // allow picking the same file again
  };

  const extractTyped = () => {
    voice.stop();
    const parsed = parseOrderText(text);
    if (!parsed.length) return toast("Type or speak at least one item first.", "error");
    if (text === lastParsed.current) return toast("These items are already in the table below.", "error");
    lastParsed.current = text;
    setRowsDirty([...rows, ...parsed]);
    setProblems([]);
    toast(`${parsed.length} line${parsed.length === 1 ? "" : "s"} ready for your review.`);
  };

  const readImage = async () => {
    setBusy("extract");
    setExtractMsg("");
    try {
      const { base64, mimeType } = await prepareImage(file);
      const res = await api.post("/dealer/orders/extract", { image: base64, mimeType });
      setAttachmentId(res.uploadId || null);
      setDirty(true);
      // Everything read from a photo must be checked and confirmed by the dealer.
      const items = parseOrderText(cleanOcrText(res.text)).map((r) => ({
        ...r,
        source: "ocr",
        confirmed: false,
        needsReview: true,
      }));
      if (items.length) {
        setRowsDirty([...rows, ...items]);
        toast(`${items.length} line${items.length === 1 ? "" : "s"} read from your photo. Please check each one.`);
      } else {
        setExtractMsg(res.message || "No items could be read. Please type them in manually.");
      }
    } catch (e) {
      setExtractMsg(e.message);
    } finally {
      setBusy("");
    }
  };

  // Delivery address is not collected: PRV already has it on the dealer account.
  const buildPayload = () => ({
    inputType: (file || attachmentId) && text.trim() ? "mixed" : file || attachmentId ? "image" : "typed",
    rawText: text,
    items: rows,
    notes,
    poRef,
    attachmentId,
  });

  const persist = async () => {
    const body = buildPayload();
    const res = orderId ? await api.put(`/dealer/orders/${orderId}`, body) : await api.post("/dealer/orders", body);
    const saved = res.order;
    setOrderId(saved.id);
    loadedId.current = saved.id;
    if (draftParam !== saved.id) setParams({ draft: saved.id }, { replace: true });
    setDirty(false);
    return saved;
  };

  const saveDraft = async () => {
    voice.stop();
    if (!rows.length && !text.trim()) return toast("Nothing to save yet.", "error");
    setBusy("save");
    try {
      await persist();
      toast("Draft saved. You can resume it from My Orders.");
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  const openSubmit = () => {
    voice.stop();
    const errs = validateLines(rows);
    setProblems(errs);
    if (errs.length) return toast("Please fix the items listed below the table.", "error");
    setConfirmOpen(true);
  };

  const confirmSubmit = async () => {
    setBusy("submit");
    try {
      const saved = await persist();
      await api.post(`/dealer/orders/${saved.id}/submit`);
      toast("Order submitted for approval.");
      navigate(`/dealer-portal/orders/${saved.id}`);
    } catch (e) {
      setConfirmOpen(false);
      setProblems(Array.isArray(e.details) && e.details.length ? e.details : [e.message]);
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  if (load.loading) return <LoadingView label="Opening your draft…" />;
  if (load.error)
    return (
      <ErrorView
        message={load.error}
        onRetry={() => {
          loadedId.current = null;
          setAttempt((a) => a + 1);
        }}
      />
    );

  const working = busy !== "";
  const shownImage = previewUrl || (attachmentId ? `${API_BASE}/dealer/uploads/${attachmentId}` : "");

  return (
    <>
      <div className="page-head">
        <h1>Place New Order</h1>
        <button type="button" className="btn btn-outline" onClick={() => navigate("/dealer-portal/orders")}>
          My Orders
        </button>
      </div>
      <p className="muted lead">
        Type, speak, or photograph your list. Nothing is sent until you press <strong>Submit for Approval</strong>.
      </p>

      <section className="panel" aria-labelledby="s1">
        <h2 id="s1">1. Add your items</h2>
        <div className="input-grid">
          <div className="field">
            <label htmlFor="order-text">Type or speak your order</label>
            <textarea
              id="order-text"
              className="input"
              rows={7}
              placeholder={`One item per line, for example:\n${EXAMPLE}`}
              value={text}
              onChange={field(setText)}
              disabled={working}
            />

            <div className="voice-row">
              {voice.supported ? (
                <>
                  <button
                    type="button"
                    className={`btn btn-outline mic-btn ${voice.listening ? "is-live" : ""}`}
                    onClick={voice.toggle}
                    aria-pressed={voice.listening}
                    disabled={working}
                  >
                    <span className="mic-dot" aria-hidden="true" />
                    {voice.listening ? "Stop listening" : "🎤 Speak your order"}
                  </button>
                  <label className="visually-hidden" htmlFor="voice-lang">
                    Speech language
                  </label>
                  <select
                    id="voice-lang"
                    className="input voice-lang"
                    value={lang}
                    onChange={(e) => setLang(e.target.value)}
                    disabled={voice.listening || working}
                  >
                    {LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <small className="muted">Voice input isn't supported in this browser. Try Chrome or Edge.</small>
              )}
            </div>
            {voice.listening && (
              <div className="voice-live" role="status" aria-live="polite">
                Listening… say the product, then quantity and unit (e.g. “angle valve 20 pcs”).
                {voice.interim && <em> {voice.interim}</em>}
              </div>
            )}
            {voice.error && (
              <div className="form-error" role="alert">
                {voice.error}
              </div>
            )}

            <div className="btn-row">
              <button type="button" className="btn btn-primary" onClick={extractTyped} disabled={working || !text.trim()}>
                Extract items
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setText(EXAMPLE);
                  setDirty(true);
                }}
                disabled={working}
              >
                Use example
              </button>
            </div>
          </div>

          <div className="field">
            <span className="field-label">Or take / upload a photo of your list</span>
            <div
              className={`dropzone ${dragging ? "is-drag" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                pickFile(e.dataTransfer.files?.[0]);
              }}
            >
              {shownImage ? (
                <img src={shownImage} alt="Preview of your uploaded order list" className="drop-preview" />
              ) : (
                <p>Drag an image here, or</p>
              )}

              <input ref={galleryInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onInputPick} />
              {/* Fallback for phones whose browser blocks the live camera */}
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" hidden onChange={onInputPick} />

              <div className="btn-row">
                <button type="button" className="btn btn-primary" onClick={() => setCameraOpen(true)} disabled={working}>
                  📷 {shownImage ? "Retake photo" : "Take photo"}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => galleryInputRef.current?.click()} disabled={working}>
                  Choose from gallery
                </button>
                {(file || attachmentId) && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setFile(null);
                      setAttachmentId(null);
                      setExtractMsg("");
                      setDirty(true);
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
              <small className="muted">JPG, PNG or WEBP, up to 10 MB.</small>
            </div>
            {fileError && (
              <div className="form-error" role="alert">
                {fileError}
              </div>
            )}
            {file && (
              <>
                <button type="button" className="btn btn-primary" onClick={readImage} disabled={working}>
                  {busy === "extract" ? "Reading image…" : "Read items from image"}
                </button>
                <small className="muted">
                  Reading is a best effort. Handwriting can be misread, so please check every line. Your photo stays
                  attached to the order for PRV to see.
                </small>
              </>
            )}
            {extractMsg && (
              <div className="form-error" role="status">
                {extractMsg}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="s2">
        <h2 id="s2">2. Review and edit</h2>
        {rows.length === 0 && <p className="muted">Your items will appear here. You can also add them one by one.</p>}
        <OrderLinesTable rows={rows} onChange={setRowsDirty} />
        {problems.length > 0 && (
          <div className="form-error problems" role="alert" tabIndex={-1} ref={problemsRef}>
            <strong>Please fix before submitting:</strong>
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="s3">
        <h2 id="s3">3. Submit</h2>
        <div className="input-grid">
          <div className="field">
            <label htmlFor="po">PO / reference (optional)</label>
            <input id="po" className="input" value={poRef} onChange={field(setPoRef)} disabled={working} />
          </div>
          <div className="field">
            <label htmlFor="notes">Notes for PRV (optional)</label>
            <textarea id="notes" className="input" rows={2} value={notes} onChange={field(setNotes)} disabled={working} />
          </div>
        </div>
        <p className="muted small">
          Goods are delivered to the address on your dealer account. Prices and totals are confirmed by PRV after
          review; no final amount is shown now.
        </p>
        <div className="btn-row">
          <button type="button" className="btn btn-outline" onClick={saveDraft} disabled={working}>
            {busy === "save" ? "Saving…" : "Save draft"}
          </button>
          <button type="button" className="btn btn-primary" onClick={openSubmit} disabled={working}>
            Review &amp; submit
          </button>
        </div>
      </section>

      <CameraCapture
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(f) => {
          pickFile(f);
          setCameraOpen(false);
        }}
        onFallback={() => {
          setCameraOpen(false);
          cameraInputRef.current?.click();
        }}
      />

      <dialog ref={dialogRef} className="confirm-dialog" onClose={() => setConfirmOpen(false)} aria-labelledby="dlg-title">
        <h2 id="dlg-title">Submit for approval?</h2>
        <p className="muted">
          Ordering as <strong>{user?.company || user?.name}</strong>. PRV will review your order. It is not confirmed
          until an admin approves it.
        </p>
        <div className="table-scroll">
          <table className="confirm-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Item</th>
                <th>Qty</th>
                <th>Unit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  <td>
                    {r.name}
                    {r.note && <small className="muted"> ({r.note})</small>}
                  </td>
                  <td className="num">{r.quantity}</td>
                  <td>{unitLabel(r.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {poRef && (
          <p>
            <strong>PO / reference:</strong> {poRef}
          </p>
        )}
        {notes && (
          <p>
            <strong>Notes:</strong> {notes}
          </p>
        )}
        <div className="btn-row">
          <button type="button" className="btn btn-outline" onClick={() => setConfirmOpen(false)} disabled={busy === "submit"}>
            Go back
          </button>
          <button type="button" className="btn btn-primary" onClick={confirmSubmit} disabled={busy === "submit"}>
            {busy === "submit" ? "Submitting…" : "Submit for Approval"}
          </button>
        </div>
      </dialog>
    </>
  );
}
