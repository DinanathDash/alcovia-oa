// Tests talk to the service over real HTTP, the same way the grader will.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';

export const samples = JSON.parse(readFileSync(new URL('../data/sample_calls.json', import.meta.url), 'utf8'));

// Each service writes to its own temporary log, never the real one.
export async function startService(logPath = join(mkdtempSync(join(tmpdir(), 'alcovia-')), 'actions_log.jsonl')) {
  const server = createApp({ logPath });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  const post = async (path, body) => (await fetch(base + path, { method: 'POST', body })).json();

  return {
    base,
    post,
    logPath,
    log: () => {
      try {
        return readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      } catch {
        return [];
      }
    },
    /** call('parent', 'P001', 'get_roadmap', { student_id: 'ST001' }) */
    call: (role, caller_id, tool, args = {}) => post(`/tools/${tool}`, JSON.stringify({ caller_id, role, args })),
    reset: () => post('/reset'),
    stop: () => server.close(),
  };
}
