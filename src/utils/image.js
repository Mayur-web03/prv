// Shrinks a photo before upload. Phone photos are 3-10 MB, but Vercel accepts request bodies up to
// about 4.5 MB, and OCR works just as well on a ~1800px image. Output is always a JPEG.
const MAX_BASE64_CHARS = 4_000_000;

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Couldn't read the image."));
    reader.readAsDataURL(blob);
  });

export async function prepareImage(file, maxSide = 1800) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file); // respects the photo's rotation
  } catch {
    throw new Error("This image couldn't be opened. Please try a different photo.");
  }

  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // PNG screenshots with transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) break;
    const base64 = await toBase64(blob);
    if (base64.length <= MAX_BASE64_CHARS) return { base64, mimeType: "image/jpeg" };
  }
  throw new Error("This photo is too large even after shrinking. Please take a closer, smaller photo.");
}

// WhatsApp screenshots include clock times and sender names; drop the lines that are only that.
export function cleanOcrText(text) {
  return String(text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^\d{1,2}[:.]\d{2}\s*(am|pm)?$/i.test(l) && !/^[✓✔]+$/.test(l))
    .join("\n");
}
