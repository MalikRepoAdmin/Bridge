/**
 * Utilitas pemformatan & parsing angka dan mata uang standar Indonesia (id-ID).
 * Selalu mengembalikan `null` saat input kosong agar aturan `null ≠ 0` tetap terjaga.
 */

const ID_INT_FORMATTER = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export function formatIntegerId(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return ID_INT_FORMATTER.format(Math.trunc(value));
}

export function formatCurrencyDigits(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return "";
  }
  return ID_INT_FORMATTER.format(Math.round(value));
}

export function formatRupiah(value: number | null | undefined): string {
  const formatted = formatCurrencyDigits(value);
  return formatted ? `Rp ${formatted}` : "";
}

export function parseCurrencyInput(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function formatDecimalId(
  value: number | null | undefined,
  fractionDigits = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * Membersihkan input desimal saat pengguna mengetik:
 * - Mengonversi titik (.) menjadi koma (,) untuk format Indonesia
 * - Hanya mengizinkan angka dan maksimal 1 tanda koma
 * - Membatasi jumlah digit di belakang koma (default 2)
 */
export function sanitizeDecimalInput(raw: string, maxDecimals = 2): string {
  const normalized = raw.replace(/\./g, ",").replace(/[^\d,]/g, "");
  const commaIdx = normalized.indexOf(",");
  if (commaIdx === -1) return normalized;
  const intPart = normalized.slice(0, commaIdx);
  const decPart = normalized
    .slice(commaIdx + 1)
    .replace(/,/g, "")
    .slice(0, maxDecimals);
  return `${intPart || "0"},${decPart}`;
}

export function parseDecimalId(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "").replace(",", ".");
  if (!cleaned || cleaned === ".") return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}
