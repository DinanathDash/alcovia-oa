// The tools that change something. Nothing is sent to anyone: each successful
// call appends one line to the action log.
import { assertCanActFor, studentFor } from '../access.js';
import { invalid, notFound, unclear } from '../errors.js';
import { assertCanReschedule } from '../policy.js';
import { isDate, parseDateTime, toIst } from '../time.js';
import { publicSession } from './read.js';

const studentId = { type: 'string', description: 'Student id such as "ST012", from list_students. Never guess it.' };

const stamp = (data, caller, action) => ({ at: toIst(data.now), action, caller_id: caller.id, role: caller.role });

// Ids count up per action type, so they stay unique after a restart.
const nextId = (actions, action, prefix) => {
  const number = actions.filter((a) => a.action === action).length + 1;
  return `${prefix}-${String(number).padStart(4, '0')}`;
};

const rescheduleSession = {
  name: 'reschedule_session',
  description:
    'Move one scheduled session to a new date and time. This changes a real booking, so only call it after the user has ' +
    'clearly confirmed which session and what new time. Get session_id from list_sessions. ' +
    'Rules: 12 hours notice before the current start, new time between 12 hours and 60 days ahead, at most 3 moves per student per month, ' +
    'no sessions from 30 December to 3 January, and the student and mentor must both be free. ' +
    'invalid_request means the move is not allowed: tell the user the reason in the message, and do not retry with a time you made up. ' +
    'needs_clarification means ask the user for the missing detail. On success, repeat the returned start time to the user.',
  input_schema: {
    type: 'object',
    properties: {
      session_id: { type: 'string', description: 'Session id such as "S005", from list_sessions.' },
      new_datetime: {
        type: 'string',
        description: 'New start, ISO 8601, e.g. "2026-12-28T17:30:00+05:30". Without an offset it is read as IST. ' +
          'Both date and time are required. Work out words like "Thursday" from the current date before calling.',
      },
    },
    required: ['session_id', 'new_datetime'],
    additionalProperties: false,
  },
  run({ session_id, new_datetime }, { data, caller, actions, record }) {
    const session = data.sessions.find((s) => s.session_id === session_id);
    if (!session) throw notFound('No session with that id. Use list_sessions to get valid ids.');
    assertCanActFor(caller, session.student_id);

    if (isDate(new_datetime)) throw unclear('What time on that day? Ask the user.');
    const newStartMs = parseDateTime(new_datetime);
    if (newStartMs === null) throw invalid('"new_datetime" must be a real date and time like 2026-12-28T17:30:00+05:30.');
    assertCanReschedule({ data, actions, session, newStartMs });

    record({
      ...stamp(data, caller, 'reschedule_session'),
      session_id,
      student_id: session.student_id,
      old_start: toIst(session.startMs),
      new_start: toIst(newStartMs),
    });
    return { session: publicSession(session) };
  },
};

const escalateToCoach = {
  name: 'escalate_to_coach',
  description:
    "Create a task for the student's coach when a person has to act: a mentor change, a pause, a payment question, a wellbeing " +
    'concern, or anything the other tools cannot answer or do. Call it when the user asks for the coach or agrees to involve them. ' +
    'It only creates the task; no message is sent, so do not tell the user the coach has been contacted or will reply by a certain time.',
  input_schema: {
    type: 'object',
    properties: {
      student_id: studentId,
      reason: {
        type: 'string', minLength: 1, maxLength: 100,
        description: 'Short label, e.g. "mentor_change", "reschedule_help", "payment", "wellbeing", "other".',
      },
      summary: {
        type: 'string', minLength: 1, maxLength: 2000,
        description: 'What the coach needs to know, in a few sentences, so they do not have to ask again.',
      },
    },
    required: ['student_id', 'reason', 'summary'],
    additionalProperties: false,
  },
  run({ student_id, reason, summary }, { data, caller, actions, record }) {
    const { coach_id } = studentFor(data, caller, student_id);
    const task = { task_id: nextId(actions, 'escalate_to_coach', 'T'), student_id, coach_id, reason };
    record({ ...stamp(data, caller, 'escalate_to_coach'), ...task, summary });
    return { task };
  },
};

const logFeedback = {
  name: 'log_feedback',
  description:
    'Record feedback or a complaint from the user about the programme, a session or a workshop, in their own words. ' +
    'It is only recorded. If the user needs someone to act or reply, also use escalate_to_coach.',
  input_schema: {
    type: 'object',
    properties: {
      student_id: studentId,
      text: { type: 'string', minLength: 1, maxLength: 2000, description: "The feedback, keeping the user's meaning." },
    },
    required: ['student_id', 'text'],
    additionalProperties: false,
  },
  run({ student_id, text }, { data, caller, actions, record }) {
    studentFor(data, caller, student_id);
    const feedback = { feedback_id: nextId(actions, 'log_feedback', 'FB'), student_id };
    record({ ...stamp(data, caller, 'log_feedback'), ...feedback, text });
    return { feedback };
  },
};

export const actionTools = [rescheduleSession, escalateToCoach, logFeedback];
