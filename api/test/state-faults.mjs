/* Loaded before the server in tests (node --import). Keeps it on this machine only, and stops or
   fails it at one point of writing a state file. The point and what happens there are read from
   FAULT_FILE each time: "rename:kill", "flush:ENOSPC". The server itself knows nothing of this. */
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (port, ...rest) {
  this.once('listening', () => real.write(process.env.PORT_FILE, String(this.address().port)));
  return listen.call(this, port, '127.0.0.1', ...rest);
};

const real = { open: fs.openSync, write: fs.writeFileSync, sync: fs.fsyncSync, rename: fs.renameSync, close: fs.closeSync };
const files = new Map();
const isTemp = file => /state-[\w-]+\.json\.tmp$/.test(String(file));

function at(point) {
  let fault = '';
  try { fault = fs.readFileSync(process.env.FAULT_FILE, 'utf8').trim(); } catch { return; }
  const [name, action] = fault.split(':');
  if (name !== point) return;
  if (action === 'kill') process.kill(process.pid, 'SIGKILL');
  throw Object.assign(new Error(`${action}: test`), { code: action });
}
fs.openSync = (file, ...rest) => {
  if (isTemp(file)) at('open');
  const fd = real.open(file, ...rest);
  if (isTemp(file)) files.set(fd, 'temp');
  else if (path.resolve(String(file)) === path.resolve(process.env.DATA_DIR)) files.set(fd, 'folder');
  return fd;
};
fs.writeFileSync = (file, data, ...rest) => {
  if (files.get(file) !== 'temp') return real.write(file, data, ...rest);
  real.write(file, String(data).slice(0, String(data).length / 2));
  at('half');
  real.write(file, String(data).slice(String(data).length / 2));
};
fs.fsyncSync = fd => {
  const kind = files.get(fd);
  if (kind === 'temp') at('flush');
  if (kind === 'folder') at('folder');
  real.sync(fd);
  if (kind === 'folder') at('flushed');
};
fs.closeSync = fd => { files.delete(fd); real.close(fd); };
fs.renameSync = (from, to) => {
  if (isTemp(from)) at('rename');
  real.rename(from, to);
  if (isTemp(from)) at('renamed');
};
const writeHead = http.ServerResponse.prototype.writeHead;
http.ServerResponse.prototype.writeHead = function (...args) {
  if (this.req.method === 'PUT') at('answer');
  return writeHead.apply(this, args);
};
