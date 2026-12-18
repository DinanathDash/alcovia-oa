import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadData } from '../src/data.js';
import { isDate, parseDateTime, toIst } from '../src/time.js';

const data = loadData();

test('the duplicated session row is loaded once', () => {
  assert.equal(data.sessions.filter((s) => s.session_id === 'S057').length, 1);
});

test('every progress date is ISO, with DD/MM/YYYY read day first', () => {
  assert.ok(data.progressLogs.every((log) => isDate(log.date)));
  assert.equal(data.progressLogs.find((log) => log.log_id === 'L023').date, '2026-12-07');
});

test('a lower-case student_id still belongs to its student', () => {
  assert.equal(data.progressLogs.find((log) => log.log_id === 'L010').student_id, 'ST003');
});

test('a messy name is trimmed and capitalised', () => {
  assert.equal(data.students.find((s) => s.student_id === 'ST011').name, 'Aarav Khanna');
  assert.equal(data.students.find((s) => s.student_id === 'ST014').name, "Kiara D'Souza");
});

test('only the newest version of a re-issued FAQ survives', () => {
  const ids = data.faqs.map((faq) => faq.faq_id);
  assert.ok(ids.includes('F017') && ids.includes('F018'));
  assert.ok(!ids.includes('F002') && !ids.includes('F003'));
});

test('a UTC time is shown in IST', () => {
  const session = data.sessions.find((s) => s.session_id === 'S007');
  assert.equal(toIst(session.startMs), '2026-12-21T11:30:00+05:30');
});

test('date-times: no offset means IST, impossible dates are rejected', () => {
  assert.equal(parseDateTime('2026-12-28T17:30'), parseDateTime('2026-12-28T12:00:00Z'));
  assert.equal(parseDateTime('2027-02-30T10:00:00+05:30'), null);
  assert.equal(parseDateTime('Thursday 5pm'), null);
});
