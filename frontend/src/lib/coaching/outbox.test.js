import { describe,it,expect } from 'vitest'; import { createOutbox, willSend } from './outbox.js';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
describe('assigned result outbox',()=>{it('keeps operations scoped to their owner and removes only acknowledged ids',async()=>{const box=createOutbox(storage()); box.enqueue('a',{sessionId:'one'}); box.enqueue('b',{sessionId:'two'}); expect(box.pending('a').map(x=>x.sessionId)).toEqual(['one']); await box.flush('a',async()=>({sessionId:'one'})); expect(box.pending('a')).toEqual([]); expect(box.pending('b')).toHaveLength(1)});it('takes an empty answer for no receipt',async()=>{const box=createOutbox(storage());box.enqueue('a',{sessionId:'one'});await expect(box.flush('a',async()=>undefined)).rejects.toThrow();expect(box.pending('a')).toHaveLength(1)});it('starts with nothing when what is stored has another shape',()=>{const s=storage();s.setItem('transforma_coaching_outbox_v1_a','{"x":1}');expect(createOutbox(s).pending('a')).toEqual([])})});

describe('a result that the server refuses', () => {
  const refusal = (status, code = 'NO') => Object.assign(new Error('the reason'), { status, code })
  const one = { sessionId: 'one', clientFinishedAt: '2026-12-28T10:00:00Z' }, two = { sessionId: 'two' }
  const both = () => { const disk = storage(), box = createOutbox(disk); box.enqueue('a', one); box.enqueue('a', two); return { disk, box } }
  const ids = box => box.pending('a').map(item => item.sessionId)
  // The server of a test: refuses the first with `error`, takes everything else, and notes what it is asked.
  const server = error => { const asked = [], send = async body => { asked.push(body); if (body.sessionId === 'one' && send.error) throw send.error; return {} }; return Object.assign(send, { asked, error }) }

  it.each([[400, true], [409, true], [413, true], [422, true], [404, false], [403, false]])('%i: stays with the reason, and the next one goes; the same again after a reload', async (status, final) => {
    const { disk, box } = both(), send = server(refusal(status))
    expect(await box.flush('a', send)).toEqual(['two'])
    expect(box.pending('a')).toEqual([{ ...one, queuedAt: expect.any(String), attention: { status, code: 'NO', message: 'the reason' } }])
    const later = createOutbox(disk); later.enqueue('a', { sessionId: 'three' }); send.asked.length = 0
    expect(willSend(later.pending('a')[0])).toBe(!final)
    expect(await later.flush('a', send)).toEqual(['three'])
    expect(send.asked).toEqual([...(final ? [] : [one]), { sessionId: 'three' }])                  // as it was, without the mark
    send.error = null
    expect(await later.flush('a', send)).toEqual(final ? [] : ['one'])                             // arrives later after all
    expect(ids(later)).toEqual(final ? ['one'] : [])
  })
  it.each([[undefined], [401], [408], [426], [429], [409, 'OTHER_ACCOUNT']])('%s %s is no refusal: nothing is marked, and all wait', async (status, code) => {
    const { box } = both(), send = server(refusal(status, code))
    await expect(box.flush('a', send)).rejects.toMatchObject({ message: 'the reason', sent: [] })
    expect(send.asked).toHaveLength(1); expect(ids(box)).toEqual(['one', 'two']); expect(box.pending('a').some(item => item.attention)).toBe(false)
  })
  it.each([500, 503])('%i is no refusal either, but the next one is tried', async status => {
    const { box } = both()
    await expect(box.flush('a', server(refusal(status)))).rejects.toMatchObject({ status, sent: ['two'] })
    expect(box.pending('a')).toEqual([{ ...one, queuedAt: expect.any(String) }])
  })
  it('without room for the reason the next one still goes', async () => {
    const { disk, box } = both(), { setItem } = disk
    disk.setItem = (key, value) => { if (value.includes('attention')) throw new Error('full'); setItem(key, value) }
    expect(await box.flush('a', server(refusal(422)))).toEqual(['two']); expect(ids(box)).toEqual(['one'])
  })
  it('one that is finished meanwhile stays, and goes too', async () => {
    const { box } = both(), send = server(refusal(422)), sending = box.flush('a', send)
    box.enqueue('a', { sessionId: 'three' })
    expect(await sending).toEqual(['two', 'three']); expect(ids(box)).toEqual(['one'])
  })
})
