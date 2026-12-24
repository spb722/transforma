import { describe, it, expect } from 'vitest'
import { filterUsers } from './admin-users.js'

const users = [
  { id: 'k3TzAb', name: 'Rahul', trainer: false },
  { id: '9fQaXy', name: 'Rahul P', trainer: true },
  { id: 'Zz11rah', name: 'Asha', trainer: false }
]
const names = (query, role) => filterUsers(users, query, role).map(u => u.name)

describe('filterUsers', () => {
  it('shows everyone when the search is empty or only spaces', () => {
    expect(names('')).toEqual(['Rahul', 'Rahul P', 'Asha'])
    expect(names('   ')).toEqual(['Rahul', 'Rahul P', 'Asha'])
  })
  it('matches part of a name or an ID, ignoring case and outer spaces', () => {
    expect(names(' RAHUL ')).toEqual(['Rahul', 'Rahul P'])
    expect(names('9fqa')).toEqual(['Rahul P'])
    expect(names('rah')).toEqual(['Rahul', 'Rahul P', 'Asha'])
    expect(names('nobody')).toEqual([])
  })
  it('combines the search with the role filter', () => {
    expect(names('rahul', 'trainers')).toEqual(['Rahul P'])
    expect(names('rahul', 'members')).toEqual(['Rahul'])
  })
  it('treats special characters as plain text and survives missing data', () => {
    expect(names('.*')).toEqual([])
    expect(filterUsers(null, 'a')).toEqual([])
    expect(filterUsers([{ id: 'x1' }], 'x1')).toHaveLength(1)
  })
})
