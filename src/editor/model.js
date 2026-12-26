// Pure editor logic: turns the raw sheet rows returned by Apps Script
// (?action=raw) into groups/dogs for the /editeaza page, and composes every
// edit as a list of single-cell writes the server checks and applies.
//
// Grouping mirrors buildTeams in src/api/parseSheet.js: a dog belongs to the
// first group whose "Nr. Padoc" lists the dog's own box; groups without a box
// fall back to matching names in "Căței în Padoc".

export const GRUPURI = 'Grupuri'
export const CATEI = 'Catei'
export const G = { TARC: 0, ID_PADOC: 1, NAMES: 2 }
export const C = { NAME: 0, ID_PADOC: 1, HARNESS: 2, TIP: 3 }

export const PENS = ['TARC1', 'TARC2', 'TARC3', 'FRICOSI']
const DEFAULT_TARC = { TARC1: 'Țarc 1', TARC2: 'Țarc 2', TARC3: 'Țarc 3', FRICOSI: 'Padoc' }

export const KINDS = [
  { value: 'PRIETENOS', label: 'Prietenos', tip: 'Prietenos' },
  { value: 'FRICOS', label: 'Fricos', tip: 'Fricos' },
  { value: 'INACTIV', label: 'Inactiv (ascuns)', tip: 'Inactiv' },
]

export const dash = (v) => (v === '-' ? '' : v || '')
export const splitBoxes = (raw) => dash(raw).split('/').map((s) => s.trim()).filter(Boolean)
export const joinBoxes = (boxes) => [...new Set(boxes)].join(' / ')

export function kindOf(tip) {
  if (/inactiv/i.test(tip)) return 'INACTIV'
  if (/fricos/i.test(tip)) return 'FRICOS'
  return 'PRIETENOS'
}

export function buildModel(raw) {
  const dogs = raw.dogs.map((d) => ({ ...d, box: dash(d.idPadoc), kind: kindOf(d.tip) }))
  const active = dogs.filter((d) => d.kind !== 'INACTIV')
  const claimed = new Set()

  const groups = raw.groups
    .map((g) => {
      const boxes = splitBoxes(g.idPadoc)
      let members = []
      let byName = false
      if (boxes.length) {
        members = active.filter((d) => !claimed.has(d.rowNum) && d.box && boxes.includes(d.box))
        members.forEach((d) => claimed.add(d.rowNum))
      }
      if (!members.length && dash(g.names)) {
        for (const name of splitBoxes(g.names)) {
          const found = active.find((d) => !claimed.has(d.rowNum) && d.name.toUpperCase() === name.toUpperCase())
          if (found) {
            claimed.add(found.rowNum)
            members.push(found)
          }
        }
        byName = members.length > 0
      }
      return { ...g, boxes, dogs: members, byName }
    })
    .filter((g) => g.boxes.length || g.dogs.length)

  return {
    groups,
    unassigned: active.filter((d) => !claimed.has(d.rowNum)),
    inactive: dogs.filter((d) => d.kind === 'INACTIV'),
  }
}

export function groupOfDog(model, dog) {
  return model.groups.find((g) => g.dogs.some((d) => d.rowNum === dog.rowNum)) || null
}

export function groupWithBox(model, box, exceptRow) {
  return model.groups.find((g) => g.rowNum !== exceptRow && g.boxes.includes(box)) || null
}

export function tarcFor(model, pen) {
  return model.groups.find((g) => g.pen === pen)?.tarc || DEFAULT_TARC[pen]
}

export const groupTitle = (g) =>
  `${g.boxes.length ? g.boxes.join(' / ') : 'fără cutie'} — ${g.dogs.map((d) => d.name).join(' / ') || 'gol'}`

const w = (sheet, row, col, expected, value) => ({ sheet, row, col, expected, value })

// The undo of a set of writes is the same writes reversed, each swapping
// what it expects to find with what it puts there.
export const invert = (writes) =>
  [...writes].reverse().map((x) => ({ ...x, expected: x.value, value: x.expected }))

// A dog claimed by name would be re-claimed by that same name on the next
// read unless its name is dropped from the group's list too.
function dropNameWrite(group, leaving) {
  const out = new Set(leaving.map((d) => d.name.toUpperCase()))
  const names = splitBoxes(group.names).filter((n) => !out.delete(n.toUpperCase()))
  return w(GRUPURI, group.rowNum, G.NAMES, group.names, names.join(' / '))
}

// Bringing dogs into a group whose members are matched by name: once any
// dog matches its box, box matching takes over and the name-matched members
// would drop out. So give every member the group's box first (members that
// already have another box keep it, and that box joins the group), and
// write the names list ourselves.
function adopt(group, box, incoming) {
  if (!group.byName) return { writes: [], extraBoxes: [] }
  const writes = []
  const extraBoxes = []
  for (const d of group.dogs) {
    if (!d.box) writes.push(w(CATEI, d.rowNum, C.ID_PADOC, d.idPadoc, box))
    else if (!group.boxes.includes(d.box)) extraBoxes.push(d.box)
  }
  const names = [...group.dogs, ...incoming].map((d) => d.name).join(' / ')
  writes.push(w(GRUPURI, group.rowNum, G.NAMES, group.names, names))
  return { writes, extraBoxes }
}

export function moveDogWrites(dog, fromGroup, box, toGroup) {
  const writes = [w(CATEI, dog.rowNum, C.ID_PADOC, dog.idPadoc, box)]
  if (fromGroup?.byName) writes.push(dropNameWrite(fromGroup, [dog]))
  if (toGroup) {
    const { writes: adoptWrites, extraBoxes } = adopt(toGroup, box, [dog])
    writes.push(...adoptWrites)
    if (extraBoxes.length) {
      writes.push(w(GRUPURI, toGroup.rowNum, G.ID_PADOC, toGroup.idPadoc, joinBoxes([...toGroup.boxes, ...extraBoxes])))
    }
  }
  return writes
}

export const clearGroupWrites = (g) => [
  w(GRUPURI, g.rowNum, G.TARC, g.tarc, ''),
  w(GRUPURI, g.rowNum, G.ID_PADOC, g.idPadoc, ''),
  w(GRUPURI, g.rowNum, G.NAMES, g.names, ''),
]

export const groupPenWrites = (g, tarc) => [w(GRUPURI, g.rowNum, G.TARC, g.tarc, tarc)]
export const groupBoxesWrites = (g, text) => [w(GRUPURI, g.rowNum, G.ID_PADOC, g.idPadoc, joinBoxes(splitBoxes(text)))]

// Moves every dog of `src` into `dst`, then removes `src`. A box-matched
// group hands its boxes over whole; a name-matched one moves dog by dog.
export function mergeWrites(src, dst) {
  const box = dst.boxes[0]
  const { writes, extraBoxes } = adopt(dst, box, src.dogs)
  let boxes = [...dst.boxes, ...extraBoxes]
  if (src.byName) writes.push(...src.dogs.map((d) => w(CATEI, d.rowNum, C.ID_PADOC, d.idPadoc, box)))
  else boxes = [...boxes, ...src.boxes]
  if (boxes.length !== dst.boxes.length) {
    writes.push(w(GRUPURI, dst.rowNum, G.ID_PADOC, dst.idPadoc, joinBoxes(boxes)))
  }
  return [...writes, ...clearGroupWrites(src)]
}

export function dogFieldWrites(dog, { name, harness, kind, box }) {
  const writes = []
  if (name.trim() !== dog.name) writes.push(w(CATEI, dog.rowNum, C.NAME, dog.name, name.trim()))
  if (harness.trim() !== dash(dog.harness)) writes.push(w(CATEI, dog.rowNum, C.HARNESS, dog.harness, harness.trim()))
  if (kind !== dog.kind) writes.push(w(CATEI, dog.rowNum, C.TIP, dog.tip, KINDS.find((k) => k.value === kind).tip))
  if (box.trim() !== dog.box) writes.push(w(CATEI, dog.rowNum, C.ID_PADOC, dog.idPadoc, box.trim()))
  return writes
}

// Undo for a freshly appended row: blank its cells again (names column
// unchecked, since the server rewrites it on its own).
export const clearNewGroupWrites = (row, tarc, idPadoc) => [
  w(GRUPURI, row, G.TARC, tarc, ''),
  w(GRUPURI, row, G.ID_PADOC, idPadoc, ''),
  w(GRUPURI, row, G.NAMES, undefined, ''),
]

export const clearNewDogWrites = (row, values) => values.map((v, col) => w(CATEI, row, col, v, ''))
