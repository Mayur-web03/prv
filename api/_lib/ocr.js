// Gemini vision OCR. Key lives only in Vercel env vars (GEMINI_API_KEY).
// Returns null when no key is configured, or the recognised text ("" if none found).
export async function ocrImage(base64, mimeType = "image/jpeg") {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  // Agar base64 string mein "data:image/...;base64," prefix laga ho toh use clean kar do
  const cleanBase64 = base64.replace(/^data:image\/\w+;base64,/, "");

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text:
                  "This is a photo of a dealer's order list for sanitaryware/bath fittings (English or Hindi). " +
                  "Transcribe every line exactly as written, one item per line, keeping the quantity and unit " +
                  "next to each item name. Output only the text, no commentary. If there is no text, output nothing.",
              },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: cleanBase64,
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(25000),
    }
  );

  if (!r.ok) {
    const errText = await r.text().catch(() => "");
    throw new Error(`Gemini HTTP ${r.status}${errText ? `: ${errText}` : ""}`);
  }

  const data = await r.json();
  return (data.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || "")
    .join("")
    .trim();
}

// Example usage where b64 (base64 image) and mime (e.g. "image/jpeg" or "image/png") are available:
export async function runOcr(b64, mime = "image/jpeg") {
  const result = await ocrImage(b64, mime);
  return result;
}
