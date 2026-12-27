/* A request whose address is not a valid URL gets an answer and leaves the server running. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempCoachingData } from './coaching-helpers.mjs';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// server.js listens on every interface; loaded first, this keeps the test server on loopback.
const LOOPBACK = 'data:text/javascript,' + encodeURIComponent(`import net from 'node:net';
  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function (port, ready) { return listen.call(this, port, '127.0.0.1', ready); };`);

const freePort = () => new Promise(resolve => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

// fetch and http.request tidy up the address, so it is written to the socket as is.
const send = (port, address, method = 'GET') => new Promise((resolve, reject) => {
  let text = '';
  const socket = net.connect(port, '127.0.0.1', () => socket.write(`${method} ${address} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
  socket.setEncoding('utf8').on('data', chunk => { text += chunk; }).on('error', reject).on('close', () => {
    const [head, body] = text.split('\r\n\r\n');
    resolve({ status: Number(head.split(' ')[1]), json: /^content-type: application\/json\r?$/im.test(head), body: body?.match(/{.*}/)?.[0] });   // without the chunk sizes
  });
});

async function boot(t) {
  const dir = tempCoachingData();
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', LOOPBACK, 'server.js'], {
    cwd: API, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DATA_DIR: dir }
  });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => { child.kill(); await exited; fs.rmSync(dir, { recursive: true, force: true }); });
  for (let i = 0; ; i++) {
    try { await send(port, '/api/health'); return port; }
    catch (error) { if (i > 100) throw error; await new Promise(r => setTimeout(r, 50)); }
  }
}

for (const [method, address] of [
  ['GET', '//'], ['POST', '//'], ['GET', '///'], ['GET', '//?a=1'], ['GET', '/\\\\'], ['GET', '//['], ['GET', '//localhost:99999/'],
  ['GET', '//%00/api/health'], ['GET', 'http://'], ['GET', 'http://[::1/api/health'], ['GET', 'http://localhost:port/']
]) {
  test(`${method} ${address} is answered with 400 and the server stays up`, async t => {
    const port = await boot(t);
    const answer = await send(port, address, method).catch(error => ({ error: error.code }));
    const health = await send(port, '/api/health').catch(error => ({ error: error.code }));
    assert.equal(health.status, 200, `the server stopped (${health.error})`);
    assert.deepEqual(answer, { status: 400, json: true, body: '{"error":"bad request"}' });
  });
}

test('unusual but valid addresses are answered as before', async t => {
  const port = await boot(t);
  for (const [address, status] of [
    ['/api/health', 200], ['/api/health?x=%zz', 200], ['http://localhost/api/health', 200], ['//localhost/api/health', 200],
    ['/', 404], ['/%', 404], ['/api//health', 404]
  ]) assert.equal((await send(port, address)).status, status, address);
});
