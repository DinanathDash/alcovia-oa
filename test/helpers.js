// Tests talk to the service over real HTTP, the same way the grader will.
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';

export const samples = JSON.parse(readFileSync(new URL('../data/sample_calls.json', import.meta.url), 'utf8'));

export async function startService() {
  const server = createApp();
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  const post = async (path, body) => (await fetch(base + path, { method: 'POST', body })).json();

  return {
    base,
    post,
    /** call('parent', 'P001', 'get_roadmap', { student_id: 'ST001' }) */
    call: (role, caller_id, tool, args = {}) => post(`/tools/${tool}`, JSON.stringify({ caller_id, role, args })),
    reset: () => post('/reset'),
    stop: () => server.close(),
  };
}
