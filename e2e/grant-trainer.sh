#!/usr/bin/env bash
# Give an account the trainer role through the admin API, the same call the admin page makes.
# Needs ADMIN_USERNAME and ADMIN_PASSWORD in .env. Pass an account name or uid.
#
#   ./e2e/grant-trainer.sh "My Name"
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 1 ] || { echo "usage: $0 <account-name-or-uid>"; exit 1; }

node --input-type=module - "$1" <<'JS'
import fs from 'node:fs'
const wanted = process.argv[2]
const base = process.env.E2E_BASE || 'http://localhost:8080'
const env = fs.readFileSync('.env', 'utf8')
const setting = key => env.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1] || ''
const call = async (path, { cookie, body } = {}) => {
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) } })
  const data = await res.json()
  if (!res.ok) { console.error(`${path}: ${data.error}`); process.exit(1) }
  return { data, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
const { cookie } = await call('/api/admin/login', { body: { username: setting('ADMIN_USERNAME'), password: setting('ADMIN_PASSWORD') } })
const { users } = (await call('/api/admin/users', { cookie })).data
const user = users.find(u => u.id === wanted) || users.find(u => u.name === wanted) || users.find(u => u.name.toLowerCase().includes(wanted.toLowerCase()))
if (!user) { console.error('no account matching: ' + wanted); process.exit(1) }
await call('/api/admin/user/trainer', { cookie, body: { id: user.id, trainer: true } })
console.log(`granted trainer to ${user.name} (${user.id}); they reload the app to see it.`)
JS
