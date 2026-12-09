// Local backend: serves the web app and stores data in SQLite.
// Data model mirrors Firestore (collections of JSON documents) so moving to
// Firebase later is a straight copy. No npm dependencies (Node >= 22.13).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { buildSeed } from '../js/seed.js';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(process.env.PORT) || 8080;
const DB_PATH = process.env.DB_PATH || join(ROOT, 'data', 'nochebuena.db');
const PASSWORD = process.env.ORGANIZER_PASSWORD || '';
if (!PASSWORD) {
  console.error('Missing ORGANIZER_PASSWORD environment variable.');
  process.exit(1);
}

const COLLECTIONS = new Set(['guests', 'items', 'categories', 'dishes', 'suggestions', 'settings']);
const PUBLIC_PATHS = ['index.html', 'manifest.webmanifest', 'icons/', 'js/', 'css/', 'datos/'];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

// ---------- Database ----------

mkdirSync(dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS docs (
    col  TEXT NOT NULL,
    id   TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (col, id)
  );
`);
const q = {
  list: db.prepare('SELECT id, data FROM docs WHERE col = ?'),
  get: db.prepare('SELECT data FROM docs WHERE col = ? AND id = ?'),
  put: db.prepare('INSERT INTO docs (col, id, data) VALUES (?, ?, ?) ON CONFLICT (col, id) DO UPDATE SET data = excluded.data'),
  del: db.prepare('DELETE FROM docs WHERE col = ? AND id = ?'),
  count: db.prepare('SELECT COUNT(*) AS n FROM docs'),
  clear: db.prepare('DELETE FROM docs'),
};

const list = col => q.list.all(col).map(r => ({ ...JSON.parse(r.data), id: r.id }));
const get = (col, id) => { const r = q.get.get(col, id); return r ? { ...JSON.parse(r.data), id } : null; };
const put = (col, id, doc) => { const { id: _, ...data } = doc; q.put.run(col, id, JSON.stringify(data)); };

function replaceAll(data) {
  db.exec('BEGIN');
  try {
    q.clear.run();
    for (const col of COLLECTIONS) for (const doc of data[col] || []) put(col, String(doc.id || randomUUID()), doc);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

if (q.count.get().n === 0) {
  // Real data (datos/<name>.csv) is git-ignored; fall back to the committed examples.
  const file = name => { try { return readFileSync(join(ROOT, 'datos', name), 'utf8'); } catch { return ''; } };
  const text = name => file(`${name}.csv`) || file(`${name}.example.csv`);
  replaceAll(buildSeed({ comensales: text('comensales'), productos: text('productos'), partidas: text('partidas'), cuota: text('cuota') }));
  console.log('Empty database: loaded initial data from datos/*.csv');
}

// ---------- Auth (single organizer password) ----------

const TOKEN = createHash('sha256').update(`nochebuena:${PASSWORD}`).digest('hex');
const isOrg = req => {
  const given = Buffer.from((req.headers.authorization || '').replace(/^Bearer /, ''));
  const expected = Buffer.from(TOKEN);
  return given.length === expected.length && timingSafeEqual(given, expected);
};

// ---------- Live updates (Server-Sent Events) ----------

const clients = new Set();
const notify = col => { for (const res of clients) res.write(`event: change\ndata: ${JSON.stringify({ col })}\n\n`); };
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25000).unref();

// ---------- HTTP helpers ----------

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const fail = (res, status, error) => send(res, status, { error });

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 5 * 1024 * 1024) throw Object.assign(new Error('Body too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

// Same constraints as firestore.rules for guests (not signed in).
function validGuestSuggestion(d) {
  const keys = Object.keys(d);
  return keys.every(k => ['text', 'author', 'authorId', 'votes', 'status'].includes(k))
    && typeof d.text === 'string' && d.text.trim().length > 0 && d.text.length <= 300
    && typeof d.author === 'string' && d.author.length <= 60
    && d.status === 'open'
    && Array.isArray(d.votes) && d.votes.length <= 1;
}

// ---------- API ----------

async function api(req, res, parts) {
  const [col, id, sub] = parts;
  const org = isOrg(req);

  if (col === 'health' && req.method === 'GET') return send(res, 200, { ok: true });

  if (col === 'login' && req.method === 'POST') {
    const { password } = await readJson(req);
    return password === PASSWORD ? send(res, 200, { token: TOKEN }) : fail(res, 401, 'Contraseña incorrecta');
  }

  if (col === 'events' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (col === 'import' && req.method === 'POST') {
    if (!org) return fail(res, 401, 'Solo la organización');
    replaceAll(await readJson(req));
    for (const c of COLLECTIONS) notify(c);
    return send(res, 200, { ok: true });
  }

  if (!COLLECTIONS.has(col)) return fail(res, 404, 'Not found');

  if (req.method === 'GET' && !id) {
    const docs = list(col);
    return send(res, 200, col === 'dishes' && !org ? docs.filter(d => d.confirmed === true) : docs);
  }

  if (req.method === 'POST' && !id) {
    const data = await readJson(req);
    if (!org && !(col === 'suggestions' && validGuestSuggestion(data))) return fail(res, 401, 'Solo la organización');
    const newId = randomUUID();
    put(col, newId, { ...data, createdAt: Date.now() });
    notify(col);
    return send(res, 201, { id: newId });
  }

  // Guests can add or remove their own single vote.
  if (req.method === 'POST' && col === 'suggestions' && id && sub === 'vote') {
    const { guestId, on } = await readJson(req);
    const doc = get(col, id);
    if (!doc || typeof guestId !== 'string' || !guestId) return fail(res, 400, 'Bad request');
    const votes = new Set(doc.votes || []);
    on ? votes.add(guestId) : votes.delete(guestId);
    put(col, id, { ...doc, votes: [...votes] });
    notify(col);
    return send(res, 200, { ok: true });
  }

  if (!id || sub) return fail(res, 404, 'Not found');
  if (!org) return fail(res, 401, 'Solo la organización');

  if (req.method === 'PATCH' || req.method === 'PUT') {
    const data = await readJson(req);
    const doc = get(col, id);
    if (!doc && req.method === 'PATCH') return fail(res, 404, 'Not found');
    put(col, id, { ...(doc || {}), ...data });
    notify(col);
    return send(res, 200, { ok: true });
  }

  if (req.method === 'DELETE') {
    q.del.run(col, id);
    notify(col);
    return send(res, 204);
  }

  return fail(res, 405, 'Method not allowed');
}

// ---------- Static files ----------

async function serveStatic(req, res, path) {
  const rel = normalize(decodeURIComponent(path)).replace(/^[/\\]+/, '') || 'index.html';
  if (!PUBLIC_PATHS.some(p => rel === p || (p.endsWith('/') && rel.startsWith(p))) || rel.includes('..')) {
    return fail(res, 404, 'Not found');
  }
  const file = join(ROOT, rel);
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(await readFile(file));
  } catch {
    fail(res, 404, 'Not found');
  }
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname.startsWith('/api/')) return await api(req, res, pathname.slice(5).split('/').filter(Boolean));
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
    return await serveStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) fail(res, err.status || 500, err.status ? err.message : 'Server error');
  }
}).listen(PORT, () => console.log(`Nochebuena running on http://localhost:${PORT} (db: ${DB_PATH})`));
