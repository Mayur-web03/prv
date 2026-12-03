import { useCallback, useEffect, useRef, useState } from "react";

// Live camera: opens the device camera in a dialog, shows a live preview, and
// turns the snapshot into a JPEG File. Needs HTTPS (your Vercel site is fine).
export default function CameraCapture({ open, onClose, onCapture, onFallback }) {
  const dialogRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;

    (async () => {
      if (!cancelled) {
        setError("");
        setReady(false);
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setError("Live camera isn't available in this browser.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play();
        }
        if (!cancelled) setReady(true);
      } catch (e) {
        if (cancelled) return;
        setError(
          e.name === "NotAllowedError"
            ? "Camera access was blocked. Allow it in your browser settings, or use your phone's camera app instead."
            : e.name === "NotFoundError"
            ? "No camera was found on this device."
            : "Couldn't start the camera."
        );
      }
    })();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, stopStream]);

  const handleClose = () => {
    setReady(false);
    setError("");
    onClose?.();
  };

  const snap = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const scale = Math.min(1, 2000 / Math.max(v.videoWidth, v.videoHeight)); // keep files small
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (!blob) return setError("Couldn't capture the photo. Please try again.");
        onCapture(new File([blob], `order-photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.9
    );
  };

  return (
    <dialog ref={dialogRef} className="confirm-dialog camera-dialog" onClose={handleClose} aria-labelledby="cam-title">
      <h2 id="cam-title">Take a photo of your order list</h2>
      {error ? (
        <div className="form-error" role="alert">
          {error}
        </div>
      ) : (
        <div className="camera-frame">
          <video ref={videoRef} playsInline muted aria-label="Live camera preview" />
          {!ready && <span className="camera-wait">Starting camera…</span>}
        </div>
      )}
      <p className="muted small">Hold the list flat, make sure it is well lit, then press Capture.</p>
      <div className="btn-row">
        <button type="button" className="btn btn-outline" onClick={handleClose}>
          Cancel
        </button>
        {error && onFallback && (
          <button type="button" className="btn btn-outline" onClick={onFallback}>
            Use phone camera app
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={snap} disabled={!ready || !!error}>
          Capture
        </button>
      </div>
    </dialog>
  );
}