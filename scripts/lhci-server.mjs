// Lighthouse CI server: starts the stub PDS, then the built Astro preview server
// (node adapter) with env pointing at the stub, and stays in the foreground so
// LHCI can manage it. `astro preview` daemonises itself in Astro 7, hence the
// keep-alive and the explicit stop on the way out.
import { spawn, execFileSync } from 'node:child_process';
import { start } from './stub-pds.mjs';

const PORT = Number(process.env.LHCI_PORT ?? 4321);
await start(4999);

const env = {
  ...process.env,
  ATPROTO_PDS: 'http://127.0.0.1:4999',
  ATPROTO_HANDLE: 'stub',
  ATPROTO_APP_PASSWORD: 'stub',
  ATPROTO_DID: 'did:plc:stub',
};

spawn('pnpm', ['exec', 'astro', 'preview', '--port', String(PORT)], { env, stdio: 'inherit' });

const stop = () => {
  try {
    execFileSync('pnpm', ['exec', 'astro', 'preview', 'stop'], { env, stdio: 'ignore' });
  } catch {}
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

setInterval(() => {}, 1 << 30);
