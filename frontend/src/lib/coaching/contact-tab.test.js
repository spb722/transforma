import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openWhatsApp } from './contact.js'

const answer = vi.hoisted(() => ({ contact: null }))
vi.mock('./api.js', () => ({ coachingApi: async () => answer.contact }))
let tab
beforeEach(() => { tab = { opener: 'page', location: { href: '' }, close: vi.fn() }; vi.stubGlobal('window', { open: () => tab }); answer.contact = { enabled: true, whatsAppNumber: '+91 98765 43210' } })
afterEach(() => vi.unstubAllGlobals())

describe('a WhatsApp draft', () => {
  it('opens with the number that is shared now and the text', async () => {
    expect(await openWhatsApp('r1', 'Hi Asha & co')).toBe(true)
    expect(tab).toMatchObject({ opener: null, location: { href: 'https://wa.me/919876543210?text=Hi%20Asha%20%26%20co' } })
  })
  it('closes the tab when the number is not shared any more', async () => {
    answer.contact = { enabled: false, whatsAppNumber: null }
    await expect(openWhatsApp('r1', 'Hi')).rejects.toThrow('has not shared a WhatsApp contact number'); expect(tab.close).toHaveBeenCalled(); expect(tab.location.href).toBe('')
  })
  it('goes nowhere when the page has changed meanwhile', async () => {
    const seen = []
    expect(await openWhatsApp('r1', 'Hi', contact => { seen.push(contact); return false })).toBe(false)
    expect(seen).toEqual([answer.contact]); expect(tab.close).toHaveBeenCalled(); expect(tab.location.href).toBe('')
  })
  it('says so when the browser does not open one', async () => { tab = null; await expect(openWhatsApp('r1', 'Hi')).rejects.toThrow('Allow a new tab') })
})
