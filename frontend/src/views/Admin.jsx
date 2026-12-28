import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { api } from '../lib/api.js'
import { fmtDate, fmtNum, fmtVol, fmtDur } from '../lib/format.js'
import { workoutVolume, setsDone } from '../lib/history.js'
import { confirmSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, SearchField, Segmented, Switch, TextField } from '../components/ui.jsx'
import { filterUsers } from '../lib/admin-users.js'
import AdminCoach from './AdminCoach.jsx'

// Admin-only operator dashboard: opened with the server's admin username and password, or by a
// passkey account flagged as admin. Every request is guarded again server-side.
// Deliberately English-only — it isn't part of the translated end-user surface, so it stays
// out of the per-language string packs.

const rel = ts => {
  if (!ts) return 'never'
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + 'm ago'
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'
  return Math.floor(s / 86400) + 'd ago'
}
const dur = ms => { const m = Math.max(0, Math.floor(ms / 60000)); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60) + 'm' }

const clientCount = n => n + (n === 1 ? ' client' : ' clients')

// One path for both the list switch and the member sheet. Removing asks first: it cuts off access.
function changeTrainer(u, trainer, done) {
  const toast = useUI.getState().toast
  const save = () => api('/api/admin/user/trainer', { method: 'POST', body: JSON.stringify({ id: u.id, trainer }) })
    .then(() => { toast(trainer ? u.name + ' is now a trainer' : u.name + ' is now a normal user'); done() })
    .catch(e => toast(e.message))
  if (trainer) return save()
  confirmSheet({
    title: 'Remove ' + u.name + ' as a trainer?',
    message: (u.clients ? 'They have ' + clientCount(u.clients) + '. ' : '') + 'They lose Trainer Studio and all client data right away. Clients keep their plans, and you can switch the trainer back on later.',
    confirmText: 'Remove trainer', danger: true, onConfirm: save
  })
}

// For somebody who lost their passkey and asks for it. Members with one do this themselves in Settings.
function DeleteUser({ u, done, close }) {
  const [name, setName] = useState(''), [busy, setBusy] = useState(false)
  const toast = useUI(s => s.toast)
  const go = event => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    api('/api/admin/user/delete', { method: 'POST', body: JSON.stringify({ id: u.id, name }) })
      .then(() => { toast('Account deleted'); close(); done() }).catch(e => { toast(e.message); setBusy(false) })
  }
  return <form onSubmit={go}>
    <h3>Delete this account?</h3>
    <div className="muted small" style={{ marginBottom: 14, lineHeight: 1.5 }}>All data of <b>{u.name}</b> is deleted right away{u.trainer ? `, and coaching ends for ${clientCount(u.clients)}` : ''}. It cannot be undone. Check first that the request really comes from them.</div>
    <TextField aria-label="Type the name to confirm" placeholder="Type the name to confirm" value={name} onChange={e => setName(e.target.value)} autoComplete="off" />
    <div style={{ height: 12 }} />
    <Button type="submit" variant="danger" disabled={busy || name !== u.name}>Delete account</Button>
    <Button type="button" variant="ghost" className="dim" onClick={close}>Cancel</Button>
  </form>
}
const deleteSheet = (u, done) => useUI.getState().openSheet(close => <DeleteUser u={u} done={done} close={close} />)

function UserDetail({ id, onChanged, close }) {
  const [d, setD] = useState(null)
  const toast = useUI(s => s.toast)
  useEffect(() => { api('/api/admin/user?id=' + encodeURIComponent(id)).then(setD).catch(e => toast(e.message)) }, [id])
  if (!d) return <div className="muted small">Loading…</div>
  const u = d.user
  const setDisabled = disabled => {
    api('/api/admin/user/disable', { method: 'POST', body: JSON.stringify({ id: u.id, disabled }) })
      .then(() => { toast(disabled ? 'User disabled' : 'User enabled'); onChanged(); close() })
      .catch(e => toast(e.message))
  }
  return <>
    <h3 className="capitalize">{u.name}</h3>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '8px 0 12px' }}>
      {u.admin && <span className="tag acc">admin</span>}
      {u.trainer && <span className="tag acc">trainer · {clientCount(u.clients)}</span>}
      {u.disabled && <span className="tag" style={{ color: 'var(--red-text)' }}>disabled</span>}
      {u.invitedBy && <span className="tag">invite {u.invitedBy}</span>}
      <span className="tag">joined {u.created ? fmtDate(u.created.slice(0, 10)) : '—'}</span>
    </div>
    <div className="dim small nocap" style={{ margin: '0 0 12px', overflowWrap: 'anywhere' }}>ID: {u.id}</div>
    <div className="tiles" style={{ textAlign: 'left' }}>
      <div className="tile"><div className="l">Workouts</div><div className="v" style={{ fontSize: '1.1rem' }}>{d.workouts.length}</div></div>
      <div className="tile"><div className="l">Weigh-ins</div><div className="v" style={{ fontSize: '1.1rem' }}>{d.bodyweight.length}</div></div>
      <div className="tile"><div className="l">Routines</div><div className="v" style={{ fontSize: '1.1rem' }}>{d.routines.length}</div></div>
      <div className="tile"><div className="l">Last sync</div><div className="v" style={{ fontSize: '.95rem' }}>{rel(d.lastSync)}</div></div>
    </div>
    <button className={'btn ' + (u.trainer ? 'danger' : 'primary')} style={{ margin: '12px 0 0' }}
      onClick={() => changeTrainer(u, !u.trainer, () => { onChanged(); close() })}>
      {u.trainer ? 'Remove trainer' : 'Make trainer'}</button>
    {!u.admin && <button className={'btn ' + (u.disabled ? 'primary' : 'danger')} style={{ margin: '12px 0 4px' }}
      onClick={() => u.disabled ? setDisabled(false)
        : confirmSheet({ title: 'Disable ' + u.name + '?', message: 'They are signed out everywhere and can no longer sync or log in until re-enabled.', confirmText: 'Disable', danger: true, onConfirm: () => setDisabled(true) })}>
      {u.disabled ? 'Enable account' : 'Disable account'}</button>}
    {!u.admin && <button className="btn ghost dim" onClick={() => deleteSheet(u, () => { onChanged(); close() })}>Delete account…</button>}
    <h4 className="sec">Workout history</h4>
    {d.workouts.length ? <div className="list" style={{ gap: 0 }}>
      {d.workouts.slice(0, 60).map(w => <div key={w.id} className="row between" style={{ padding: '9px 2px', borderBottom: '1px solid var(--sep)' }}>
        <div><div className="small" style={{ fontWeight: 600 }}>{w.name}</div>
          <div className="dim" style={{ fontSize: '.72rem' }}>{fmtDate(w.d, true)} · {fmtDur((w.end || w.start) - w.start)} · {setsDone(w)} sets{w.prs?.length ? ' · ' + w.prs.length + ' PR' : ''}</div></div>
        <span className="small muted">{fmtVol(w.vol ?? workoutVolume(w), d.unit)}</span>
      </div>)}
    </div> : <div className="empty small">No workouts logged.</div>}
  </>
}

function InvitesCard({ invites, reload }) {
  const toast = useUI(s => s.toast)
  const gen = () => api('/api/admin/invites/new', { method: 'POST', body: '{}' })
    .then(({ invite }) => { navigator.clipboard?.writeText(invite.code).catch(() => {}); toast('Code ' + invite.code + ' created & copied'); reload() })
    .catch(e => toast(e.message))
  const revoke = code => api('/api/admin/invites/revoke', { method: 'POST', body: JSON.stringify({ code }) })
    .then(() => { toast('Code revoked'); reload() }).catch(e => toast(e.message))
  const open = (invites || []).filter(i => !i.usedBy)
  const used = (invites || []).filter(i => i.usedBy)
  return <div className="card">
    <div className="row between"><h2 style={{ margin: 0 }}>Invite codes</h2>
      <Button variant="primary" size="sm" onClick={gen} icon="plus">Generate</Button></div>
    <div className="small muted" style={{ margin: '6px 0 10px' }}>{open.length} unused · {used.length} redeemed</div>
    {open.map(i => <div key={i.code} className="row between" style={{ padding: '7px 2px', borderBottom: '1px solid var(--sep)' }}>
      <span style={{ fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace', fontWeight: 500, letterSpacing: '.06em' }}
        onClick={() => { navigator.clipboard?.writeText(i.code).catch(() => {}); toast('Copied ' + i.code) }}>{i.code}</span>
      <button className="iconbtn" style={{ width: 32, height: 30, borderRadius: 8, fontSize: 15, color: 'var(--red-text)' }} onClick={() => revoke(i.code)} aria-label="revoke"><Icon name="trash" /></button>
    </div>)}
    {used.map(i => <div key={i.code} className="row between dim" style={{ padding: '7px 2px', fontSize: '.8rem' }}>
      <span style={{ fontFamily: 'monospace' }}>{i.code}</span><span>→ {i.usedByName || 'used'}</span>
    </div>)}
    {!open.length && !used.length && <div className="dim small">No codes yet — generate one to invite someone.</div>}
  </div>
}

function AdminLogin({ passwordLogin, onDone }) {
  const nav = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError('')
    try { await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ username, password }) }); onDone() }
    catch (err) { setError(err.message || 'Sign-in failed'); setBusy(false) }
  }
  return <div className="narrow" style={{ paddingTop: '12vh' }}>
    <h1 style={{ margin: '0 0 6px' }}>Admin</h1>
    {passwordLogin ? <form onSubmit={submit}>
      <div className="muted" style={{ marginBottom: 20 }}>Sign in to manage members and trainers.</div>
      <label className="small muted" htmlFor="admin-username">Username</label>
      <TextField id="admin-username" autoComplete="username" autoCapitalize="none" spellCheck={false} required
        value={username} onChange={e => setUsername(e.target.value)} style={{ margin: '4px 0 12px' }} />
      <label className="small muted" htmlFor="admin-password">Password</label>
      <TextField id="admin-password" type="password" autoComplete="current-password" required
        value={password} onChange={e => setPassword(e.target.value)} style={{ margin: '4px 0 16px' }} />
      {error && <div role="alert" className="small" style={{ color: 'var(--red-text)', marginBottom: 12 }}>{error}</div>}
      <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
    </form> : <div className="muted" style={{ marginBottom: 20 }}>Admin sign-in is not set up. Add ADMIN_USERNAME and ADMIN_PASSWORD to the server's .env file, then restart it.</div>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={() => nav('/home')}>Back to the app</Button>
  </div>
}

export default function Admin() {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const check = () => { setError(''); api('/api/admin/session').then(setSession).catch(e => setError(e.message || 'Failed to load')) }
  useEffect(check, [])
  if (error) return <div className="narrow"><div role="alert" className="muted" style={{ padding: '24px 0' }}>Could not reach the server: {error}</div><Button onClick={check}>Try again</Button></div>
  if (!session) return <div className="narrow muted" role="status" style={{ paddingTop: 24 }}>Loading…</div>
  if (!session.admin) return <AdminLogin passwordLogin={session.passwordLogin} onDone={check} />
  return <Dashboard onSignedOut={check} />
}

function Dashboard({ onSignedOut }) {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const toast = useUI(s => s.toast)
  const openSheet = useUI(s => s.openSheet)
  const [users, setUsers] = useState(null)
  const [invites, setInvites] = useState(null)
  const [inviteOnly, setInviteOnly] = useState(false)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')

  const loadUsers = () => api('/api/admin/users').then(d => { setUsers(d.users); setInviteOnly(d.invite_only) }).catch(e => { if (e.status === 401 || e.status === 403) onSignedOut(); else toast(e.message || 'Failed to load') })
  const signOut = () => api('/api/admin/logout', { method: 'POST', body: '{}' }).then(onSignedOut).catch(e => toast(e.message))
  const loadInvites = () => api('/api/admin/invites').then(d => setInvites(d.invites)).catch(() => {})
  // poll every 15s so the "training now" section stays live without a manual refresh
  useEffect(() => { loadUsers(); loadInvites(); const iv = setInterval(loadUsers, 15000); return () => clearInterval(iv) }, [])

  const openUser = id => openSheet(close => <UserDetail id={id} onChanged={loadUsers} close={close} />)
  const liveUsers = (users || []).filter(u => u.live)
  const shown = filterUsers(users, query, role)
  const trainerCount = (users || []).filter(u => u.trainer).length
  const activeCount = (users || []).filter(u => u.lastSync && Date.now() - u.lastSync < 7 * 86400000).length
  const disabledCount = (users || []).filter(u => u.disabled).length

  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" onClick={() => nav(user ? '/settings' : '/home')} aria-label="Back"><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginLeft: 8 }}><h1 style={{ margin: 0 }}>Admin</h1>
        <div className="sub">{users ? users.length + ' users · ' + activeCount + ' active this week' : 'Loading…'}</div></div>
      <button className="iconbtn" onClick={() => { loadUsers(); loadInvites() }} aria-label="refresh">↻</button>
      {!user?.admin && <Button size="sm" onClick={signOut}>Sign out</Button>}
    </div>

    <div className="tiles" style={{ marginBottom: 12 }}>
      <div className="tile"><div className="l">Users</div><div className="v">{users ? users.length : '—'}</div></div>
      <div className="tile"><div className="l">Training now</div><div className="v" style={{ color: liveUsers.length ? 'var(--acc-text)' : undefined }}>{users ? liveUsers.length : '—'}</div></div>
      <div className="tile"><div className="l">Active 7d</div><div className="v">{users ? activeCount : '—'}</div></div>
      <div className="tile"><div className="l">Disabled</div><div className="v">{users ? disabledCount : '—'}</div></div>
    </div>

    {liveUsers.length > 0 && <div className="card" style={{ borderColor: 'var(--acc)' }}>
      <h2 className="row" style={{ margin: '0 0 8px', gap: 6 }}><Icon name="dot" style={{ fontSize: 10, color: 'var(--green-text)' }} />Training now</h2>
      {liveUsers.map(u => <div key={u.id} className="row between" style={{ padding: '8px 2px', borderBottom: '1px solid var(--sep)' }} onClick={() => openUser(u.id)}>
        <div><div className="small" style={{ fontWeight: 600 }}>{u.name}</div>
          <div className="dim" style={{ fontSize: '.72rem' }}>{u.live.name} · ex {u.live.exIdx}/{u.live.exTotal} · {u.live.setsDone}/{u.live.setsTotal} sets</div></div>
        <span className="tag acc">{dur(Date.now() - u.live.startedAt)}</span>
      </div>)}
    </div>}

    <h4 className="sec">Users</h4>
    <SearchField value={query} onChange={e => setQuery(e.target.value)} onClear={() => setQuery('')}
      placeholder="Search by name or ID" aria-label="Search users by name or ID" autoCapitalize="none" spellCheck={false} />
    <div style={{ margin: '10px 0' }}><Segmented value={role} onChange={setRole} options={[
      { value: 'all', label: 'All ' + (users ? users.length : '') },
      { value: 'trainers', label: 'Trainers ' + (users ? trainerCount : '') },
      { value: 'members', label: 'Members ' + (users ? users.length - trainerCount : '') }]} /></div>
    <div className="list" style={{ marginBottom: 16 }}>
      {shown.map(u => <div key={u.id} className="item" onClick={() => openUser(u.id)} style={u.disabled ? { opacity: .55 } : null}>
        <div className="grow"><div className="tt">{u.live && <Icon name="dot" style={{ fontSize: 9, color: 'var(--green-text)', display: 'inline-block', marginRight: 5 }} />}{u.name} {u.admin && <span className="tag acc" style={{ marginLeft: 4 }}>admin</span>}{u.disabled && <span className="tag" style={{ marginLeft: 4, color: 'var(--red-text)' }}>off</span>}</div>
          <div className="ss">{u.live ? 'training now · ' + u.live.name : u.workouts + ' workouts' + (u.lastWorkout ? ' · last ' + fmtDate(u.lastWorkout) : '') + ' · synced ' + rel(u.lastSync)}</div>
          <div className="ss nocap" style={{ overflowWrap: 'anywhere' }}>{u.created ? 'joined ' + fmtDate(u.created.slice(0, 10), true) + ' · ' : ''}ID: {u.id}</div></div>
        {u.hasPush && <Icon name="bell" title="push enabled" style={{ fontSize: 15, color: 'var(--label-3)' }} />}<div style={{ textAlign: 'center' }} onClick={e => e.stopPropagation()}>
          <Switch checked={u.trainer} label={'Trainer: ' + u.name} onChange={on => changeTrainer(u, on, loadUsers)} />
          <div className="dim" style={{ fontSize: '.72rem' }}>Trainer</div></div>
        <Icon name="chevronRight" className="chev" />
      </div>)}
      {users && !shown.length && <div className="empty">{users.length ? 'No one matches. Try another part of the name, or the ID.' : 'No users yet.'}</div>}
    </div>

    <InvitesCard invites={invites} reload={loadInvites} />

    <AdminCoach />
  </div>
}
