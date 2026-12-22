// Plain helpers. Import from any page or component:
//   import { fileSizeToMb, formatDate, truncate } from "htmlmize"

/** Bytes -> megabytes as a number, e.g. fileSizeToMb(5242880) === 5 */
export function fileSizeToMb(bytes, digits = 2) {
  const size = Number(bytes);
  if (!Number.isFinite(size)) return 0;
  return Number((size / (1024 * 1024)).toFixed(digits));
}

/** formatDate("2026-12-06", "fr") -> "6 décembre 2026" */
export function formatDate(value, locale = "en", options = { dateStyle: "long" }) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(locale, options).format(date);
}

/** truncate("a long sentence", 6) -> "a lon…" */
export function truncate(text, max = 100, ellipsis = "…") {
  const value = String(text ?? "");
  return value.length <= max ? value : value.slice(0, Math.max(0, max - ellipsis.length)).trimEnd() + ellipsis;
}
