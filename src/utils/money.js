const INR = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function money(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return INR.format(0);
  return INR.format(n);
}