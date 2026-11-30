// Google Cloud Vision, document text detection. The key lives only in Vercel env vars.
// Returns null when no key is configured, or the recognised text ("" if none found).
export async function ocrImage(base64) {
  const key = process.env.GOOGLE_VISION_API_KEY;
  if (!key) return null;

  const r = await fetch("https://vision.googleapis.com/v1/images:annotate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
    body: JSON.stringify({
      requests: [
        {
          image: { content: base64 },
          features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
          imageContext: { languageHints: ["en", "hi"] },
        },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`Vision HTTP ${r.status}`);

  const first = (await r.json()).responses?.[0];
  if (first?.error) throw new Error(`Vision: ${first.error.message}`);
  return first?.fullTextAnnotation?.text || "";
}

