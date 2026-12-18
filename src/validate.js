// Checks args against the same JSON schema that GET /tools publishes, so the
// description a model reads and the rules enforced cannot drift apart. Only the
// schema keywords used by these tools are supported.
import { invalid, unclear } from './errors.js';
import { isDate } from './time.js';

export function validate(schema, args, caller) {
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(schema.properties, key)) throw invalid(`Unknown argument "${key}".`);
  }
  const clean = {};
  for (const [key, rule] of Object.entries(schema.properties)) {
    const value = args[key];
    // Models often send "" for an argument they do not have, so blank = missing.
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
      if (schema.required.includes(key)) throw missing(key, caller);
      continue;
    }
    if (typeof value !== 'string') throw invalid(`"${key}" must be a string.`);
    const text = value.trim();
    if (rule.maxLength && text.length > rule.maxLength) {
      throw invalid(`"${key}" must be at most ${rule.maxLength} characters.`);
    }
    if (rule.enum && !rule.enum.includes(text)) {
      throw invalid(`"${key}" must be one of: ${rule.enum.join(', ')}.`);
    }
    if (rule.format === 'date' && !isDate(text)) {
      throw invalid(`"${key}" must be a real date written as YYYY-MM-DD.`);
    }
    clean[key] = text;
  }
  return clean;
}

// A parent of two children who did not say which one needs a question back,
// not a guess.
function missing(key, caller) {
  if (key === 'student_id' && caller.studentIds.length > 1) {
    return unclear(`Which student? This caller can act for: ${caller.studentIds.join(', ')}. Ask the user.`);
  }
  return invalid(`Missing argument "${key}".`);
}
