import { useCallback, useEffect, useRef, useState } from 'react'
import { appendRow, editCells, fetchRaw } from '../api/sheets'
import { buildModel, invert } from './model'

const UNDO_MS = 5000

function errorText(error) {
  if (error === 'conflict') return 'Altcineva a modificat între timp. Am reîncărcat datele — încearcă din nou.'
  if (error === 'network') return 'Eroare de conexiune. Nu s-a salvat nimic.'
  return `Nu s-a putut salva (${error || 'eroare necunoscută'}).`
}

// Every change is written straight to the sheet; a toast then offers to
// undo it for a few seconds. `onChanged` lets the main pages re-fetch.
export function useEditor(onChanged) {
  const [model, setModel] = useState(null)
  const [loadError, setLoadError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null) // { message, undo?, error? }
  const timer = useRef(null)

  const showToast = useCallback((t) => {
    clearTimeout(timer.current)
    setToast(t)
    timer.current = setTimeout(() => setToast(null), UNDO_MS)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  const absorb = (res) => {
    if (res.groups && res.dogs) setModel(buildModel(res))
  }

  const load = useCallback(async () => {
    const res = await fetchRaw()
    setLoadError(!res.success)
    if (res.success) absorb(res)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Returns true when the writes landed.
  const commit = useCallback(async (label, writes, extraUndo = []) => {
    if (!writes.length) return true
    setBusy(true)
    const res = await editCells(writes)
    setBusy(false)
    absorb(res)
    if (!res.success) {
      showToast({ message: errorText(res.error), error: true })
      return false
    }
    onChanged?.()
    showToast({ message: label, undo: [...invert(writes), ...extraUndo] })
    return true
  }, [onChanged, showToast])

  // Returns the new row number, or null on failure.
  const append = useCallback(async (sheet, values) => {
    setBusy(true)
    const res = await appendRow(sheet, values)
    setBusy(false)
    absorb(res)
    if (!res.success) {
      showToast({ message: errorText(res.error), error: true })
      return null
    }
    onChanged?.()
    return res.rowNum
  }, [onChanged, showToast])

  const undo = useCallback(async () => {
    if (!toast?.undo) return
    const writes = toast.undo
    setToast(null)
    setBusy(true)
    const res = await editCells(writes)
    setBusy(false)
    absorb(res)
    if (res.success) {
      onChanged?.()
      showToast({ message: 'Modificare anulată.' })
    } else {
      showToast({ message: errorText(res.error), error: true })
    }
  }, [toast, onChanged, showToast])

  return { model, loadError, busy, toast, load, commit, append, undo, showToast, dismissToast: () => setToast(null) }
}
