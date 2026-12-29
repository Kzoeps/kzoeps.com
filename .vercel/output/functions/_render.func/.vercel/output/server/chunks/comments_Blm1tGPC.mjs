import { t as __exportAll } from "./rolldown-runtime_D3KUYPsf.mjs";
// src/lib/pds.ts
var COLLECTION = "com.kzoeps.comment";
var DEFAULT_DID = "did:plc:u7h3dstby64di67bxaotzxcz";
var ownerDid = () => process.env.ATPROTO_DID || DEFAULT_DID;
var isConfigured = () => Boolean(process.env.ATPROTO_HANDLE && process.env.ATPROTO_APP_PASSWORD);
var pdsCache = null;
async function resolvePds() {
	if (process.env.ATPROTO_PDS) return process.env.ATPROTO_PDS.replace(/\/$/, "");
	const did = ownerDid();
	if (pdsCache?.did === did) return pdsCache.url;
	const res = await fetch(`https://plc.directory/${did}`, { signal: AbortSignal.timeout(1e4) });
	if (!res.ok) throw new Error(`plc.directory failed: ${res.status}`);
	const svc = (await res.json()).service?.find((s) => s.id.endsWith("atproto_pds"));
	if (!svc?.serviceEndpoint) throw new Error("no atproto_pds in DID document");
	pdsCache = {
		did,
		url: String(svc.serviceEndpoint).replace(/\/$/, "")
	};
	return pdsCache.url;
}
var sessionCache = null;
var SESSION_TTL = 54e5;
async function session() {
	if (sessionCache && Date.now() - sessionCache.at < SESSION_TTL) return {
		accessJwt: sessionCache.jwt,
		did: sessionCache.did
	};
	const pds = await resolvePds();
	const res = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			identifier: process.env.ATPROTO_HANDLE,
			password: process.env.ATPROTO_APP_PASSWORD
		}),
		signal: AbortSignal.timeout(1e4)
	});
	if (!res.ok) throw new Error(`createSession failed: ${res.status} ${await res.text()}`);
	const json = await res.json();
	sessionCache = {
		jwt: json.accessJwt,
		did: json.did,
		at: Date.now()
	};
	return {
		accessJwt: json.accessJwt,
		did: json.did
	};
}
var rkeyFromUri = (uri) => uri.split("/").pop() ?? "";
async function listComments() {
	const pds = await resolvePds();
	const did = ownerDid();
	const out = [];
	let cursor;
	do {
		const q = new URLSearchParams({
			repo: did,
			collection: COLLECTION,
			limit: "100",
			...cursor ? { cursor } : {}
		});
		const res = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?${q}`, { signal: AbortSignal.timeout(1e4) });
		if (!res.ok) throw new Error(`listRecords failed: ${res.status} ${await res.text()}`);
		const page = await res.json();
		for (const rec of page.records ?? []) {
			const v = rec.value ?? {};
			if (typeof v.post !== "string" || typeof v.name !== "string" || typeof v.text !== "string") continue;
			out.push({
				rkey: rkeyFromUri(rec.uri),
				post: v.post,
				name: v.name,
				text: v.text,
				parent: typeof v.parent === "string" && v.parent ? v.parent : void 0,
				createdAt: typeof v.createdAt === "string" ? v.createdAt : ""
			});
		}
		cursor = page.cursor;
	} while (cursor);
	return out;
}
async function createComment(input) {
	const pds = await resolvePds();
	const { accessJwt, did } = await session();
	const record = {
		$type: COLLECTION,
		post: input.post,
		name: input.name,
		text: input.text,
		createdAt: (/* @__PURE__ */ new Date()).toISOString()
	};
	if (input.parent) record.parent = input.parent;
	const res = await fetch(`${pds}/xrpc/com.atproto.repo.createRecord`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${accessJwt}`
		},
		body: JSON.stringify({
			repo: did,
			collection: COLLECTION,
			record
		}),
		signal: AbortSignal.timeout(1e4)
	});
	if (res.status === 401) {
		sessionCache = null;
		throw new Error("pds session expired");
	}
	if (!res.ok) throw new Error(`createRecord failed: ${res.status} ${await res.text()}`);
	return {
		rkey: rkeyFromUri((await res.json()).uri),
		post: input.post,
		name: input.name,
		text: input.text,
		parent: input.parent,
		createdAt: record.createdAt
	};
}
// src/pages/api/comments.ts
var comments_exports = /* @__PURE__ */ __exportAll({
	GET: () => GET,
	POST: () => POST,
	prerender: () => false
});
var SLUG = /^[a-z0-9][a-z0-9-]{0,199}$/i;
var RKEY = /^[a-z0-9]{4,100}$/i;
var json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
	status,
	headers: {
		"content-type": "application/json; charset=utf-8",
		...headers
	}
});
var hits = /* @__PURE__ */ new Map();
var LIMIT_WINDOW_MS = 6e4;
var LIMIT_MAX = 5;
function rateLimited(ip) {
	const now = Date.now();
	const recent = (hits.get(ip) ?? []).filter((t) => now - t < LIMIT_WINDOW_MS);
	if (recent.length >= LIMIT_MAX) {
		hits.set(ip, recent);
		return true;
	}
	recent.push(now);
	hits.set(ip, recent);
	if (hits.size > 5e3) hits.clear();
	return false;
}
function buildTree(comments, post) {
	const mine = comments.filter((c) => c.post === post).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	const nodes = /* @__PURE__ */ new Map();
	for (const c of mine) nodes.set(c.rkey, {
		rkey: c.rkey,
		name: c.name,
		text: c.text,
		parent: c.parent,
		createdAt: c.createdAt,
		replies: []
	});
	const roots = [];
	for (const node of nodes.values()) {
		const parent = node.parent ? nodes.get(node.parent) : void 0;
		if (parent && parent !== node) parent.replies.push(node);
		else roots.push(node);
	}
	return roots;
}
var GET = async ({ url }) => {
	const post = url.searchParams.get("post") ?? "";
	if (!SLUG.test(post)) return json({ error: "invalid post" }, 400);
	try {
		const comments = buildTree(await listComments(), post);
		return json({
			comments,
			count: (function countAll(list) {
				return list.reduce((n, c) => n + 1 + countAll(c.replies), 0);
			})(comments)
		}, 200, { "cache-control": "public, s-maxage=15, stale-while-revalidate=120" });
	} catch (err) {
		console.error("comments: list failed —", err);
		return json({ error: "could not load comments right now" }, 502);
	}
};
var POST = async ({ request, clientAddress }) => {
	if (!isConfigured()) return json({ error: "comments are not configured on this deployment yet" }, 503);
	if (rateLimited(request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || clientAddress || "unknown")) return json({ error: "slow down a little — try again in a minute" }, 429);
	let body;
	try {
		body = await request.json();
	} catch {
		return json({ error: "invalid JSON body" }, 400);
	}
	if (typeof body.website === "string" && body.website.trim() !== "") return json({ ok: true }, 201);
	const post = typeof body.post === "string" ? body.post.trim() : "";
	const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
	const text = typeof body.text === "string" ? body.text.trim() : "";
	const parent = typeof body.parent === "string" && body.parent.trim() !== "" ? body.parent.trim() : void 0;
	if (!SLUG.test(post)) return json({ error: "invalid post" }, 400);
	if (name.length < 1 || name.length > 40) return json({ error: "name must be 1–40 characters" }, 400);
	if (text.length < 1 || text.length > 1e3) return json({ error: "comment must be 1–1000 characters" }, 400);
	if (parent && !RKEY.test(parent)) return json({ error: "invalid reply target" }, 400);
	try {
		return json({ comment: await createComment({
			post,
			name,
			text,
			parent
		}) }, 201);
	} catch (err) {
		console.error("comments: create failed —", err);
		return json({ error: "could not save your comment right now" }, 502);
	}
};
// \0virtual:astro:page:src/pages/api/comments@_@ts
var page = () => comments_exports;
export { page };
