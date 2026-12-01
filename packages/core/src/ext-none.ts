// Extension slot: a build can plug extra screens into ALTTER (their routes and tools). The standard build has none.
import type { IncomingMessage, ServerResponse } from 'node:http';

export type ExtApi = {
  route: (method: string, path: string, handler: (ctx: any) => unknown, opts?: boolean | { open?: boolean; guest?: boolean; raw?: boolean }) => unknown;
  ownerOnly: (auth: any, what: string) => void;
  notFound: () => never;
  mediaFor: (file: string) => any;
  loadConfig: () => any;
  mcp: (name: string, handler: (req: IncomingMessage, res: ServerResponse, rest: string) => unknown) => void;
  /** stops the request with this HTTP status and message */
  fail: (status: number, message: string) => never;
  /** this build is updated by hand: no self-updates */
  holdUpdates: () => void;
};

export default function register(_api: ExtApi): void {}
