// A refusal that the caller should see. Anything else thrown is a bug.
export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const forbidden = (message) => new ToolError('forbidden', message);
export const notFound = (message) => new ToolError('not_found', message);
export const invalid = (message) => new ToolError('invalid_request', message);
export const unclear = (message) => new ToolError('needs_clarification', message);
