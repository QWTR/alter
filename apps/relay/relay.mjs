#!/usr/bin/env node
// ALTTER Relay — put ALTTER on your own domain from any server (a VPS with Windows or Linux).
// Your computer dials out to this relay over a WebSocket and the relay forwards every web request to it,
// so nothing has to be opened on your computer or router. Zero dependencies, Node 20+.
//
//   ALTER_RELAY_KEY=<secret> node relay.mjs            (listens on 127.0.0.1:8787 by default)
//   env: ALTER_RELAY_PORT, ALTER_RELAY_HOST, ALTER_RELAY_KEY — or put them in relay.env next to this file (KEY=value lines)
// Put an https server in front (setup-vps.ps1 sets up Caddy with a free certificate).
//
// Hosted links (optional, for a service that hosts ALTTER links for paying users):
//   ALTER_HOSTED_DOMAIN=altter.v-room.app   turns it on; each account gets https://<id>.altter.v-room.app
//                                           (needs a wildcard DNS record and certificate) …
//   ALTER_HOSTED_PATHS=1                    … or, without a wildcard, https://altter.v-room.app/h/<id> (a cookie picks the computer)
//   STRIPE_SECRET_KEY, STRIPE_PRICE_ALTTER (a recurring price id), STRIPE_WEBHOOK_SECRET   payments through Stripe Checkout
//   ALTER_HOSTED_GRACE_DAYS=3               how long a link keeps working after a payment is missed
// The computer with ALTER_RELAY_KEY stays the main one: requests without an account go to it, exactly as before.
import { createCipheriv, createECDH, createHash, createHmac, createPrivateKey, randomBytes, sign, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect as tcpConnect } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// relay.env: KEY=value lines (no quotes needed); the process environment wins
try {
  for (const line of readFileSync(join(HERE, 'relay.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const PORT = Number(process.env.ALTER_RELAY_PORT || 8787);
const HOST = process.env.ALTER_RELAY_HOST || '127.0.0.1';
const KEY = process.env.ALTER_RELAY_KEY || '';
if (KEY.length < 16) {
  console.error('Set ALTER_RELAY_KEY to a secret of at least 16 characters (e.g. ' + randomBytes(24).toString('base64url') + ')');
  process.exit(1);
}
const same = (x, y) => {
  const a = Buffer.from(String(x ?? ''));
  const b = Buffer.from(String(y ?? ''));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
};
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- a minimal WebSocket (server side: text frames, ping/pong, close) ----------
function wsAccept(req, socket) {
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 20_000);
  const peer = { socket, onmessage: () => {}, onclose: () => {}, open: true };
  let buf = Buffer.alloc(0);
  let parts = [];
  const frame = (op, payload) => {
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => {
      const h = Buffer.alloc(10);
      h[0] = 0x80 | op;
      h[1] = 127;
      h.writeBigUInt64BE(BigInt(n), 2);
      return h;
    })();
    if (peer.open) socket.write(Buffer.concat([head, payload]));
  };
  peer.send = (text) => frame(1, Buffer.from(text));
  peer.close = (code = 1000) => {
    if (!peer.open) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code);
    frame(8, p);
    peer.open = false;
    socket.end();
  };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80;
      const op = buf[0] & 0x0f;
      const masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      const maskAt = off;
      if (masked) off += 4;
      if (buf.length < off + len) return;
      let data = buf.subarray(off, off + len);
      if (masked) {
        const m = buf.subarray(maskAt, maskAt + 4);
        data = Buffer.from(data);
        for (let i = 0; i < data.length; i++) data[i] ^= m[i & 3];
      }
      buf = buf.subarray(off + len);
      if (op === 8) return peer.close();
      if (op === 9) { frame(10, data); continue; }
      if (op === 10) continue;
      parts.push(data);
      if (fin) {
        const msg = Buffer.concat(parts).toString();
        parts = [];
        peer.onmessage(msg);
      }
    }
  });
  const gone = () => {
    if (peer.gone) return;
    peer.gone = true;
    peer.open = false;
    peer.onclose();
  };
  socket.on('close', gone);
  socket.on('error', gone);
  return peer;
}

// ---------- Web Push (encrypted payloads + VAPID) ----------
const b64u = (b) => Buffer.from(b).toString('base64url');
const hk = (salt, ikm, info, n) => createHmac('sha256', createHmac('sha256', salt).update(ikm).digest()).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, n);
function encrypt(sub, payload) {
  const ua = Buffer.from(sub.keys.p256dh, 'base64url');
  const auth = Buffer.from(sub.keys.auth, 'base64url');
  const ecdh = createECDH('prime256v1');
  const as = ecdh.generateKeys();
  const ikm = hk(auth, ecdh.computeSecret(ua), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const salt = randomBytes(16);
  const c = createCipheriv('aes-128-gcm', hk(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12));
  const body = Buffer.concat([c.update(Buffer.concat([payload, Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head, 0);
  head.writeUInt32BE(4096, 16);
  head[20] = as.length;
  return Buffer.concat([head, as, body]);
}
function vapidHeader(endpoint, v) {
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const p = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://github.com/QWTR/alter' }));
  const pub = Buffer.from(v.publicKey, 'base64url');
  const key = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: v.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  return `vapid t=${h}.${p}.${b64u(sign('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }))}, k=${v.publicKey}`;
}

// ---------- hosted accounts ----------
const HOSTED = (process.env.ALTER_HOSTED_DOMAIN || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const PATHS = HOSTED && /^(1|true|yes)$/i.test(process.env.ALTER_HOSTED_PATHS || '');
const GRACE_DAYS = Number(process.env.ALTER_HOSTED_GRACE_DAYS || 3);
const DATA = join(HERE, 'hosted');
const ACCOUNTS = join(DATA, 'accounts.json');
if (HOSTED) mkdirSync(DATA, { recursive: true });
let accounts = [];
try { if (HOSTED && existsSync(ACCOUNTS)) accounts = JSON.parse(readFileSync(ACCOUNTS, 'utf8')); } catch (e) { log('accounts.json unreadable:', e.message); }
const saveAccounts = () => { const t = ACCOUNTS + '.tmp'; writeFileSync(t, JSON.stringify(accounts, null, 1), { mode: 0o600 }); renameSync(t, ACCOUNTS); };
const active = (a) => a && !a.disabled && Date.parse(a.until) > Date.now();
const linkOf = (a) => PATHS ? `https://${HOSTED}/h/${a.id}` : `https://${a.id}.${HOSTED}`;
const newId = () => { for (;;) { const id = randomBytes(5).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 7); if (id.length === 7 && /^[a-z]/.test(id) && !accounts.some((a) => a.id === id)) return id; } };

// ---------- one tenant = one computer (the main one, or a hosted account) ----------
const tenants = new Map(); // id → { id, alter, waiting, seq, watch, state, offlineSince, toldOffline }
function tenant(id) {
  let t = tenants.get(id);
  if (!t) {
    const file = id === 'main' ? join(HERE, 'watch.json') : join(DATA, `watch-${id}.json`);
    let watch = null;
    try { if (existsSync(file)) watch = JSON.parse(readFileSync(file, 'utf8')); } catch {}
    t = { id, file, alter: null, waiting: new Map(), seq: 0, watch, state: new Map(), offlineSince: null, toldOffline: false };
    tenants.set(id, t);
  }
  return t;
}
tenant('main');
if (HOSTED) for (const a of accounts) if (active(a)) tenant(a.id);

function attach(t, peer) {
  if (t.alter) t.alter.close(4000);
  t.alter = peer;
  log(`ALTTER connected (${t.id})`);
  if (t.toldOffline) pushAll(t, { title: L(t, 'online'), body: '', url: '/', tag: 'alttter-offline', level: 'ok' });
  t.toldOffline = false;
  t.offlineSince = null;
  t.state.clear();
  const ping = setInterval(() => peer.send(JSON.stringify({ t: 'ping' })), 25_000);
  peer.onmessage = (text) => {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'watch') {
      t.watch = { monitors: m.monitors || [], push: m.push || null, labels: m.labels || {} };
      for (const x of t.watch.monitors) if (x.status && !t.state.has(x.id)) t.state.set(x.id, { status: x.status, next: 0 });
      try { writeFileSync(t.file, JSON.stringify(t.watch), { mode: 0o600 }); } catch {}
      return;
    }
    const w = t.waiting.get(m.id);
    if (!w) return;
    if (m.t === 'head') {
      const h = { ...(m.headers || {}) };
      delete h['transfer-encoding'];
      delete h.connection;
      w.res.writeHead(m.status || 502, h);
      w.res.flushHeaders?.();
    } else if (m.t === 'data') w.res.write(Buffer.from(m.d, 'base64'));
    else if (m.t === 'end') {
      t.waiting.delete(m.id);
      w.res.end();
    }
  };
  peer.onclose = () => {
    clearInterval(ping);
    if (t.alter !== peer) return;
    t.alter = null;
    log(`ALTTER disconnected (${t.id})`);
    for (const [id, w] of t.waiting) {
      if (!w.res.headersSent) w.res.writeHead(502, { 'content-type': 'text/plain' });
      w.res.end();
      t.waiting.delete(id);
    }
  };
}

// ---------- watchdog: while a computer is off, the relay keeps an eye on what its ALTTER watches ----------
const GRACE = Number(process.env.ALTER_RELAY_GRACE_MS || 90_000);
async function pushAll(t, msg) {
  if (!t.watch?.push?.vapid || !t.watch.push.subs?.length) return;
  const payload = Buffer.from(JSON.stringify({ ...msg, ts: Date.now() }));
  await Promise.all(t.watch.push.subs.map((sub) => fetch(sub.endpoint, {
    method: 'POST',
    headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: msg.level === 'error' ? 'high' : 'normal', authorization: vapidHeader(sub.endpoint, t.watch.push.vapid) },
    body: encrypt(sub, payload),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null)));
}
async function check(m) {
  const t0 = Date.now();
  try {
    if (m.type === 'tcp') {
      const [, host, port] = m.target.match(/^(.+):(\d+)$/) || [];
      if (!host) return { ok: false, message: 'Use host:port' };
      await new Promise((res, rej) => { const s = tcpConnect({ host, port: Number(port) }); s.setTimeout(10000); s.once('connect', () => { s.destroy(); res(); }); s.once('timeout', () => { s.destroy(); rej(new Error('timeout')); }); s.once('error', rej); });
      return { ok: true, message: `Port ${port} open` };
    }
    const url = /^https?:\/\//i.test(m.target) ? m.target : `https://${m.target}`;
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
    return { ok: r.status < 400, message: `HTTP ${r.status} ${r.statusText}`.trim() + ` · ${Date.now() - t0} ms` };
  } catch (e) {
    return { ok: false, message: e.cause?.code || e.message };
  }
}
const L = (t, k, name) => (t.watch?.labels?.[k] || k).replace('{name}', name || '');
setInterval(async () => {
  for (const t of tenants.values()) {
    if (!t.watch) continue;
    if (t.alter) { t.offlineSince = null; continue; }
    t.offlineSince ??= Date.now();
    if (Date.now() - t.offlineSince < GRACE) continue;
    if (!t.toldOffline) {
      t.toldOffline = true;
      pushAll(t, { title: L(t, 'offline'), body: L(t, 'offlineBody'), url: '/', tag: 'alttter-offline', level: 'warn' });
    }
    for (const m of t.watch.monitors || []) {
      const st = t.state.get(m.id) || { status: m.status || 'unknown', next: 0 };
      if (Date.now() < st.next) continue;
      st.next = Date.now() + Math.max(1, m.everyMinutes || 5) * 60_000;
      t.state.set(m.id, st);
      const r = await check(m);
      const status = r.ok ? 'ok' : 'fail';
      if (status !== st.status && st.status !== 'unknown' || (status === 'fail' && st.status === 'unknown')) {
        pushAll(t, { title: L(t, status === 'fail' ? 'fail' : 'ok', m.name), body: `${r.message}\n${L(t, 'fromRelay')}`, url: m.url || '/', tag: `alert-${m.id}`, level: status === 'fail' ? 'error' : 'ok' });
        log('watchdog', t.id, m.name, status, r.message);
      }
      st.status = status;
    }
  }
}, Math.min(20_000, GRACE));

// ---------- Stripe (plain HTTPS calls, no SDK) ----------
const STRIPE = process.env.STRIPE_SECRET_KEY || '';
const PRICE = process.env.STRIPE_PRICE_ALTTER || '';
const WHSEC = process.env.STRIPE_WEBHOOK_SECRET || '';
const form = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => {
  const key = pre ? `${pre}[${k}]` : k;
  return v && typeof v === 'object' ? [form(v, key)] : v === undefined ? [] : [`${encodeURIComponent(key)}=${encodeURIComponent(v)}`];
}).filter(Boolean).join('&');
async function stripe(method, path, body) {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${STRIPE}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: body ? form(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `Stripe ${r.status}`);
  return j;
}
/** A webhook is genuine when its signature matches STRIPE_WEBHOOK_SECRET (and is under 5 minutes old). */
function stripeSigned(raw, header) {
  if (!WHSEC || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
  const ts = Number(parts.t);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const mac = createHmac('sha256', WHSEC).update(`${ts}.${raw}`).digest('hex');
  return String(header).split(',').some((p) => p.startsWith('v1=') && same(p.slice(3), mac));
}
const periodEnd = (sub) => new Date(((sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? 0) * 1000) + GRACE_DAYS * 86_400_000).toISOString();
/** After a paid checkout: the account for this claim (created once). */
async function accountFromSession(sessionId) {
  const s = await stripe('GET', `checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`);
  if (s.status !== 'complete' || !['paid', 'no_payment_required'].includes(s.payment_status)) return null;
  const claim = s.client_reference_id || s.metadata?.claim;
  let a = accounts.find((x) => x.session === s.id || (claim && x.claim === claim));
  if (!a) {
    a = { id: newId(), key: randomBytes(32).toString('base64url'), claim, session: s.id, customer: s.customer, sub: s.subscription?.id ?? s.subscription, email: s.customer_details?.email ?? '', created: new Date().toISOString(), until: periodEnd(s.subscription) };
    accounts.push(a);
    saveAccounts();
    tenant(a.id);
    log('hosted: new account', a.id);
  }
  return a;
}

const page = (title, body, status = 200) => [status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ALTTER</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0a12;color:#efeef6;font:16px system-ui,sans-serif}div{max-width:460px;text-align:center;padding:24px}h1{font-size:22px}p{opacity:.75;line-height:1.5}a{color:#9b8cff}</style>
<div><h1>${title}</h1>${body}</div>`];
const json = (o, status = 200) => [status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }, JSON.stringify(o)];
const readBody = (req, max = 1 << 20) => new Promise((res, rej) => { let n = 0; const c = []; req.on('data', (d) => { n += d.length; if (n > max) { rej(new Error('too big')); req.destroy(); } else c.push(d); }); req.on('end', () => res(Buffer.concat(c).toString())); req.on('error', rej); });
const claimOk = (c) => /^[A-Za-z0-9_-]{20,64}$/.test(String(c || ''));

// ---------- licence keys: builds made for somebody else ask here whether their key still works ----------
// The owner (whoever holds ALTER_RELAY_KEY) makes keys, switches them off and on, and frees them from a computer.
// Every "yes" is signed with ALTER_LIC_SIGN (an Ed25519 private key), so an app cannot be fooled by a fake server.
const LIC_SIGN = process.env.ALTER_LIC_SIGN || '';
const LIC_GRACE_H = Number(process.env.ALTER_LIC_GRACE_HOURS || 72); // how long an app keeps working without reaching the relay
const LIC_FILE = join(HERE, 'licences', 'licences.json');
// the signing key: ALTER_LIC_SIGN, or the file the owner's ALTTER sent once (licences/sign.key) — it never has to be typed or uploaded by hand
const LIC_KEYFILE = join(HERE, 'licences', 'sign.key');
const toSigner = (b64) => createPrivateKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'pkcs8' });
let licSigner = null;
try { if (LIC_SIGN) licSigner = toSigner(LIC_SIGN); else if (existsSync(LIC_KEYFILE)) licSigner = toSigner(readFileSync(LIC_KEYFILE, 'utf8').trim()); } catch (e) { console.error('The licence signing key is not valid: ' + e.message); }
let licences = [];
try { licences = JSON.parse(readFileSync(LIC_FILE, 'utf8')); } catch { /* none yet */ }
const licSave = () => { mkdirSync(dirname(LIC_FILE), { recursive: true }); writeFileSync(LIC_FILE + '.tmp', JSON.stringify(licences, null, 1)); renameSync(LIC_FILE + '.tmp', LIC_FILE); };
const licHash = (key) => createHash('sha256').update('altter-key:' + String(key).trim().toUpperCase()).digest('hex');
const licPublic = (l) => ({ id: l.id, name: l.name, hint: l.hint, created: l.created, until: l.until ?? null, revoked: !!l.revoked, seats: l.seats ?? 1, machines: (l.machines ?? []).map((m) => ({ id: m.id.slice(0, 8), host: m.host, first: m.first, last: m.last, v: m.v })), lastSeen: l.lastSeen ?? null, lastDenied: l.lastDenied ?? null });
const licTries = new Map(); // ip → [times]: guessing keys is slowed down
function licLimited(ip) {
  const now = Date.now();
  const a = (licTries.get(ip) ?? []).filter((t) => now - t < 60_000);
  a.push(now); licTries.set(ip, a);
  if (licTries.size > 5000) licTries.clear();
  return a.length > 30;
}
const isOwner = (req) => { const k = String(req.headers['x-alter-key'] || ''); return k.length === KEY.length && timingSafeEqual(Buffer.from(k), Buffer.from(KEY)); };
async function licence(req, p) {
  // the owner's ALTTER hands over the signing key once (kept if one is already there)
  if (p === '/_alter/lic/admin/setup' && req.method === 'POST') {
    if (!isOwner(req)) return json({ error: 'Not allowed' }, 401);
    if (licSigner) return json({ ok: true, kept: true });
    let b = {};
    try { b = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}'); } catch { /* empty */ }
    try { licSigner = toSigner(String(b.sign || '')); } catch { return json({ error: 'Not a valid signing key' }, 400); }
    mkdirSync(dirname(LIC_KEYFILE), { recursive: true });
    writeFileSync(LIC_KEYFILE, String(b.sign), { mode: 0o600 });
    log('licence signing key received');
    return json({ ok: true });
  }
  if (!licSigner) return json({ ok: false, reason: 'error', error: 'Licences are not set up on this relay yet.' }, 503);
  if (p === '/_alter/lic/check' && req.method === 'POST') {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (licLimited(ip)) return json({ ok: false, reason: 'error', error: 'Too many tries, wait a minute.' }, 429);
    let b = {};
    try { b = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}'); } catch { /* empty */ }
    const mach = String(b.machine || '');
    if (!/^[a-f0-9]{16,64}$/.test(mach) || !b.key) return json({ ok: false, reason: 'unknown' }, 401);
    const l = licences.find((x) => x.hash === licHash(b.key));
    if (!l) return json({ ok: false, reason: 'unknown' }, 401);
    const now = new Date().toISOString();
    const deny = (reason) => { l.lastDenied = { at: now, reason, host: String(b.host || '').slice(0, 60) }; licSave(); return json({ ok: false, reason }, 403); };
    if (l.revoked) return deny('revoked');
    if (l.until && Date.parse(l.until) < Date.now()) return deny('expired');
    l.machines ??= [];
    let m = l.machines.find((x) => x.id === mach);
    if (!m) {
      if (l.machines.length >= (l.seats ?? 1)) return deny('machine');
      m = { id: mach, first: now };
      l.machines.push(m);
    }
    m.last = now; m.host = String(b.host || '').slice(0, 60); m.v = String(b.v || '').slice(0, 20);
    l.lastSeen = now;
    licSave();
    // good until the grace runs out, but never past the key's own end date
    const exp = Math.min(Date.now() + LIC_GRACE_H * 3600_000, l.until ? Date.parse(l.until) : Infinity);
    const body = Buffer.from(JSON.stringify({ k: l.id, m: mach, iat: Date.now(), exp, name: l.name, until: l.until ?? null })).toString('base64url');
    return json({ ok: true, token: body + '.' + sign(null, Buffer.from(body), licSigner).toString('base64url') });
  }
  if (!p.startsWith('/_alter/lic/admin/')) return json({ error: 'Not found' }, 404);
  if (!isOwner(req)) return json({ error: 'Not allowed' }, 401);
  const act = p.slice('/_alter/lic/admin/'.length);
  if (act === 'list' && req.method === 'GET') return json({ licences: licences.map(licPublic), graceHours: LIC_GRACE_H });
  if (req.method !== 'POST') return json({ error: 'Not found' }, 404);
  let b = {};
  try { b = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}'); } catch { /* empty */ }
  if (act === 'create') {
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return json({ error: 'Give the key a name (who it is for).' }, 400);
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const key = 'ALT-' + Array.from({ length: 4 }, () => Array.from(randomBytes(5), (x) => A[x % A.length]).join('')).join('-');
    const days = Number(b.days) || 0;
    const l = { id: randomBytes(6).toString('hex'), name, hash: licHash(key), hint: key.slice(0, 9) + '…' + key.slice(-3), created: new Date().toISOString(), until: days > 0 ? new Date(Date.now() + days * 86400_000).toISOString() : null, seats: Math.max(1, Math.min(50, Number(b.seats) || 1)), revoked: false, machines: [] };
    licences.push(l); licSave();
    log('licence created:', l.id, name);
    return json({ key, licence: licPublic(l) }); // the key itself is shown only this once
  }
  const l = licences.find((x) => x.id === b.id);
  if (!l) return json({ error: 'No such key' }, 404);
  if (act === 'revoke') l.revoked = true;
  else if (act === 'restore') l.revoked = false;
  else if (act === 'unbind') l.machines = [];
  else if (act === 'update') { if (b.name) l.name = String(b.name).slice(0, 80); if (b.seats) l.seats = Math.max(1, Math.min(50, Number(b.seats))); if ('days' in b) l.until = Number(b.days) > 0 ? new Date(Date.now() + Number(b.days) * 86400_000).toISOString() : null; }
  else if (act === 'delete') licences = licences.filter((x) => x !== l);
  else return json({ error: 'Not found' }, 404);
  licSave();
  log('licence', act + ':', l.id, l.name);
  return json({ ok: true, licence: act === 'delete' ? null : licPublic(l) });
}

/** The relay's own pages under /_alter/ (health, buying a hosted link, Stripe, licence keys). Returns null for everything else. */
async function own(req, url) {
  const p = url.pathname.replace(/^\/h\/[a-z0-9]+(?=\/_alter\/)/, '');
  if (p.startsWith('/_alter/lic/')) return licence(req, p);
  if (p === '/_alter/health') {
    // the health of the computer this address belongs to (/h/<id>/…, <id>.domain or the cookie), else the main one
    const hid = url.pathname.match(/^\/h\/([a-z0-9]+)\//)?.[1];
    const r = hid ? { a: accounts.find((x) => x.id === hid) } : route(req, url);
    const mine = r.a ? (active(r.a) ? tenant(r.a.id) : null) : r.none ? null : tenants.get('main');
    if (r.a || r.none) return json({ ok: true, connected: !!mine?.alter, active: !!mine });
    const main = tenants.get('main');
    return json({ ok: true, connected: !!main.alter, watching: main.watch?.monitors?.length ?? 0, phones: main.watch?.push?.subs?.length ?? 0, hosted: HOSTED ? { on: true, billing: !!(STRIPE && PRICE), accounts: accounts.filter(active).length, online: [...tenants.values()].filter((t) => t.id !== 'main' && t.alter).length } : { on: false } });
  }
  if (!p.startsWith('/_alter/') || p === '/_alter/connect') return null;
  if (!HOSTED) return json({ error: 'hosted links are not on here' }, 404);
  // ALTTER asks what hosted links cost / whether buying works here
  if (p === '/_alter/plans') return json({ ok: true, billing: !!(STRIPE && PRICE), domain: HOSTED, paths: PATHS });
  // 1) ALTTER opens this in the browser with a claim it made → Stripe Checkout
  if (p === '/_alter/buy') {
    const claim = url.searchParams.get('claim');
    if (!claimOk(claim)) return page('Link wygasł', '<p>Otwórz zakup jeszcze raz z ALTTER-a: Ustawienia → Internet → Stały link ALTTER.</p>', 400);
    if (!STRIPE || !PRICE) return page('Płatności jeszcze nie działają', '<p>Ten serwer nie ma jeszcze skonfigurowanych płatności. Spróbuj później.</p>', 503);
    const base = `https://${HOSTED}`;
    const s = await stripe('POST', 'checkout/sessions', {
      mode: 'subscription', 'line_items[0][price]': PRICE, 'line_items[0][quantity]': 1, client_reference_id: claim, 'metadata[claim]': claim,
      'subscription_data[metadata][claim]': claim, allow_promotion_codes: 'true',
      success_url: `${base}/_alter/paid?session={CHECKOUT_SESSION_ID}`, cancel_url: `${base}/_alter/cancelled`,
    });
    return [303, { location: s.url, 'cache-control': 'no-store' }, ''];
  }
  // 2) Stripe sends the buyer back here
  if (p === '/_alter/paid') {
    const a = await accountFromSession(url.searchParams.get('session') || '').catch((e) => { log('hosted paid:', e.message); return null; });
    if (!a) return page('Płatność w toku', '<p>Stripe jeszcze nie potwierdził płatności. Odśwież tę stronę za chwilę.</p>', 202);
    return page('Gotowe — stały link jest Twój', `<p>Wróć do ALTTER-a: połączy się sam w ciągu kilku sekund.</p><p>Twój link:<br><b>${linkOf(a)}</b></p>`);
  }
  if (p === '/_alter/cancelled') return page('Zakup przerwany', '<p>Nic nie zostało pobrane. Możesz wrócić do ALTTER-a.</p>');
  // 3) ALTTER polls with its claim until the account exists, then keeps the key
  const cm = p.match(/^\/_alter\/claim\/([A-Za-z0-9_-]+)$/);
  if (cm) {
    if (!claimOk(cm[1])) return json({ error: 'bad claim' }, 400);
    const a = accounts.find((x) => x.claim && same(x.claim, cm[1]));
    if (!a) return json({ ready: false });
    if (Date.now() - Date.parse(a.created) > 7 * 86_400_000) return json({ error: 'claim expired' }, 410);
    return json({ ready: true, id: a.id, key: a.key, url: linkOf(a), until: a.until });
  }
  // the account's state, for Settings → Internet (the key is the login)
  if (p === '/_alter/account' || p === '/_alter/portal') {
    const k = req.headers['x-alter-key'] || url.searchParams.get('key');
    const a = accounts.find((x) => same(x.key, k));
    if (!a) return json({ error: 'unknown key' }, 404);
    if (p === '/_alter/account') return json({ id: a.id, url: linkOf(a), until: a.until, active: active(a), online: !!tenants.get(a.id)?.alter });
    if (!STRIPE || !a.customer) return json({ error: 'billing off' }, 503);
    const s = await stripe('POST', 'billing_portal/sessions', { customer: a.customer, return_url: linkOf(a) });
    return [303, { location: s.url, 'cache-control': 'no-store' }, ''];
  }
  // 4) Stripe webhooks keep "until" in step with the subscription
  if (p === '/_alter/stripe' && req.method === 'POST') {
    const raw = await readBody(req);
    if (!stripeSigned(raw, req.headers['stripe-signature'])) return json({ error: 'bad signature' }, 400);
    const ev = JSON.parse(raw), o = ev.data?.object ?? {};
    const subId = o.object === 'subscription' ? o.id : o.subscription;
    const a = accounts.find((x) => (subId && x.sub === subId) || (o.customer && x.customer === o.customer));
    if (ev.type === 'checkout.session.completed') await accountFromSession(o.id).catch((e) => log('hosted webhook:', e.message));
    else if (a && ['invoice.paid', 'invoice.payment_succeeded', 'customer.subscription.updated', 'customer.subscription.created'].includes(ev.type)) {
      const sub = o.object === 'subscription' ? o : await stripe('GET', `subscriptions/${subId}`).catch(() => null);
      if (sub && ['active', 'trialing', 'past_due'].includes(sub.status)) a.until = periodEnd(sub);
      else if (sub && ['canceled', 'unpaid', 'incomplete_expired'].includes(sub.status)) a.until = new Date().toISOString();
      saveAccounts();
    } else if (a && ev.type === 'customer.subscription.deleted') { a.until = new Date().toISOString(); saveAccounts(); }
    return json({ received: true });
  }
  return json({ error: 'not found' }, 404);
}

/** Which computer a request is for: the subdomain (<id>.domain), else the cookie set by an /h/<id> link, else the main one. */
const COOKIE = 'alter_h';
function route(req, url) {
  if (!HOSTED) return { t: tenants.get('main') };
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (host.endsWith('.' + HOSTED)) {
    const id = host.slice(0, -HOSTED.length - 1);
    const a = accounts.find((x) => x.id === id);
    return a ? { t: active(a) ? tenant(id) : null, a } : { none: true };
  }
  const hm = url.pathname.match(/^\/h\/([a-z0-9]+)(\/.*)?$/);
  if (hm) {
    const a = accounts.find((x) => x.id === hm[1]);
    if (!a) return { none: true };
    // remember the computer for this browser, then continue at the same place without the prefix (the #fragment survives the redirect)
    return { redirect: (hm[2] || '/') + url.search, cookie: `${COOKIE}=${a.id}; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax` };
  }
  const c = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-z0-9]+)`));
  if (c) {
    const a = accounts.find((x) => x.id === c[1]);
    if (a) return { t: active(a) ? tenant(a.id) : null, a };
  }
  return { t: tenants.get('main') };
}

const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ALTTER</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0a12;color:#efeef6;font:16px system-ui,sans-serif}
div{text-align:center;padding:24px}b{font-size:22px}p{opacity:.65}i{display:inline-block;width:10px;height:10px;border-radius:50%;background:#ff6b6b;margin-right:8px}</style>
<div><b><i></i>ALTTER is offline</b><p>The computer running ALTTER is off or not connected right now.<br>This page refreshes by itself.</p></div>
<script>if(/ALTTER-App//.test(navigator.userAgent))location.replace('https://localhost/?offline=1');else setTimeout(()=>location.reload(),8000)</script>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://relay');
  try {
    const o = await own(req, url);
    if (o) { res.writeHead(o[0], o[1]); return res.end(o[2]); }
  } catch (e) {
    log('relay page error:', e.message);
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Something went wrong, try again in a moment.');
  }
  const r = route(req, url);
  if (r.redirect) { res.writeHead(302, { location: r.redirect, 'set-cookie': r.cookie, 'cache-control': 'no-store' }); return res.end(); }
  const html = (req.headers.accept || '').includes('text/html');
  if (r.none || (r.a && !r.t)) {
    res.writeHead(r.none ? 404 : 402, { 'content-type': html ? 'text/html; charset=utf-8' : 'application/json' });
    return res.end(html ? page(r.none ? 'Nie ma takiego linku' : 'Ten link jest nieaktywny', r.none ? '<p>Sprawdź adres albo poproś o nowy link.</p>' : '<p>Subskrypcja tego linku wygasła. Właściciel może ją odnowić w ALTTER-ze: Ustawienia → Internet.</p>')[2] : JSON.stringify({ error: r.none ? 'no such link' : 'link inactive' }));
  }
  const t = r.t;
  if (!t.alter) {
    res.writeHead(503, { 'content-type': html ? 'text/html; charset=utf-8' : 'application/json', 'retry-after': '8' });
    return res.end(html ? OFFLINE : JSON.stringify({ error: 'ALTTER is offline' }));
  }
  const id = (++t.seq).toString(36);
  const peer = t.alter;
  t.waiting.set(id, { res });
  const headers = { ...req.headers };
  delete headers.connection;
  delete headers['keep-alive'];
  // the routing cookie is the relay's, not ALTTER's
  if (headers.cookie) headers.cookie = String(headers.cookie).split(/;\s*/).filter((c) => !c.startsWith(COOKIE + '=')).join('; ') || undefined;
  if (!headers.cookie) delete headers.cookie;
  const hasBody = !['GET', 'HEAD'].includes(req.method || 'GET');
  peer.send(JSON.stringify({ t: 'req', id, method: req.method, path: req.url, headers, body: hasBody }));
  if (hasBody) {
    req.on('data', (c) => peer.send(JSON.stringify({ t: 'body', id, d: c.toString('base64') })));
    req.on('end', () => peer.send(JSON.stringify({ t: 'bend', id })));
  }
  // the browser went away (closed tab, SSE stream dropped) → stop the request on the computer too
  res.on('close', () => {
    if (t.waiting.delete(id)) peer.send(JSON.stringify({ t: 'abort', id }));
  });
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://relay');
  if (!/(^|\/)_alter\/connect$/.test(url.pathname) || req.headers.upgrade?.toLowerCase() !== 'websocket') return socket.destroy();
  const peer = wsAccept(req, socket);
  const key = url.searchParams.get('key');
  if (same(key, KEY)) return attach(tenants.get('main'), peer);
  const a = HOSTED ? accounts.find((x) => same(x.key, key)) : null;
  if (a && active(a)) return attach(tenant(a.id), peer);
  log(a ? `hosted ${a.id}: subscription ended, connection refused` : 'rejected a connection with a wrong key from', a ? '' : req.headers['x-forwarded-for'] || socket.remoteAddress);
  return peer.close(a ? 4002 : 4001);
});

server.requestTimeout = 0; // long-lived event streams
server.headersTimeout = 30_000;
server.listen(PORT, HOST, () => log(`ALTTER Relay on http://${HOST}:${PORT} — waiting for ALTTER to connect${HOSTED ? ` · hosted links on ${PATHS ? HOSTED + '/h/<id>' : '<id>.' + HOSTED}${STRIPE && PRICE ? ' with Stripe' : ' (no billing yet)'}` : ''}`));
