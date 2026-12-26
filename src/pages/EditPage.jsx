import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PenTabs from '../components/PenTabs'
import { useTeamsContext } from '../context/TeamsContext'
import { penMeta } from '../mockData'
import { useEditor } from '../editor/useEditor'
import { DogSheet, GroupSheet, NewDogSheet, NewGroupSheet } from '../editor/EditorSheets'
import './EditPage.css'

function DogChip({ dog, onClick }) {
  return (
    <button className={`dog-chip dog-chip-${dog.kind.toLowerCase()}`} onClick={onClick}>
      {dog.name}
    </button>
  )
}

export default function EditPage() {
  const navigate = useNavigate()
  const { canWrite, refresh } = useTeamsContext()
  const editor = useEditor(refresh)
  const { model, loadError, busy, toast } = editor
  const [activePen, setActivePen] = useState('TARC1')
  const [sheet, setSheet] = useState(null) // { type: 'dog'|'group'|'newDog'|'newGroup', item? }
  const [showInactive, setShowInactive] = useState(false)

  const counts = useMemo(() => {
    const c = {}
    if (!model) return c
    for (const g of model.groups) c[g.pen] = (c[g.pen] || 0) + g.dogs.length
    c.UNASSIGNED = model.unassigned.length
    return c
  }, [model])

  const pen = activePen === 'UNASSIGNED' && !counts.UNASSIGNED ? 'TARC1' : activePen
  const closeSheet = () => setSheet(null)
  const openDog = (dog) => setSheet({ type: 'dog', item: dog })

  const back = <button className="detail-back" onClick={() => navigate('/')}>← Înapoi</button>

  if (!canWrite) {
    return (
      <div className="edit-page">
        {back}
        <p className="edit-empty">Editarea necesită conexiunea Apps Script (VITE_APPS_SCRIPT_URL).</p>
      </div>
    )
  }

  return (
    <div className="edit-page">
      <div className="edit-topbar">
        {back}
        <div className="edit-title">Editare date</div>
      </div>

      <div className="edit-actions">
        <button className="btn btn-primary" disabled={!model || busy} onClick={() => setSheet({ type: 'newDog' })}>+ Câine nou</button>
        <button className="btn btn-secondary" disabled={!model || busy} onClick={() => setSheet({ type: 'newGroup' })}>+ Grup nou</button>
      </div>

      {busy && <div className="edit-busy">Se salvează…</div>}

      {!model ? (
        loadError ? (
          <div className="edit-empty">
            Nu s-au putut încărca datele.
            <button className="btn btn-secondary" onClick={editor.load}>Reîncearcă</button>
          </div>
        ) : <p className="edit-empty">Se încarcă…</p>
      ) : (
        <>
          <PenTabs penMeta={penMeta} counts={counts} active={pen} onChange={setActivePen} />
          <p className="edit-tip">Atinge un câine ca să-l muți sau să-l editezi. Atinge ⋯ pe un grup pentru țarc, padocuri sau unire.</p>

          <main className="edit-list">
            {pen === 'UNASSIGNED' ? (
              <div className="edit-group edit-group-warning">
                <div className="edit-group-head">
                  <div className="edit-group-boxes">Nesortați</div>
                  <div className="edit-group-sub">Nu aparțin niciunui grup — mută-i într-unul.</div>
                </div>
                <div className="chip-list">
                  {model.unassigned.map((d) => <DogChip key={d.rowNum} dog={d} onClick={() => openDog(d)} />)}
                </div>
              </div>
            ) : (
              model.groups.filter((g) => g.pen === pen).map((g) => (
                <div key={g.rowNum} className="edit-group">
                  <div className="edit-group-head">
                    <div>
                      <div className="edit-group-boxes">
                        {g.boxes.length ? `Padoc ${g.boxes.join(' / ')}` : 'Fără padoc'}
                      </div>
                      <div className="edit-group-sub">{g.dogs.length} {g.dogs.length === 1 ? 'câine' : 'câini'}</div>
                    </div>
                    <button className="edit-group-more" aria-label="Opțiuni grup" onClick={() => setSheet({ type: 'group', item: g })}>⋯</button>
                  </div>
                  {g.dogs.length ? (
                    <div className="chip-list">
                      {g.dogs.map((d) => <DogChip key={d.rowNum} dog={d} onClick={() => openDog(d)} />)}
                    </div>
                  ) : <div className="sheet-hint">Tura goala — mută câini aici sau șterge-l.</div>}
                </div>
              ))
            )}

            {model.inactive.length > 0 && (
              <div className="edit-inactive">
                <button className="edit-inactive-toggle" onClick={() => setShowInactive((v) => !v)}>
                  {showInactive ? '▾' : '▸'} Inactivi ({model.inactive.length})
                </button>
                {showInactive && (
                  <div className="chip-list">
                    {model.inactive.map((d) => <DogChip key={d.rowNum} dog={d} onClick={() => openDog(d)} />)}
                  </div>
                )}
              </div>
            )}
          </main>
        </>
      )}

      {sheet?.type === 'dog' && <DogSheet key={sheet.item.rowNum} dog={sheet.item} model={model} editor={editor} onClose={closeSheet} defaultPen={pen === 'UNASSIGNED' ? 'TARC1' : pen} />}
      {sheet?.type === 'group' && <GroupSheet group={sheet.item} model={model} editor={editor} onClose={closeSheet} onOpenDog={openDog} />}
      {sheet?.type === 'newDog' && <NewDogSheet model={model} editor={editor} onClose={closeSheet} />}
      {sheet?.type === 'newGroup' && <NewGroupSheet model={model} editor={editor} onClose={closeSheet} defaultPen={pen === 'UNASSIGNED' ? 'TARC1' : pen} />}

      {toast && (
        <div className={['toast', toast.error ? 'toast-error' : ''].join(' ').trim()} role="status">
          <span>{toast.message}</span>
          {toast.undo && <button className="toast-undo" onClick={editor.undo}>Anulează</button>}
          <button className="toast-close" aria-label="Închide" onClick={editor.dismissToast}>✕</button>
        </div>
      )}
    </div>
  )
}
