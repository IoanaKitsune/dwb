import { useState } from 'react'
import { penMeta } from '../mockData'
import {
  CATEI, GRUPURI, KINDS, PENS,
  clearGroupWrites, clearNewDogWrites, clearNewGroupWrites, dash, dogFieldWrites, groupBoxesWrites,
  groupOfDog, groupPenWrites, groupTitle, groupWithBox, joinBoxes, mergeWrites, moveDogWrites,
  splitBoxes, tarcFor,
} from './model'

export function BottomSheet({ title, subtitle, onClose, children }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <div>
            <div className="sheet-title">{title}</div>
            {subtitle && <div className="sheet-subtitle">{subtitle}</div>}
          </div>
          <button className="sheet-close" onClick={onClose} aria-label="Închide">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function Section({ title, hint, children }) {
  return (
    <section className="sheet-section">
      <div className="sheet-section-title">{title}</div>
      {hint && <div className="sheet-hint">{hint}</div>}
      {children}
    </section>
  )
}

// Groups listed per țarc; ones with no box can't receive a dog by box.
function GroupSelect({ model, value, onChange, exceptRow, allowNone }) {
  return (
    <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{allowNone ? '— Fără grup (Nesortat) —' : '— Alege grupul —'}</option>
      {PENS.map((pen) => {
        const groups = model.groups.filter((g) => g.pen === pen && g.rowNum !== exceptRow)
        if (!groups.length) return null
        return (
          <optgroup key={pen} label={penMeta[pen].label}>
            {groups.map((g) => (
              <option key={g.rowNum} value={g.rowNum} disabled={!g.boxes.length}>
                {groupTitle(g)}{g.boxes.length ? '' : ' (adaugă întâi o cutie)'}
              </option>
            ))}
          </optgroup>
        )
      })}
    </select>
  )
}

function BoxSelect({ group, value, onChange }) {
  if (!group || group.boxes.length < 2) return null
  return (
    <label className="field-label">
      În padoc
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {group.boxes.map((b) => <option key={b} value={b}>{b}</option>)}
      </select>
    </label>
  )
}

function PenPicker({ value, onChange }) {
  return (
    <div className="pen-picker">
      {PENS.map((pen) => (
        <button
          key={pen}
          type="button"
          className={['pen-pick', value === pen ? 'pen-pick-active' : ''].join(' ').trim()}
          onClick={() => onChange(pen)}
        >
          {penMeta[pen].label}
        </button>
      ))}
    </div>
  )
}

function DogFields({ form, setForm, showBox }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <>
      <label className="field-label">Nume<input className="field" value={form.name} onChange={set('name')} /></label>
      <label className="field-label">Mărime ham<input className="field" value={form.harness} onChange={set('harness')} placeholder="ex. 1 x M-L" /></label>
      <div className="field-label">
        Tip
        <div className="pen-picker">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              className={['pen-pick', form.kind === k.value ? 'pen-pick-active' : ''].join(' ').trim()}
              onClick={() => setForm({ ...form, kind: k.value })}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>
      {showBox && (
        <label className="field-label">Cutie (Nr. Padoc)<input className="field" value={form.box} onChange={set('box')} /></label>
      )}
    </>
  )
}

export function DogSheet({ dog, model, editor, onClose, defaultPen }) {
  const current = groupOfDog(model, dog)
  const [targetRow, setTargetRow] = useState('')
  const target = model.groups.find((g) => String(g.rowNum) === targetRow) || null
  const [box, setBox] = useState('')
  const [newBox, setNewBox] = useState('')
  const [newPen, setNewPen] = useState(current?.pen || defaultPen || 'TARC1')
  const [form, setForm] = useState({ name: dog.name, harness: dash(dog.harness), kind: dog.kind, box: dog.box })

  const takenBy = newBox.trim() ? groupWithBox(model, newBox.trim()) : null
  const done = (ok) => ok && onClose()

  const moveTo = async (group, chosenBox) => {
    const b = chosenBox || group.boxes[0]
    done(await editor.commit(`${dog.name} mutat în ${groupTitle(group)}.`, moveDogWrites(dog, current, b, group)))
  }

  const moveToNewGroup = async () => {
    const b = newBox.trim()
    const tarc = tarcFor(model, newPen)
    const row = await editor.append(GRUPURI, [tarc, b])
    if (row === null) return
    done(await editor.commit(
      `${dog.name} mutat într-un grup nou (padoc ${b}, ${penMeta[newPen].label}).`,
      moveDogWrites(dog, current, b),
      clearNewGroupWrites(row, tarc, b),
    ))
  }

  const saveFields = async () => {
    if (!form.name.trim()) return editor.showToast({ message: 'Numele nu poate fi gol.', error: true })
    const writes = dogFieldWrites(dog, form)
    if (!writes.length) return onClose()
    done(await editor.commit(`${form.name.trim()} actualizat.`, writes))
  }

  const subtitle = dog.kind === 'INACTIV'
    ? 'Inactiv — nu apare pe pagina principală'
    : current ? `${penMeta[current.pen].label} · ${groupTitle(current)}` : 'Nesortat — nu face parte din niciun grup'

  return (
    <BottomSheet title={dog.name} subtitle={subtitle} onClose={onClose}>
      <fieldset className="sheet-body" disabled={editor.busy}>
        {dog.kind === 'INACTIV' ? (
          <Section title="Reactivează" hint="Îl readuce pe pagina principală, în padocul lui.">
            <button className="btn btn-primary" onClick={async () =>
              done(await editor.commit(`${dog.name} reactivat.`, dogFieldWrites(dog, { ...form, kind: 'PRIETENOS' })))
            }>Reactivează ca Prietenos</button>
          </Section>
        ) : (
          <>
            <Section title="Mută în alt grup" hint="Câinele va fi scos la plimbare împreună cu acel grup.">
              <GroupSelect model={model} value={targetRow} exceptRow={current?.rowNum} onChange={(v) => {
                setTargetRow(v)
                setBox(model.groups.find((g) => String(g.rowNum) === v)?.boxes[0] || '')
              }} />
              <BoxSelect group={target} value={box} onChange={setBox} />
              <button className="btn btn-primary" disabled={!target} onClick={() => moveTo(target, box)}>Mută</button>
            </Section>

            <Section title="Scoate într-un grup nou">
              <label className="field-label">Cutie nouă (Nr. Padoc)
                <input className="field" value={newBox} onChange={(e) => setNewBox(e.target.value)} placeholder="ex. 42" />
              </label>
              <div className="field-label">Țarc<PenPicker value={newPen} onChange={setNewPen} /></div>
              {takenBy ? (
                <div className="sheet-warning">
                  Padocul {newBox.trim()} e deja în grupul {groupTitle(takenBy)} ({penMeta[takenBy.pen].label}).
                  <button className="btn btn-secondary" onClick={() => moveTo(takenBy, newBox.trim())}>Mută în acel grup</button>
                </div>
              ) : (
                <button className="btn btn-secondary" disabled={!newBox.trim()} onClick={moveToNewGroup}>Creează grupul și mută</button>
              )}
            </Section>
          </>
        )}

        <Section title="Detalii">
          <DogFields form={form} setForm={setForm} showBox />
          <button className="btn btn-primary" onClick={saveFields}>Salvează detaliile</button>
        </Section>
      </fieldset>
    </BottomSheet>
  )
}

export function GroupSheet({ group, model, editor, onClose, onOpenDog }) {
  const [boxesText, setBoxesText] = useState(group.boxes.join(' / '))
  const [targetPen, setTargetPen] = useState(group.pen)
  const [mergeRow, setMergeRow] = useState('')
  const mergeTarget = model.groups.find((g) => String(g.rowNum) === mergeRow) || null
  const done = (ok) => ok && onClose()

  const clash = splitBoxes(boxesText).map((b) => groupWithBox(model, b, group.rowNum)).find(Boolean)

  return (
    <BottomSheet title={`Grup ${group.boxes.join(' / ') || 'fără cutie'}`} subtitle={penMeta[group.pen].label} onClose={onClose}>
      <fieldset className="sheet-body" disabled={editor.busy}>
        <Section title="Câini în grup">
          {group.dogs.length ? (
            <div className="chip-list">
              {group.dogs.map((d) => (
                <button key={d.rowNum} className={`dog-chip dog-chip-${d.kind.toLowerCase()}`} onClick={() => onOpenDog(d)}>
                  {d.name}{group.boxes.length > 1 && d.box ? <small> · {d.box}</small> : null}
                </button>
              ))}
            </div>
          ) : <div className="sheet-hint">Grup gol.</div>}
        </Section>

        <Section title="Mută grupul în alt țarc">
          <PenPicker value={targetPen} onChange={setTargetPen} />
          <button className="btn btn-primary" disabled={targetPen === group.pen} onClick={async () =>
            done(await editor.commit(`Grupul ${groupTitle(group)} mutat în ${penMeta[targetPen].label}.`, groupPenWrites(group, tarcFor(model, targetPen))))
          }>Salvează</button>
        </Section>

        <Section title="Padocuri" hint="Mai multe padocuri se separă cu „/”, ex. 10 / 33. Câinii din aceste padocuri fac parte din grup.">
          <input className="field" value={boxesText} onChange={(e) => setBoxesText(e.target.value)} />
          {clash && <div className="sheet-warning">Atenție: padocul e folosit și de grupul {groupTitle(clash)}.</div>}
          <button className="btn btn-primary" onClick={async () =>
            done(await editor.commit('Padocurile grupului au fost actualizate.', groupBoxesWrites(group, boxesText)))
          }>Salvează padocurile</button>
        </Section>

        {group.dogs.length > 0 && (
          <Section title="Unește cu alt grup" hint="Toți câinii din acest grup trec în grupul ales; acest grup dispare.">
            <GroupSelect model={model} value={mergeRow} exceptRow={group.rowNum} onChange={setMergeRow} />
            <button className="btn btn-primary" disabled={!mergeTarget} onClick={async () =>
              done(await editor.commit(`Grupuri unite: ${groupTitle(group)} → ${groupTitle(mergeTarget)}.`, mergeWrites(group, mergeTarget)))
            }>Unește</button>
          </Section>
        )}

        {group.dogs.length === 0 && (
          <Section title="Șterge grupul">
            <button className="btn btn-danger" onClick={async () =>
              done(await editor.commit('Grup șters.', clearGroupWrites(group)))
            }>Șterge grupul gol</button>
          </Section>
        )}
      </fieldset>
    </BottomSheet>
  )
}

export function NewDogSheet({ model, editor, onClose }) {
  const [form, setForm] = useState({ name: '', harness: '', kind: 'PRIETENOS', box: '' })
  const [groupRow, setGroupRow] = useState('')
  const group = model.groups.find((g) => String(g.rowNum) === groupRow) || null
  const [box, setBox] = useState('')

  const create = async () => {
    const name = form.name.trim()
    if (!name) return editor.showToast({ message: 'Scrie numele câinelui.', error: true })
    const values = [name, group ? box || group.boxes[0] : '', form.harness.trim(), KINDS.find((k) => k.value === form.kind).tip]
    const row = await editor.append(CATEI, values)
    if (row === null) return
    editor.showToast({ message: `${name} adăugat.`, undo: clearNewDogWrites(row, values) })
    onClose()
  }

  return (
    <BottomSheet title="Câine nou" onClose={onClose}>
      <fieldset className="sheet-body" disabled={editor.busy}>
        <Section title="Detalii">
          <DogFields form={form} setForm={setForm} />
        </Section>
        <Section title="Grup" hint="Poți să-l lași nesortat și să-l muți mai târziu.">
          <GroupSelect model={model} value={groupRow} allowNone onChange={(v) => {
            setGroupRow(v)
            setBox(model.groups.find((g) => String(g.rowNum) === v)?.boxes[0] || '')
          }} />
          <BoxSelect group={group} value={box} onChange={setBox} />
        </Section>
        <button className="btn btn-primary" onClick={create}>Adaugă câinele</button>
      </fieldset>
    </BottomSheet>
  )
}

export function NewGroupSheet({ model, editor, onClose, defaultPen }) {
  const [pen, setPen] = useState(defaultPen)
  const [boxesText, setBoxesText] = useState('')
  const boxes = splitBoxes(boxesText)
  const clash = boxes.map((b) => groupWithBox(model, b)).find(Boolean)

  const create = async () => {
    const tarc = tarcFor(model, pen)
    const idPadoc = joinBoxes(boxes)
    const row = await editor.append(GRUPURI, [tarc, idPadoc])
    if (row === null) return
    editor.showToast({ message: `Grup nou creat (padoc ${idPadoc}).`, undo: clearNewGroupWrites(row, tarc, idPadoc) })
    onClose()
  }

  return (
    <BottomSheet title="Grup nou" onClose={onClose}>
      <fieldset className="sheet-body" disabled={editor.busy}>
        <Section title="Țarc"><PenPicker value={pen} onChange={setPen} /></Section>
        <Section title="padocuri (Nr. Padoc)" hint="Câinii din aceste padocuri vor face parte din grup. Mai multe padocuri: 10 / 33.">
          <input className="field" value={boxesText} onChange={(e) => setBoxesText(e.target.value)} placeholder="ex. 42" />
          {clash && <div className="sheet-warning">Padocul e deja în grupul {groupTitle(clash)} ({penMeta[clash.pen].label}).</div>}
        </Section>
        <button className="btn btn-primary" disabled={!boxes.length || Boolean(clash)} onClick={create}>Creează grupul</button>
      </fieldset>
    </BottomSheet>
  )
}
