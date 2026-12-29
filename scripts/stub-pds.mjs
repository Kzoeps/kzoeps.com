// A tiny in-memory stand-in for the owner's PDS, used by local comment work and
// by Lighthouse CI so the comments endpoint answers without touching real data.
// Never deployed. Import { start } or run directly (`node scripts/stub-pds.mjs 4999`).
import http from 'node:http';

export function start(port = 4999) {
  const records = new Map();
  let seq = 1;
  const json = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      if (req.method === 'POST' && url.pathname === '/xrpc/com.atproto.server.createSession') {
        const b = JSON.parse(raw || '{}');
        if (!b.identifier || !b.password) return json(res, 401, { error: 'Unauthorized' });
        return json(res, 200, { accessJwt: 'stub.access', refreshJwt: 'stub.refresh', did: 'did:plc:stub', handle: b.identifier });
      }
      if (req.method === 'POST' && url.pathname === '/xrpc/com.atproto.repo.createRecord') {
        if (req.headers.authorization !== 'Bearer stub.access') return json(res, 401, { error: 'AuthRequired' });
        const b = JSON.parse(raw || '{}');
        if (!b.collection || !b.record) return json(res, 400, { error: 'InvalidRequest' });
        const rkey = `stub${String(seq++).padStart(4, '0')}`;
        const list = records.get(b.collection) ?? [];
        list.push({ uri: `at://${b.repo}/${b.collection}/${rkey}`, cid: 'bafystub', value: b.record });
        records.set(b.collection, list);
        return json(res, 200, { uri: `at://${b.repo}/${b.collection}/${rkey}`, cid: 'bafystub' });
      }
      if (req.method === 'GET' && url.pathname === '/xrpc/com.atproto.repo.listRecords') {
        const col = url.searchParams.get('collection');
        return json(res, 200, { records: [...(records.get(col) ?? [])] });
      }
      json(res, 404, { error: 'NotFound', path: url.pathname });
    });
  });

  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && process.argv[1].endsWith('stub-pds.mjs')) {
  start(Number(process.argv[2] ?? 4999)).then((s) => {
    console.log(`stub PDS on http://127.0.0.1:${s.address().port}`);
  });
}
