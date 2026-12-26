import { parseSheetsCsv } from './parseSheet'
import { mockTeams } from '../mockData'

// Preferred: a Google Apps Script Web App bound to the sheet (read + write).
// See apps-script/Code.gs and README.md for how to deploy one.
const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL

// Fallback: plain CSV export of the two tabs (read-only, no write-back).
const SHEET_ID = '15zq7c-YylUIGYswybAEOQMeVkYIRaz7ff8NxWPzoQ5Q'
const csvUrlFor = (sheetName) =>
  `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`
const GRUPURI_CSV_URL = import.meta.env.VITE_GRUPURI_CSV_URL || csvUrlFor('Grupuri')
const CATEI_CSV_URL = import.meta.env.VITE_CATEI_CSV_URL || csvUrlFor('Catei')

export const canWrite = Boolean(APPS_SCRIPT_URL)

export async function fetchTeams() {
  if (APPS_SCRIPT_URL) {
    try {
      const res = await fetch(APPS_SCRIPT_URL)
      if (!res.ok) throw new Error(`Apps Script fetch failed: ${res.status}`)
      const { teams } = await res.json()
      if (!teams || teams.length === 0) throw new Error('Apps Script returned no teams')
      return { teams, isFallback: false }
    } catch (e) {
      console.warn('Apps Script read failed, trying CSV fallback:', e.message)
    }
  }

  try {
    const [grupuriRes, dogsRes] = await Promise.all([fetch(GRUPURI_CSV_URL), fetch(CATEI_CSV_URL)])
    if (!grupuriRes.ok || !dogsRes.ok) throw new Error('Sheet fetch failed')
    const [grupuriText, dogsText] = await Promise.all([grupuriRes.text(), dogsRes.text()])
    const teams = parseSheetsCsv(grupuriText, dogsText)
    if (teams.length === 0) throw new Error('Sheet returned no teams')
    return { teams, isFallback: false }
  } catch (e) {
    console.warn('Falling back to demo data:', e.message)
    return { teams: mockTeams, isFallback: true }
  }
}

export async function setWalked(id, walked) {
  if (!APPS_SCRIPT_URL) return false
  try {
    const res = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      body: new URLSearchParams({ id, walked: String(walked) }),
    })
    if (!res.ok) throw new Error(`Apps Script write failed: ${res.status}`)
    const data = await res.json()
    return Boolean(data.success)
  } catch (e) {
    console.warn('Apps Script write failed:', e.message)
    return false
  }
}

export async function resetAllWalked() {
  if (!APPS_SCRIPT_URL) return false
  try {
    const res = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      body: new URLSearchParams({ action: 'resetAll' }),
    })
    if (!res.ok) throw new Error(`Apps Script write failed: ${res.status}`)
    const data = await res.json()
    return Boolean(data.success)
  } catch (e) {
    console.warn('Apps Script reset failed:', e.message)
    return false
  }
}

// Returns the updated notes array on success, or null on failure/unsupported.
export async function addComment(id, text) {
  if (!APPS_SCRIPT_URL) return null
  try {
    const res = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      body: new URLSearchParams({ id, comment: text }),
    })
    if (!res.ok) throw new Error(`Apps Script write failed: ${res.status}`)
    const data = await res.json()
    return data.success ? data.notes : null
  } catch (e) {
    console.warn('Apps Script comment write failed:', e.message)
    return null
  }
}

// --- Editor (/editeaza) ----------------------------------------------------
// All return the fresh raw sheet data ({ success, groups, dogs, error? }) so
// the editor never needs a separate re-fetch after a write. A stale
// "expected" value comes back as { success: false, error: 'conflict', ...raw }.

async function editorRequest(init, query = '') {
  if (!APPS_SCRIPT_URL) return { success: false, error: 'read-only' }
  try {
    const res = await fetch(APPS_SCRIPT_URL + query, init)
    if (!res.ok) throw new Error(`Apps Script request failed: ${res.status}`)
    return await res.json()
  } catch (e) {
    console.warn('Apps Script editor request failed:', e.message)
    return { success: false, error: 'network' }
  }
}

export function fetchRaw() {
  return editorRequest(undefined, '?action=raw')
}

// writes: [{ sheet: 'Grupuri'|'Catei', row, col, expected, value }]
export function editCells(writes) {
  return editorRequest({
    method: 'POST',
    body: new URLSearchParams({ action: 'edit', writes: JSON.stringify(writes) }),
  })
}

// Resolves with { ..., rowNum } of the newly written row on success.
export function appendRow(sheet, values) {
  return editorRequest({
    method: 'POST',
    body: new URLSearchParams({ action: 'append', sheet, values: JSON.stringify(values) }),
  })
}
