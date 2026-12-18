// The HTTP layer. Every tool call goes through callTool, in this order:
// who is asking -> are the arguments valid -> run (which checks access).
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { identify } from './access.js';
import { invalid, notFound, ToolError } from './errors.js';
import { createState } from './state.js';
import { tools } from './tools/index.js';
import { validate } from './validate.js';

const MAX_BODY_BYTES = 100_000;
const DEFAULT_LOG = fileURLToPath(new URL('../actions_log.jsonl', import.meta.url));

export function createApp({ logPath = DEFAULT_LOG } = {}) {
  const state = createState(logPath);

  function callTool(name, body) {
    const tool = tools.find((t) => t.name === name);
    if (!tool) throw notFound(`There is no tool called "${name}".`);
    const { caller_id, role, args = {} } = body;
    const caller = identify(state.data, caller_id, role);
    if (!isObject(args)) throw invalid('"args" must be an object.');
    const { data, actions, record } = state;
    return tool.run(validate(tool.input_schema, args, caller), { data, caller, actions, record });
  }

  async function route(req) {
    // Not new URL(): it throws on a path such as "//".
    const [pathname] = req.url.split('?');
    if (req.method === 'GET' && pathname === '/tools') {
      return [200, tools.map(({ name, description, input_schema }) => ({ name, description, input_schema }))];
    }
    if (req.method === 'POST' && pathname === '/reset') {
      state.reset();
      return [200, { ok: true, data: {} }];
    }
    if (req.method === 'POST' && pathname.startsWith('/tools/')) {
      const body = await readJson(req);
      return [200, { ok: true, data: callTool(pathname.slice('/tools/'.length), body) }];
    }
    return [404, failure('not_found', 'No such endpoint.')];
  }

  return createServer(async (req, res) => {
    let status;
    let payload;
    try {
      [status, payload] = await route(req);
    } catch (error) {
      // A refusal is a normal answer to a tool call, so it is sent with 200.
      if (error instanceof ToolError) {
        [status, payload] = [200, failure(error.code, error.message)];
      } else {
        console.error(error);
        [status, payload] = [500, failure('invalid_request', 'Internal error. Nothing was done.')];
      }
    }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(payload));
  });
}

const failure = (code, message) => ({ ok: false, error: { code, message } });

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

async function readJson(req) {
  const chunks = [];
  let size = 0;
  // An oversized body is still read to the end, but not kept. Stopping early
  // would close the connection before the client could read the refusal.
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw invalid('Request body is too large.');
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw invalid('Request body must be valid JSON.');
  }
  if (!isObject(body)) throw invalid('Request body must be a JSON object.');
  return body;
}
