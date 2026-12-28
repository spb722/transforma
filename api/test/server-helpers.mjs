/* The real server process, and phones with real passkeys, for tests from the outside. */
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempCoachingData } from './coaching-helpers.mjs';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ORIGIN = 'http://localhost:8080';

export const freePort = () => new Promise(resolve => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

// server.js listens on every network the computer is on. Loaded first, this keeps the test servers
// on this computer only.
const LOCAL_ONLY = `data:text/javascript,${encodeURIComponent(`
  import net from 'node:net';
  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function (port, ...rest) { return listen.call(this, port, '127.0.0.1', ...rest); };
`)}`;

export function launch(port, env) {
  const dir = env.DATA_DIR || tempCoachingData();
  const child = spawn(process.execPath, ['--import', LOCAL_ONLY, 'server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DATA_DIR: dir, ORIGIN, ...env }
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const exited = new Promise(resolve => child.once('close', code => resolve({ code, output })));
  return { child, exited };
}

export async function boot(t, env = {}) {
  const port = await freePort();
  const { child, exited } = launch(port, env);
  t.after(async () => { child.kill(); await exited; });
  const call = async (route, { cookie, body, method = body ? 'POST' : 'GET', origin = ORIGIN, text = false } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method, body: body && JSON.stringify(body), redirect: 'manual',
      headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) }
    });
    return { status: res.status, type: res.headers.get('content-type'), setCookie: res.headers.get('set-cookie') || '', data: await (text ? res.text() : res.json()) };
  };
  call.port = port;
  for (let i = 0; ; i++) {
    try { await call('/api/health'); return call; }
    catch (error) { if (i > 100) throw error; await new Promise(r => setTimeout(r, 50)); }
  }
}

/* A phone's passkey, made with a real key, so the real verification code runs. */
export function phone(rpId = 'localhost') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const credentialId = crypto.randomBytes(16);
  const id = credentialId.toString('base64url');
  const sha256 = value => crypto.createHash('sha256').update(value).digest();
  const authData = (flags, count, extra = Buffer.alloc(0)) => {
    const counter = Buffer.alloc(4); counter.writeUInt32BE(count);
    return Buffer.concat([sha256(rpId), Buffer.from([flags]), counter, extra]);
  };
  const clientData = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin }));
  const cborText = text => Buffer.concat([Buffer.from([0x60 + text.length]), Buffer.from(text)]);
  return {
    create(challenge, origin) {
      const coseKey = Buffer.concat([
        Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), Buffer.from(jwk.x, 'base64url'),
        Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y, 'base64url')
      ]);
      const data = authData(0x45, 0, Buffer.concat([Buffer.alloc(16), Buffer.from([0, credentialId.length]), credentialId, coseKey]));
      const attestation = Buffer.concat([
        Buffer.from([0xa3]), cborText('fmt'), cborText('none'), cborText('attStmt'), Buffer.from([0xa0]),
        cborText('authData'), Buffer.from([0x58, data.length]), data
      ]);
      return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: {
        clientDataJSON: clientData('webauthn.create', challenge, origin).toString('base64url'),
        attestationObject: attestation.toString('base64url'), transports: ['internal']
      } };
    },
    get(challenge, origin) {
      const data = authData(0x05, 1);
      const client = clientData('webauthn.get', challenge, origin);
      return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: {
        clientDataJSON: client.toString('base64url'), authenticatorData: data.toString('base64url'),
        signature: crypto.sign('sha256', Buffer.concat([data, sha256(client)]), privateKey).toString('base64url')
      } };
    }
  };
}

export async function register(call, device, origin = ORIGIN, more = {}) {
  const { data } = await call('/api/register/options', { body: { name: 'Phone User', ...more } });
  return call('/api/register/verify', { body: { cid: data.cid, credential: device.create(data.options.challenge, origin) } });
}
export async function login(call, device, origin = ORIGIN) {
  const { data } = await call('/api/login/options', { body: {} });
  return call('/api/login/verify', { body: { cid: data.cid, credential: device.get(data.options.challenge, origin) } });
}
