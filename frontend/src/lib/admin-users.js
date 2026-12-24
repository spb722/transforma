// Admin member search: part of a name or an account ID, ignoring case. role: all | trainers | members
export function filterUsers(users, query = '', role = 'all') {
  const q = query.trim().toLowerCase()
  return (users || []).filter(u =>
    (role === 'all' || !!u.trainer === (role === 'trainers')) &&
    (!q || (u.name || '').toLowerCase().includes(q) || u.id.toLowerCase().includes(q)))
}
