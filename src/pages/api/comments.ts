import type { APIRoute } from 'astro';
import { createComment, isConfigured, listComments } from '../../lib/pds';

export const prerender = false;

const SLUG = /^[a-z0-9][a-z0-9-]{0,199}$/i;
const RKEY = /^[a-z0-9]{4,100}$/i;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

// Best-effort per-IP limit; warm serverless instances hold it in memory.
const hits = new Map<string, number[]>();
const LIMIT_WINDOW_MS = 60_000;
const LIMIT_MAX = 5;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < LIMIT_WINDOW_MS);
  if (recent.length >= LIMIT_MAX) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return false;
}

interface CommentNode {
  rkey: string;
  name: string;
  text: string;
  parent?: string;
  createdAt: string;
  replies: CommentNode[];
}

function buildTree(comments: Awaited<ReturnType<typeof listComments>>, post: string): CommentNode[] {
  const mine = comments
    .filter((c) => c.post === post)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const nodes = new Map<string, CommentNode>();
  for (const c of mine) {
    nodes.set(c.rkey, { rkey: c.rkey, name: c.name, text: c.text, parent: c.parent, createdAt: c.createdAt, replies: [] });
  }
  const roots: CommentNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parent ? nodes.get(node.parent) : undefined;
    if (parent && parent !== node) parent.replies.push(node);
    else roots.push(node);
  }
  return roots;
}

export const GET: APIRoute = async ({ url }) => {
  const post = url.searchParams.get('post') ?? '';
  if (!SLUG.test(post)) return json({ error: 'invalid post' }, 400);
  try {
    const all = await listComments();
    const comments = buildTree(all, post);
    const count = (function countAll(list: CommentNode[]): number {
      return list.reduce((n, c) => n + 1 + countAll(c.replies), 0);
    })(comments);
    return json({ comments, count }, 200, { 'cache-control': 'public, s-maxage=15, stale-while-revalidate=120' });
  } catch (err) {
    console.error('comments: list failed —', err);
    return json({ error: 'could not load comments right now' }, 502);
  }
};

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!isConfigured()) {
    return json({ error: 'comments are not configured on this deployment yet' }, 503);
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || clientAddress || 'unknown';
  if (rateLimited(ip)) return json({ error: 'slow down a little — try again in a minute' }, 429);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid JSON body' }, 400);
  }

  // Honeypot: real people never fill this hidden field.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return json({ ok: true }, 201);
  }

  const post = typeof body.post === 'string' ? body.post.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const parent = typeof body.parent === 'string' && body.parent.trim() !== '' ? body.parent.trim() : undefined;

  if (!SLUG.test(post)) return json({ error: 'invalid post' }, 400);
  if (name.length < 1 || name.length > 40) return json({ error: 'name must be 1–40 characters' }, 400);
  if (text.length < 1 || text.length > 1000) return json({ error: 'comment must be 1–1000 characters' }, 400);
  if (parent && !RKEY.test(parent)) return json({ error: 'invalid reply target' }, 400);

  try {
    const comment = await createComment({ post, name, text, parent });
    return json({ comment }, 201);
  } catch (err) {
    console.error('comments: create failed —', err);
    return json({ error: 'could not save your comment right now' }, 502);
  }
};
