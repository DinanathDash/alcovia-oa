// The dataset in memory plus the action log on disk. The log is the only record
// of changes: it is replayed on start, so a restart does not undo a reschedule.
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { loadData } from './data.js';

export function createState(logPath) {
  let data;
  let actions;

  function load() {
    data = loadData();
    actions = [];
    const text = existsSync(logPath) ? readFileSync(logPath, 'utf8') : '';
    text.split('\n').forEach((line, index) => {
      if (!line.trim()) return;
      // One damaged line must not stop the service, or /reset could never run.
      try {
        const entry = JSON.parse(line);
        apply(data, entry);
        actions.push(entry);
      } catch {
        console.warn(`Skipped unreadable line ${index + 1} of ${logPath}`);
      }
    });
    // Without this the next entry would be glued onto a half-written line.
    if (text && !text.endsWith('\n')) appendFileSync(logPath, '\n');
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
