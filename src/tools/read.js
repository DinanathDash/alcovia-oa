// The tools that only read. Each returns a new object with an explicit list of
// fields, so private columns (phones, internal notes) can never leak by default.
import { canSeeFaq, studentFor } from '../access.js';
import { invalid, notFound } from '../errors.js';
import { inWinterBreak } from '../policy.js';
import { searchFaqs } from '../search.js';
import { toIst } from '../time.js';

const studentId = { type: 'string', description: 'Student id such as "ST012", from list_students. Never guess it.' };

export function publicSession(session) {
  return {
    session_id: session.session_id,
    student_id: session.student_id,
    type: session.type,
    mentor_name: session.mentor_name,
    start: toIst(session.startMs),
    duration_min: session.duration_min,
    status: session.status,
    // Only the family-facing summary. internal_note is never returned.
    summary: session.summary_for_family || null,
  };
}

export function publicGoal({ goal_id, title, milestones }) {
  return {
    goal_id,
    title,
    milestones: milestones.map(({ milestone_id, title, status, due_date }) => ({ milestone_id, title, status, due_date })),
  };
}

// Added to a response only when there is something the data cannot settle.
const withWarnings = (body, warnings) => (warnings.length ? { ...body, warnings } : body);

const listStudents = {
  name: 'list_students',
  description:
    'List the students the signed-in user can act for: a teen gets themselves, a parent their children, a coach their assigned students. ' +
    'Call this first whenever you need a student_id, especially when the user names a student. ' +
    'Pass "name" to filter by any part of the name. If more than one student matches, ask the user which one they mean. ' +
    'An empty list means no student of this user has that name; do not try other ids.',
  input_schema: {
    type: 'object',
    properties: {
      name: { type: 'string', minLength: 1, maxLength: 100, description: 'Optional. Part of a student name, any case.' },
    },
    required: [],
    additionalProperties: false,
  },
  run({ name }, { data, caller }) {
    const wanted = name?.toLowerCase();
    const students = data.students
      .filter((s) => caller.studentIds.includes(s.student_id))
      .filter((s) => !wanted || s.name.toLowerCase().includes(wanted))
      .map((s) => ({ student_id: s.student_id, name: s.name, grade: s.grade, coach_id: s.coach_id, status: s.status }));
    return { students };
  },
};

const getRoadmap = {
  name: 'get_roadmap',
  description:
    "Get a student's plan: goals, each with milestones (title, status done / in_progress / not_started, due_date). " +
    'Use for "what is left", "what is next", "what is overdue". A milestone is overdue if it is not done and its due_date is before today. ' +
    '"updated_at" is how fresh the plan is. If "warnings" is present, the data disagrees with itself: tell the user and suggest confirming with the coach. ' +
    'not_found means no roadmap has been written yet, which is not the same as nothing left to do.',
  input_schema: {
    type: 'object',
    properties: { student_id: studentId },
    required: ['student_id'],
    additionalProperties: false,
  },
  run({ student_id }, { data, caller }) {
    studentFor(data, caller, student_id);
    const roadmap = data.roadmaps.find((r) => r.student_id === student_id);
    if (!roadmap) throw notFound('No roadmap has been written for this student yet.');
    const { updated_at, goals } = roadmap;
    return withWarnings({ student_id, updated_at, goals: goals.map(publicGoal) }, contradictions(data, roadmap));
  },
};

// A progress note written after the roadmap was last updated can say that a
// milestone marked "done" is not done. We cannot know which is right.
function contradictions(data, roadmap) {
  const laterLogs = data.progressLogs.filter(
    (log) => log.student_id === roadmap.student_id && log.date > roadmap.updated_at
      && /\bpending\b|\bnot (yet )?(submitted|done|completed|finished)\b/i.test(log.text),
  );
  const done = roadmap.goals.flatMap((goal) => goal.milestones).filter((m) => m.status === 'done');
  return done.flatMap((milestone) => laterLogs
    .filter((log) => log.text.toLowerCase().includes(milestone.title.toLowerCase()))
    .map((log) => `"${milestone.title}" is marked done on the roadmap (updated ${roadmap.updated_at}), `
      + `but a progress note dated ${log.date} says: ${log.text}`));
}

const listSessions = {
  name: 'list_sessions',
  description:
    "List a student's mentor sessions, earliest first, with times in IST. " +
    'status "upcoming" = still scheduled and starting after now (cancelled sessions are excluded); "past" = start time has passed; ' +
    'omit it to get everything, including cancelled ones. For "my next session" use "upcoming" and take the first. ' +
    'Get session_id here before calling reschedule_session. "summary" is the note shared with the family, or null. ' +
    'If "warnings" is present, tell the user what is uncertain.',
  input_schema: {
    type: 'object',
    properties: {
      student_id: studentId,
      status: { type: 'string', enum: ['upcoming', 'past'], description: 'Optional. Omit for all sessions.' },
    },
    required: ['student_id'],
    additionalProperties: false,
  },
  run({ student_id, status }, { data, caller }) {
    studentFor(data, caller, student_id);
    const sessions = data.sessions
      .filter((s) => s.student_id === student_id)
      .filter((s) => {
        if (status === 'upcoming') return s.status === 'scheduled' && s.startMs > data.now;
        if (status === 'past') return s.startMs <= data.now;
        return true;
      })
      .sort((a, b) => a.startMs - b.startMs);

    const warnings = [];
    for (const s of sessions.filter((s) => s.status === 'scheduled')) {
      if (s.startMs <= data.now) {
        warnings.push(`${s.session_id}: the start time has passed but it is still marked scheduled, so it is not confirmed that it took place.`);
      } else if (inWinterBreak(s.startMs)) {
        warnings.push(`${s.session_id}: it falls in the winter break, when there are no sessions. Confirm it with the coach.`);
      }
    }
    return withWarnings({ sessions: sessions.map(publicSession) }, warnings);
  },
};

const getProgress = {
  name: 'get_progress',
  description:
    'Get the dated progress notes that coaches logged for a student, earliest first. Use for "how is it going" or "what happened last month". ' +
    '"from" and "to" are inclusive YYYY-MM-DD dates; omit either to leave that side open. ' +
    'An empty list means nothing was logged in that range. It does not mean nothing happened, and you must not fill the gap.',
  input_schema: {
    type: 'object',
    properties: {
      student_id: studentId,
      from: { type: 'string', format: 'date', description: 'Optional first date, YYYY-MM-DD.' },
      to: { type: 'string', format: 'date', description: 'Optional last date, YYYY-MM-DD.' },
    },
    required: ['student_id'],
    additionalProperties: false,
  },
  run({ student_id, from, to }, { data, caller }) {
    studentFor(data, caller, student_id);
    if (from && to && from > to) throw invalid('"from" must not be after "to".');
    const entries = data.progressLogs
      .filter((log) => log.student_id === student_id)
      .filter((log) => (!from || log.date >= from) && (!to || log.date <= to))
      .sort((a, b) => a.date.localeCompare(b.date) || a.log_id.localeCompare(b.log_id))
      .map(({ log_id, date, text }) => ({ log_id, student_id, date, text }));
    return { entries };
  },
};

const searchFaqsTool = {
  name: 'search_faqs',
  description:
    'Search programme FAQs for general policy questions: rescheduling rules, refunds, payments, workshops, breaks, the app, support. ' +
    "Not for anything about a particular student's own sessions, roadmap or progress; use the other tools for that. " +
    'Only current entries are returned, best first. Read the answer and check it really addresses the question. ' +
    'An empty list means there is no FAQ on this: say you do not know and offer escalate_to_coach. Do not answer from general knowledge.',
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 500, description: "The question, in the user's own words." },
    },
    required: ['query'],
    additionalProperties: false,
  },
  run({ query }, { data, caller }) {
    // Filtered before searching, so hidden entries cannot affect the ranking.
    const visible = data.faqs.filter((faq) => canSeeFaq(caller, faq));
    const results = searchFaqs(visible, query)
      .map(({ faq_id, question, answer, updated_at }) => ({ faq_id, question, answer, updated_at }));
    return { results };
  },
};

export const readTools = [listStudents, getRoadmap, listSessions, getProgress, searchFaqsTool];
