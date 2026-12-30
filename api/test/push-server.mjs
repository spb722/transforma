/* The real server.js in its own process, with a local server standing in for the push services. */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { signedSession, tempCoachingData } from './coaching-helpers.mjs';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Loaded before server.js, so the server itself needs no setting for tests. It listens on loopback
// only, the 10 s reminder check runs every 50 ms, a push has 0.3 s instead of 10 s, and every
// outgoing HTTPS request, whatever its host, goes to the local server.
const preload = pushPort => 'data:text/javascript,' + encodeURIComponent(`import net from 'node:net'; import http from 'node:http'; import https from 'node:https';
  const { listen } = net.Server.prototype, real = globalThis.fetch, every = setInterval, later = setTimeout;
  net.Server.prototype.listen = function (port, ready) { return listen.call(this, port, '127.0.0.1', ready); };
  globalThis.setInterval = (fn, ms) => every(fn, ms === 10000 ? 50 : ms);
  globalThis.setTimeout = (fn, ms, ...rest) => later(fn, ms === 10000 ? 300 : ms, ...rest);
  globalThis.fetch = (url, init) => real('http://127.0.0.1:${pushPort}' + new URL(url).pathname, { ...init, headers: { ...init.headers, 'x-sent-to': new URL(url).host } });
  https.request = ({ hostname, port, path, method, headers, timeout }, done) => http.request({
    hostname: '127.0.0.1', port: ${pushPort}, path, method, timeout: timeout === 10000 ? 300 : timeout,
    headers: { ...headers, 'x-sent-to': hostname + (port ? ':' + port : '') }
  }, done);`);

const listening = async server => { await once(server.listen(0, '127.0.0.1'), 'listening'); return server.address().port; };
export const until = async (check, what) => {
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise(r => setTimeout(r, 25))) if (await check()) return;
  assert.fail(`timed out waiting for ${what}`);
};

export const subscription = endpoint => {
  const ecdh = crypto.createECDH('prime256v1');
  return { endpoint, keys: { p256dh: ecdh.generateKeys('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
};
/** What db.json holds for a member with notifications on. */
export const subscribed = ({ id }, endpoint = `https://fcm.googleapis.com/${id}`) => ({ userId: id, ...subscription(endpoint) });

/** Starts the server. `pushed` lists the paths of the pushes it sent, `sentTo` their hosts. */
export async function boot(t, subs, { status = 201, headers, answer = res => res.writeHead(status, headers).end(), env } = {}) {
  const dir = tempCoachingData();
  const server = { dir, pushed: [], sentTo: [], openPushes: 0, errors: '', log: '', stopped: false };
  const pushService = http.createServer((req, res) => {
    server.pushed.push(req.url.slice(1)); server.sentTo.push(req.headers['x-sent-to']);
    server.openPushes++; res.on('close', () => { server.openPushes--; });
    req.resume(); answer(res, req);
  });
  const pushPort = await listening(pushService);
  const file = path.join(dir, 'db.json');
  server.db = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...server.db(), subs }));

  const probe = http.createServer();
  const port = await listening(probe);
  await new Promise(r => probe.close(r));
  const child = spawn(process.execPath, ['--import', preload(pushPort), 'server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DATA_DIR: dir, ...env }
  });
  child.stderr.setEncoding('utf8').on('data', text => { server.errors += text; });
  child.stdout.setEncoding('utf8').on('data', text => { server.log += text; });
  const closed = once(child, 'close').then(() => { server.stopped = true; });
  t.after(async () => { child.kill(); await closed; pushService.closeAllConnections(); pushService.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  server.address = `http://127.0.0.1:${port}`;
  server.request = async (route, user, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(5000),
      headers: user ? { cookie: signedSession(user, { expiresAt: Date.now() + 60_000 }) } : {}
    });
    return { status: res.status, body: await res.json() };
  };
  server.call = async (...args) => (await server.request(...args)).status;
  server.healthy = async () => {
    assert.equal(server.stopped, false, `the server stopped: ${server.errors}`);
    assert.equal(await server.call('/api/health'), 200);
  };
  await until(() => server.call('/api/health').catch(() => server.stopped), 'the server to start');
  return server;
}
