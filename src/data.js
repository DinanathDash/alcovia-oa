// Loads the JSON files and repairs known problems once, so that no tool has to
// think about them. The files on disk are never modified.
import { readFileSync } from 'node:fs';

const DATA_DIR = new URL('../data/', import.meta.url);

const read = (file) => JSON.parse(readFileSync(new URL(file, DATA_DIR), 'utf8'));

export function loadData() {
  return {
    now: Date.parse(read('meta.json').now),
    students: read('students.json').map((s) => ({ ...s, name: cleanName(s.name) })),
    parents: read('parents.json'),
    coaches: read('coaches.json'),
    roadmaps: read('roadmaps.json'),
    sessions: cleanSessions(read('sessions.json')),
    progressLogs: read('progress_logs.json').map(cleanLog),
    faqs: currentFaqs(read('faqs.json')),
  };
}

// " aarav khanna" -> "Aarav Khanna". Names that already have capitals are kept.
function cleanName(name) {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed !== trimmed.toLowerCase()) return trimmed;
  return trimmed.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// One row appears twice. Start times come in both +05:30 and Z, so they are
// converted to instants here and formatted again on the way out.
function cleanSessions(rows) {
  const unique = new Map(rows.map((row) => [row.session_id, row]));
  return [...unique.values()].map((row) => ({ ...row, startMs: Date.parse(row.start) }));
}

// Some dates are DD/MM/YYYY and one student_id is lower case.
function cleanLog(log) {
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(log.date);
  return {
    ...log,
    student_id: log.student_id.toUpperCase(),
    date: dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : log.date,
  };
}

// Policies were re-issued under the same question (reschedule, refund). Only the
// most recently updated entry is true today, so the older ones are dropped.
function currentFaqs(faqs) {
  const latest = new Map();
  for (const faq of faqs) {
    const key = faq.question.trim().toLowerCase();
    if (!latest.has(key) || faq.updated_at > latest.get(key).updated_at) latest.set(key, faq);
  }
  return [...latest.values()];
}
