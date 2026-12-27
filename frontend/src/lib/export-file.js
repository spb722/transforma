import { todayISO } from './format.js'
import { MOBILE, shareExport } from './mobile.js'

// Hands the person a file. Says whether they have got it.
export async function exportFile(data, kind = 'backup') {
  const json = JSON.stringify(data, null, 2), name = `transforma-${kind}-${todayISO()}.json`
  // WKWebView can't download blob URLs — the native build hands the file to the share sheet.
  if (MOBILE) return shareExport(json, name).then(() => true, () => false)      // dismissed
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; a.click(); URL.revokeObjectURL(a.href)
  return true
}
