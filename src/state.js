// The dataset in memory plus the action log on disk. The log is the only record
// of changes: it is replayed on start, so a restart does not undo a reschedule.
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { loadData } from './data.js';

export function createState(logPath) {
  let data;
  let actions;

  function load() {
    data = loadData();
    actions = existsSync(logPath)
      ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      : [];
    actions.forEach((entry) => apply(data, entry));
  }

  load();

  return {
    get data() { return data; },
    get actions() { return actions; },
    /** Written to disk first: if that fails, nothing changes. */
    record(entry) {
      appendFileSync(logPath, `${JSON.stringify(entry)}\n`);
      actions.push(entry);
      apply(data, entry);
    },
    reset() {
      rmSync(logPath, { force: true });
      load();
    },
  };
}

// Rescheduling is the only action that changes what other tools return.
function apply(data, entry) {
  if (entry.action !== 'reschedule_session') return;
  const session = data.sessions.find((s) => s.session_id === entry.session_id);
  session.startMs = Date.parse(entry.new_start);
}
