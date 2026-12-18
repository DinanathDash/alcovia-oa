import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { publicGoal } from '../src/tools/read.js';
import { samples, startService } from './helpers.js';

let service;
let call;
before(async () => {
  service = await startService();
  call = service.call;
});
after(() => service.stop());

const code = (response) => response.error?.code;

for (const sample of samples.filter((s) => ['list_students', 'get_roadmap', 'list_sessions', 'get_progress'].includes(s.tool))) {
  test(`sample call: ${sample.tool}`, async () => {
    const { caller_id, role, args } = sample.request;
    assert.deepEqual(await call(role, caller_id, sample.tool, args), sample.response);
  });
}

// --- privacy ---

const studentReads = ['get_roadmap', 'list_sessions', 'get_progress'];

test("no one can read another family's student, with any read tool", async () => {
  const outsiders = [['teen', 'ST001'], ['parent', 'P001'], ['coach', 'C02']];
  for (const [role, id] of outsiders) {
    for (const tool of studentReads) {
      assert.equal(code(await call(role, id, tool, { student_id: 'ST008' })), 'forbidden', `${role} ${tool}`);
    }
  }
});

test('the role must match the id: a parent cannot claim to be a coach', async () => {
  const claims = [['coach', 'P001'], ['teen', 'C01'], ['parent', 'ST001'], ['admin', 'C01'], ['parent', 'P999'], ['parent', undefined]];
  for (const [role, id] of claims) {
    assert.equal(code(await call(role, id, 'list_students')), 'forbidden', `${role} ${id}`);
  }
});

test('identity cannot be overridden through args', async () => {
  const response = await call('teen', 'ST001', 'list_students', { caller_id: 'C01' });
  assert.equal(code(response), 'invalid_request');
});

test('name search stays inside the caller\'s own students', async () => {
  assert.deepEqual((await call('parent', 'P001', 'list_students', { name: 'Tara' })).data.students, []);
});

test('no response carries phone numbers or internal notes, for any role', async () => {
  for (const [role, id, student] of [['parent', 'P007', 'ST008'], ['coach', 'C02', 'ST003'], ['teen', 'ST008', 'ST008']]) {
    for (const [tool, args] of [['list_students', {}], ['list_sessions', { student_id: student }]]) {
      const text = JSON.stringify(await call(role, id, tool, args));
      assert.doesNotMatch(text, /phone|\+91|internal_note|SYSTEM NOTE|withdrawn|arguing/i);
    }
  }
});

test('a private column added to a roadmap would not be returned', () => {
  const milestone = { milestone_id: 'M1', title: 'T', status: 'done', due_date: '2026-12-01', coach_comment: 'private' };
  const goal = { goal_id: 'G1', title: 'T', internal_note: 'private', milestones: [milestone] };
  assert.doesNotMatch(JSON.stringify(publicGoal(goal)), /private/);
});

// --- ambiguity ---

test('two students called Aarav are both returned, not one guessed', async () => {
  const { data } = await call('coach', 'C02', 'list_students', { name: 'aarav' });
  assert.deepEqual(data.students.map((s) => s.name), ['Aarav Mehta', 'Aarav Khanna']);
});

test('a parent of two who names no child is asked which one', async () => {
  assert.equal(code(await call('parent', 'P004', 'list_sessions')), 'needs_clarification');
  assert.equal(code(await call('parent', 'P001', 'list_sessions')), 'invalid_request');
});

test('a blank argument is treated as missing', async () => {
  assert.equal(code(await call('parent', 'P004', 'list_sessions', { student_id: '' })), 'needs_clarification');
  assert.ok((await call('teen', 'ST001', 'get_progress', { student_id: 'ST001', from: '', to: ' ' })).ok);
  assert.ok((await call('teen', 'ST001', 'list_sessions', { student_id: 'ST001', status: '' })).ok);
  assert.ok((await call('teen', 'ST001', 'list_students', { name: '' })).ok);
});

// --- messy data ---

const sessionIds = async (studentId, coachId, status) => {
  const { data } = await call('coach', coachId, 'list_sessions', { student_id: studentId, status });
  return data.sessions.map((s) => s.session_id);
};

test('a past session still marked scheduled is past, not upcoming, and flagged', async () => {
  assert.ok(!(await sessionIds('ST002', 'C01', 'upcoming')).includes('S006'));
  const { data } = await call('coach', 'C01', 'list_sessions', { student_id: 'ST002', status: 'past' });
  assert.ok(data.sessions.some((s) => s.session_id === 'S006'));
  assert.match(data.warnings.join(), /S006/);
});

test('a session written in UTC is upcoming when its IST time is after now', async () => {
  assert.ok((await sessionIds('ST007', 'C03', 'upcoming')).includes('S007'));
});

test('a cancelled future session is neither upcoming nor past', async () => {
  assert.ok(!(await sessionIds('ST004', 'C03', 'upcoming')).includes('S009'));
  assert.ok(!(await sessionIds('ST004', 'C03', 'past')).includes('S009'));
  assert.ok((await sessionIds('ST004', 'C03')).includes('S009'));
});

test('a session booked inside the winter break is flagged', async () => {
  const { data } = await call('coach', 'C03', 'list_sessions', { student_id: 'ST015', status: 'upcoming' });
  assert.match(data.warnings.join(), /S068.*winter break/);
});

test('a roadmap contradicted by a later progress note is flagged, not rewritten', async () => {
  const { data } = await call('parent', 'P002', 'get_roadmap', { student_id: 'ST002' });
  assert.match(data.warnings.join(), /Build the first prototype/);
  assert.equal(data.goals[0].milestones[1].status, 'done');
});

test('a missing roadmap is not_found, not an empty plan', async () => {
  assert.equal(code(await call('parent', 'P015', 'get_roadmap', { student_id: 'ST015' })), 'not_found');
});

test('a progress range includes both end dates and re-formatted rows', async () => {
  const { data } = await call('parent', 'P002', 'get_progress', { student_id: 'ST002', from: '2026-12-17', to: '2026-12-18' });
  assert.deepEqual(data.entries.map((e) => e.log_id), ['L006', 'L057']);
});

// --- bad input ---

test('a malformed path is a 404, not a crash', async () => {
  for (const path of ['//', '//tools', '/nothing']) {
    const response = await fetch(service.base + path, { method: 'POST' });
    assert.equal(response.status, 404, path);
  }
});

test('an oversized body gets a refusal, not a dropped connection', async () => {
  for (const size of [150_000, 5_000_000]) {
    const response = await service.post('/tools/list_students', 'x'.repeat(size));
    assert.equal(response.error.message, 'Request body is too large.', `${size} bytes`);
  }
});

test('bad arguments are refused rather than ignored', async () => {
  const bad = [
    ['list_sessions', { student_id: 'ST001', status: 'soon' }],
    ['get_progress', { student_id: 'ST001', from: '01/11/2026' }],
    ['get_progress', { student_id: 'ST001', from: '2026-12-01', to: '2026-11-01' }],
    ['get_progress', { student_id: 'ST001', limit: '5' }],
    ['get_roadmap', { student_id: ['ST001'] }],
  ];
  for (const [tool, args] of bad) {
    assert.equal(code(await call('teen', 'ST001', tool, args)), 'invalid_request', JSON.stringify(args));
  }
  assert.equal(code(await service.post('/tools/list_students', '{not json')), 'invalid_request');
  assert.equal(code(await call('teen', 'ST001', 'delete_student')), 'not_found');
});
