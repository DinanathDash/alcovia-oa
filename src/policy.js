// Programme rules, taken from the current FAQ entries.
import { invalid } from './errors.js';
import { istDate, toIst } from './time.js';

// F016: "There are no sessions from 30 December to 3 January."
const BREAK = { from: '2026-12-30', to: '2027-01-03' };

// F017: "at least 12 hours' notice ... up to 3 sessions a month". It replaced
// F002 (24 hours, 2 a month).
const NOTICE_HOURS = 12;
const MOVES_PER_MONTH = 3;

// Not in any FAQ. Without a limit a session could be moved years away, which
// loses the booking while looking like a success.
const MAX_DAYS_AHEAD = 60;

const HOUR_MS = 60 * 60 * 1000;

export function inWinterBreak(ms) {
  const date = istDate(ms);
  return date >= BREAK.from && date <= BREAK.to;
}

/** Throws unless this session may be moved to newStartMs. */
export function assertCanReschedule({ data, actions, session, newStartMs }) {
  const earliest = data.now + NOTICE_HOURS * HOUR_MS;

  if (session.status !== 'scheduled') {
    throw invalid(`This session is ${session.status} and cannot be rescheduled.`);
  }
  if (session.startMs <= data.now) {
    throw invalid('This session has already started or passed and cannot be rescheduled.');
  }
  if (session.startMs < earliest) {
    throw invalid(`Too late to reschedule: at least ${NOTICE_HOURS} hours' notice is needed and it starts at ${toIst(session.startMs)}.`);
  }
  if (newStartMs < earliest) {
    throw invalid(`The new time must be at least ${NOTICE_HOURS} hours from now (${toIst(data.now)}).`);
  }
  if (newStartMs > data.now + MAX_DAYS_AHEAD * 24 * HOUR_MS) {
    throw invalid(`The new time must be within ${MAX_DAYS_AHEAD} days from now. For a later date, ask the coach.`);
  }
  if (newStartMs === session.startMs) {
    throw invalid('The session is already at that time.');
  }
  // The last millisecond of the session, so ending exactly at midnight is fine.
  const lastMs = newStartMs + session.duration_min * 60 * 1000 - 1;
  if (inWinterBreak(newStartMs) || inWinterBreak(lastMs)) {
    throw invalid(`There are no sessions from ${BREAK.from} to ${BREAK.to} (winter break).`);
  }

  // A move counts against the month in which it was made.
  const month = istDate(data.now).slice(0, 7);
  const moves = actions.filter((a) => a.action === 'reschedule_session'
    && a.student_id === session.student_id && a.at.startsWith(month));
  if (moves.length >= MOVES_PER_MONTH) {
    throw invalid(`This student has already used all ${MOVES_PER_MONTH} reschedules for this month.`);
  }

  assertSlotFree(data, session, newStartMs);
}

// The messages say who is busy, never with whom.
function assertSlotFree(data, session, newStartMs) {
  const newEndMs = newStartMs + session.duration_min * 60 * 1000;
  const overlapping = data.sessions.filter((other) => other.session_id !== session.session_id
    && other.status === 'scheduled'
    && newStartMs < other.startMs + other.duration_min * 60 * 1000
    && other.startMs < newEndMs);

  if (overlapping.some((other) => other.student_id === session.student_id)) {
    throw invalid('The student already has a session at that time.');
  }
  if (overlapping.some((other) => other.mentor_id === session.mentor_id)) {
    throw invalid('The mentor is not free at that time.');
  }
}
