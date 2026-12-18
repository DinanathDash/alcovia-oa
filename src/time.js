// The programme runs on IST (see data/meta.json). Instants are compared as
// epoch milliseconds and always shown to callers with the +05:30 offset.
const IST_OFFSET_MS = 330 * 60 * 1000;

export function toIst(ms) {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 19) + '+05:30';
}

export function istDate(ms) {
  return toIst(ms).slice(0, 10);
}

/** True only for a real calendar date written as YYYY-MM-DD. */
export function isDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const ms = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === text;
}

/**
 * Parses an ISO 8601 date-time. A value without an offset is read as IST.
 * Returns epoch milliseconds, or null if the text is not a valid date-time.
 */
export function parseDateTime(text) {
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)?$/.exec(text);
  if (!match || !isDate(match[1])) return null;
  const ms = Date.parse(match[5] ? text : `${text}+05:30`);
  return Number.isNaN(ms) ? null : ms;
}
