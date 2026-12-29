// Server-side access to the owner's PDS for comments. Comments are records of
// type com.kzoeps.comment in the owner's repo; reading is public, writing uses
// an app password from the environment (ATPROTO_HANDLE + ATPROTO_APP_PASSWORD).
// Optional overrides: ATPROTO_DID, ATPROTO_PDS (for local tests / a stub).

export const COLLECTION = 'com.kzoeps.comment';
const DEFAULT_DID = 'did:plc:u7h3dstby64di67bxaotzxcz';

export interface StoredComment {
  rkey: string;
  post: string;
  name: string;
  text: string;
  parent?: string;
  createdAt: string;
}

// process.env on Vercel, .env (via Vite's import.meta.env) locally.
const env = (key: string): string | undefined =>
  process.env[key] || (import.meta.env as Record<string, string | undefined>)[key];

export const ownerDid = (): string => env('ATPROTO_DID') || DEFAULT_DID;

export const isConfigured = (): boolean =>
  Boolean(env('ATPROTO_HANDLE') && env('ATPROTO_APP_PASSWORD'));

let pdsCache: { did: string; url: string } | null = null;

export async function resolvePds(): Promise<string> {
  if (env('ATPROTO_PDS')) return env('ATPROTO_PDS')!.replace(/\/$/, '');
  const did = ownerDid();
  if (pdsCache?.did === did) return pdsCache.url;
  const res = await fetch(`https://plc.directory/${did}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`plc.directory failed: ${res.status}`);
  const doc = await res.json();
  const svc = doc.service?.find((s: { id: string }) => s.id.endsWith('atproto_pds'));
  if (!svc?.serviceEndpoint) throw new Error('no atproto_pds in DID document');
  pdsCache = { did, url: String(svc.serviceEndpoint).replace(/\/$/, '') };
  return pdsCache.url;
}

// Warm serverless instances reuse the access token; it lives a couple of hours.
let sessionCache: { jwt: string; did: string; at: number } | null = null;
const SESSION_TTL = 90 * 60 * 1000;

async function session(): Promise<{ accessJwt: string; did: string }> {
  if (sessionCache && Date.now() - sessionCache.at < SESSION_TTL) {
    return { accessJwt: sessionCache.jwt, did: sessionCache.did };
  }
  const pds = await resolvePds();
  const res = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      identifier: env('ATPROTO_HANDLE'),
      password: env('ATPROTO_APP_PASSWORD'),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`createSession failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  sessionCache = { jwt: json.accessJwt, did: json.did, at: Date.now() };
  return { accessJwt: json.accessJwt, did: json.did };
}

const rkeyFromUri = (uri: string): string => uri.split('/').pop() ?? '';

export async function listComments(): Promise<StoredComment[]> {
  const pds = await resolvePds();
  const did = ownerDid();
  const out: StoredComment[] = [];
  let cursor: string | undefined;
  do {
    const q = new URLSearchParams({ repo: did, collection: COLLECTION, limit: '100', ...(cursor ? { cursor } : {}) });
    const res = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?${q}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`listRecords failed: ${res.status} ${await res.text()}`);
    const page = await res.json();
    for (const rec of page.records ?? []) {
      const v = rec.value ?? {};
      if (typeof v.post !== 'string' || typeof v.name !== 'string' || typeof v.text !== 'string') continue;
      out.push({
        rkey: rkeyFromUri(rec.uri),
        post: v.post,
        name: v.name,
        text: v.text,
        parent: typeof v.parent === 'string' && v.parent ? v.parent : undefined,
        createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
      });
    }
    cursor = page.cursor;
  } while (cursor);
  return out;
}

export async function createComment(input: {
  post: string;
  name: string;
  text: string;
  parent?: string;
}): Promise<StoredComment> {
  const pds = await resolvePds();
  const { accessJwt, did } = await session();
  const record: Record<string, string> = {
    $type: COLLECTION,
    post: input.post,
    name: input.name,
    text: input.text,
    createdAt: new Date().toISOString(),
  };
  if (input.parent) record.parent = input.parent;

  const res = await fetch(`${pds}/xrpc/com.atproto.repo.createRecord`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessJwt}` },
    body: JSON.stringify({ repo: did, collection: COLLECTION, record }),
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 401) {
    sessionCache = null;
    throw new Error('pds session expired');
  }
  if (!res.ok) throw new Error(`createRecord failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  return {
    rkey: rkeyFromUri(json.uri),
    post: input.post,
    name: input.name,
    text: input.text,
    parent: input.parent,
    createdAt: record.createdAt,
  };
}
