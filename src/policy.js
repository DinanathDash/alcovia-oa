// Programme rules, taken from the current FAQ entries.
import { istDate } from './time.js';

// F016: "There are no sessions from 30 December to 3 January."
const BREAK = { from: '2026-12-30', to: '2027-01-03' };

export function inWinterBreak(ms) {
  const date = istDate(ms);
  return date >= BREAK.from && date <= BREAK.to;
}
