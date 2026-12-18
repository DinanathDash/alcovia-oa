import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { samples, startService } from './helpers.js';

let service;
let call;
before(async () => {
  service = await startService();
  call = service.call;
});
beforeEach(() => service.reset());
after(() => service.stop());

const code = (response) => response.error?.code;

const move = (role, id, session_id, new_datetime) => call(role, id, 'reschedule_session', { session_id, new_datetime });

const startOf = async (studentId, coachId, sessionId) => {
  const { data } = await call('coach', coachId, 'list_sessions', { student_id: studentId });
  return data.sessions.find((s) => s.session_id === sessionId).start;
};

for (const sample of samples.filter((s) => ['reschedule_session', 'escalate_to_coach', 'log_feedback'].includes(s.tool))) {
  test(`sample call: ${sample.tool}`, async () => {
    const { caller_id, role, args } = sample.request;
    assert.deepEqual(await call(role, caller_id, sample.tool, args), sample.response);
  });
}

// --- reschedule ---

test('a move shows up in list_sessions and in the log', async () => {
  await move('parent', 'P014', 'S005', '2026-12-28T17:30:00+05:30');
  assert.equal(await startOf('ST014', 'C02', 'S005'), '2026-12-28T17:30:00+05:30');
  const [entry, ...rest] = service.log();
  assert.equal(rest.length, 0);
  assert.equal(entry.old_start, '2026-12-29T16:30:00+05:30');
});

test('a refused move changes nothing and logs nothing', async () => {
  const refusals = [
    ['S007', '2026-12-28T11:00:00+05:30', 'starts in 90 minutes (stored in UTC)'],
    ['S006', '2026-12-28T11:00:00+05:30', 'already passed but still marked scheduled'],
    ['S008', '2026-12-28T11:00:00+05:30', 'completed'],
    ['S009', '2026-12-28T11:00:00+05:30', 'cancelled'],
    ['S001', '2026-12-20T18:00:00+05:30', 'new time in the past'],
    ['S001', '2026-12-21T18:00:00+05:30', 'new time under 12 hours away'],
    ['S001', '2026-12-30T00:00:00+05:30', 'first day of the winter break'],
    ['S001', '2027-01-03T23:00:00+05:30', 'last day of the winter break'],
    ['S001', '2026-12-29T19:00:00Z', '30 December once converted to IST'],
    ['S001', '2027-01-05T17:30:00+05:30', "the student's other session"],
    ['S001', '2026-12-26T16:30:00+05:30', 'mentor busy with another student'],
    ['S001', '2026-12-22T18:00:00+05:30', 'no change'],
    ['S001', '2026-12-29T23:45:00+05:30', 'runs past midnight into the break'],
    ['S001', '2027-02-30T18:00:00+05:30', 'impossible date'],
    ['S001', '2027-02-19T10:00:01+05:30', 'more than 60 days ahead'],
    ['S001', '2030-06-01T03:00:00+05:30', 'years ahead'],
    ['S001', 'next Thursday', 'not a date'],
  ];
  for (const [sessionId, when, why] of refusals) {
    assert.equal(code(await move('coach', coachFor[sessionId], sessionId, when)), 'invalid_request', why);
  }
  assert.deepEqual(service.log(), []);
});

const coachFor = { S001: 'C01', S006: 'C01', S007: 'C03', S008: 'C03', S009: 'C03' };

test('a date with no time is a question, not a guess', async () => {
  assert.equal(code(await move('teen', 'ST001', 'S001', '2026-12-28')), 'needs_clarification');
});

test('a mentor clash does not reveal who the other student is', async () => {
  const { error } = await move('teen', 'ST001', 'S001', '2026-12-26T16:30:00+05:30');
  assert.doesNotMatch(error.message, /ST005|S002|Kabir/);
});

test("nobody can move another family's session", async () => {
  for (const [role, id] of [['teen', 'ST001'], ['parent', 'P001'], ['coach', 'C01']]) {
    assert.equal(code(await move(role, id, 'S005', '2026-12-28T17:30:00+05:30')), 'forbidden');
  }
  assert.equal(code(await move('teen', 'ST001', 'S999', '2026-12-28T17:30:00+05:30')), 'not_found');
  assert.equal(await startOf('ST014', 'C02', 'S005'), '2026-12-29T16:30:00+05:30');
});

test('the fourth move in a month is refused, even across sessions', async () => {
  for (const day of ['23', '24', '25']) {
    assert.ok((await move('teen', 'ST001', 'S001', `2026-12-${day}T10:00:00+05:30`)).ok);
  }
  assert.equal(code(await move('teen', 'ST001', 'S016', '2027-01-06T17:30:00+05:30')), 'invalid_request');
});

test('exactly 12 hours ahead is enough', async () => {
  assert.ok((await move('teen', 'ST001', 'S001', '2026-12-21T22:00:00+05:30')).ok);
});

test('a session ending at midnight before the break is allowed', async () => {
  assert.ok((await move('teen', 'ST001', 'S001', '2026-12-29T23:15:00+05:30')).ok);
});

test('exactly 60 days ahead is still allowed', async () => {
  assert.ok((await move('teen', 'ST001', 'S001', '2027-02-19T10:00:00+05:30')).ok);
});

test('a restart keeps changes; reset undoes them', async () => {
  await move('parent', 'P014', 'S005', '2026-12-28T17:30:00+05:30');
  const restarted = await startService(service.logPath);
  const { data } = await restarted.call('parent', 'P014', 'list_sessions', { student_id: 'ST014', status: 'upcoming' });
  assert.equal(data.sessions.find((s) => s.session_id === 'S005').start, '2026-12-28T17:30:00+05:30');
  await restarted.reset();
  assert.deepEqual(restarted.log(), []);
  restarted.stop();
  await service.reset();
  assert.equal(await startOf('ST014', 'C02', 'S005'), '2026-12-29T16:30:00+05:30');
});

test('a damaged log does not stop the service or lose later changes', async () => {
  await move('parent', 'P014', 'S005', '2026-12-28T17:30:00+05:30');
  appendFileSync(service.logPath, 'null\n{"action":"reschedule_session","session_id":"S999"}\n{"action":"resch');

  const second = await startService(service.logPath);
  await second.call('teen', 'ST001', 'reschedule_session', { session_id: 'S001', new_datetime: '2026-12-23T10:00:00+05:30' });
  second.stop();
  const third = await startService(service.logPath);
  const startIn = async (role, id, student_id, session_id) => {
    const { data } = await third.call(role, id, 'list_sessions', { student_id });
    return data.sessions.find((s) => s.session_id === session_id).start;
  };
  assert.equal(await startIn('parent', 'P014', 'ST014', 'S005'), '2026-12-28T17:30:00+05:30');
  assert.equal(await startIn('teen', 'ST001', 'ST001', 'S001'), '2026-12-23T10:00:00+05:30');
  third.stop();
});

// --- escalate and feedback ---

test('actions for someone else\'s child are refused and not logged', async () => {
  const escalation = { student_id: 'ST008', reason: 'other', summary: 'Please share the notes.' };
  assert.equal(code(await call('parent', 'P001', 'escalate_to_coach', escalation)), 'forbidden');
  assert.equal(code(await call('parent', 'P001', 'log_feedback', { student_id: 'ST008', text: 'x' })), 'forbidden');
  assert.deepEqual(service.log(), []);
});

test('blank text is refused', async () => {
  assert.equal(code(await call('teen', 'ST001', 'log_feedback', { student_id: 'ST001', text: '   ' })), 'invalid_request');
  assert.equal(code(await call('teen', 'ST001', 'escalate_to_coach', { student_id: 'ST001', reason: 'other' })), 'invalid_request');
});

test('task ids are unique and the summary is kept for the coach', async () => {
  const args = { student_id: 'ST001', reason: 'other', summary: 'Wants to talk.' };
  const first = await call('teen', 'ST001', 'escalate_to_coach', args);
  const second = await call('teen', 'ST001', 'escalate_to_coach', args);
  assert.notEqual(first.data.task.task_id, second.data.task.task_id);
  assert.equal(service.log()[0].summary, 'Wants to talk.');
});

// --- GET /tools ---

test('GET /tools describes all eight tools', async () => {
  const tools = await (await fetch(`${service.base}/tools`)).json();
  assert.deepEqual(tools.map((t) => t.name).sort(), [...new Set(samples.map((s) => s.tool))].sort());
  for (const tool of tools) {
    assert.ok(tool.description.length > 80, tool.name);
    assert.equal(tool.input_schema.type, 'object');
  }
});
