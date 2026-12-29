import { coachingApi } from './api.js'

// Opens a draft in WhatsApp. The tab is reserved during the click; that the client shares their number is checked again before it goes anywhere.
// `still(contact)`: is the page still the one that asked? True when the draft is open.
export async function openWhatsApp(relationshipId, text, still = () => true) {
  const tab = window.open('about:blank', '_blank')
  if (tab) tab.opener = null
  try {
    const contact = await coachingApi(`/contact?relationshipId=${encodeURIComponent(relationshipId)}`)
    if (!still(contact)) { tab?.close(); return false }
    if (!contact.enabled) throw new Error('The client has not shared a WhatsApp contact number.')
    if (!tab) throw new Error('Allow a new tab in your browser, then try again.')
    tab.location.href = `https://wa.me/${contact.whatsAppNumber.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
    return true
  } catch (error) { tab?.close(); throw error }
}
