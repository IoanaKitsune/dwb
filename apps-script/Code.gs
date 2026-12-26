// Deploy this bound to your Google Sheet: Extensions > Apps Script, paste
// this file's contents in as Code.gs, then Deploy > New deployment > Web app
// (Execute as: Me, Who has access: Anyone). See ../README.md for full steps.
//
// Mirrors src/api/parseSheet.js — keep the two in sync if the sheet layout
// changes. Reads two separate tabs:
//   "Grupuri" (cols A-D): Țarc, Nr. Padoc, Căței în Padoc, Status
//   "Catei"   (cols A-F): Nume Câine, Nr. Padoc, Mărime Ham, Tip, A Fost Scos, Istoric / Note
//
// A group's "Nr. Padoc" can list more than one box ("10/33") when its dogs
// are split across boxes — so dogs are matched to their group primarily by
// box number (any of the group's numbers), not by name. Name matching is
// only a fallback for groups with no box number, since dog names aren't
// guaranteed unique. The walked checkbox is per-dog, writing directly to
// that dog's own row in "Catei" (id "dog<rowNum>").

var GRUPURI_SHEET = 'Grupuri'
var CATEI_SHEET = 'Catei'

var G_COL = { TARC: 0, ID_PADOC: 1, CATEI_IN_PADOC: 2 }
var C_COL = { NAME: 0, ID_PADOC: 1, HARNESS: 2, TIP: 3, A_FOST_SCOS: 4, ISTORIC: 5 }

function normalizePen(raw) {
  var v = raw.trim().toLowerCase().replace(/[țţ]/g, 't').replace(/[șş]/g, 's')
  if (v === 'tarc 1') return 'TARC1'
  if (v === 'tarc 2') return 'TARC2'
  if (v === 'tarc 3') return 'TARC3'
  if (v === 'tarc special' || v === 'padoc') return 'FRICOSI'
  return null
}

function cell(row, i) {
  var v = row[i]
  return v === null || v === undefined ? '' : String(v).trim()
}

function dash(v) {
  return v === '-' ? '' : v
}

function splitList(raw) {
  return raw
    .split('/')
    .map(function (n) { return n.trim() })
    .filter(function (n) { return n.length > 0 })
}

function idPadocOf(dogs) {
  var seen = {}
  var parts = []
  dogs.forEach(function (d) {
    if (d.idPadoc && !seen[d.idPadoc]) {
      seen[d.idPadoc] = true
      parts.push(d.idPadoc)
    }
  })
  return parts.join(' / ')
}

// New comments are appended as their own line, so each line is one entry.
function notesOf(istoric) {
  if (!istoric) return []
  return istoric.split('\n').map(function (n) { return n.trim() }).filter(function (n) { return n.length > 0 })
}

function buildDogList(rows) {
  var dogs = []

  for (var i = 0; i < rows.length; i++) {
    var row = rows[i]
    var name = dash(cell(row, C_COL.NAME))
    if (!name || name.toUpperCase() === 'TOTAL') continue

    var tip = dash(cell(row, C_COL.TIP))
    if (!/prietenos|fricos/i.test(tip)) continue

    var istoric = dash(cell(row, C_COL.ISTORIC))

    dogs.push({
      name: name,
      rowNum: i + 1,
      idPadoc: dash(cell(row, C_COL.ID_PADOC)),
      harness: dash(cell(row, C_COL.HARNESS)),
      isPrietenos: /prietenos/i.test(tip),
      isFricos: /fricos/i.test(tip),
      walked: cell(row, C_COL.A_FOST_SCOS).toUpperCase() === 'TRUE',
      istoric: istoric,
      notes: notesOf(istoric),
      matched: false,
    })
  }

  return dogs
}

function buildTeams(grupuriRows, dogRows) {
  var allDogs = buildDogList(dogRows)
  var teams = []

  for (var i = 0; i < grupuriRows.length; i++) {
    var row = grupuriRows[i]
    var pen = normalizePen(cell(row, G_COL.TARC))
    if (!pen) continue

    var idPadocField = dash(cell(row, G_COL.ID_PADOC))
    var padocNumbers = idPadocField ? splitList(idPadocField) : []

    var dogs = []
    if (padocNumbers.length > 0) {
      dogs = allDogs.filter(function (d) {
        return !d.matched && d.idPadoc && padocNumbers.indexOf(d.idPadoc) !== -1
      })
      dogs.forEach(function (d) { d.matched = true })
    }

    if (dogs.length === 0) {
      var namesRawField = dash(cell(row, G_COL.CATEI_IN_PADOC))
      if (!namesRawField) continue
      var names = splitList(namesRawField)
      dogs = names.map(function (name) {
        var found = null
        for (var j = 0; j < allDogs.length; j++) {
          if (!allDogs[j].matched && allDogs[j].name.toUpperCase() === name.toUpperCase()) {
            found = allDogs[j]
            break
          }
        }
        if (found) {
          found.matched = true
          return found
        }
        return {
          name: name,
          rowNum: null,
          idPadoc: '',
          harness: '',
          isPrietenos: false,
          isFricos: false,
          walked: false,
          istoric: '',
          notes: [],
        }
      })
    }

    if (dogs.length === 0) continue

    teams.push({
      id: 'grp' + (i + 1),
      pen: pen,
      idPadoc: idPadocOf(dogs),
      names: dogs.map(function (d) { return d.name }),
      namesRaw: dogs.map(function (d) { return d.name }).join(' / '),
      dogs: dogs,
    })
  }

  // Dogs in "Catei" that no "Grupuri" row ever claimed — don't drop them,
  // surface each as its own one-dog team in an "unassigned" pen instead.
  allDogs.forEach(function (dog) {
    if (dog.matched) return
    teams.push({
      id: 'unassigned-dog' + dog.rowNum,
      pen: 'UNASSIGNED',
      idPadoc: idPadocOf([dog]),
      names: [dog.name],
      namesRaw: dog.name,
      dogs: [dog],
    })
  })

  return teams
}

function jsonOutput(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  )
}

function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet()
  if (e && e.parameter && e.parameter.action === 'raw') return jsonOutput(rawData(ss))
  var grupuriRows = ss.getSheetByName(GRUPURI_SHEET).getDataRange().getValues()
  var dogRows = ss.getSheetByName(CATEI_SHEET).getDataRange().getValues()
  return jsonOutput({ teams: buildTeams(grupuriRows, dogRows) })
}

function doPost(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet()
  if (e.parameter.action === 'edit') {
    return jsonOutput(withLock(function () {
      return applyEdits(ss, JSON.parse(e.parameter.writes || '[]'))
    }))
  }
  if (e.parameter.action === 'append') {
    return jsonOutput(withLock(function () {
      return appendRowTo(ss, e.parameter.sheet, JSON.parse(e.parameter.values || '[]'))
    }))
  }

  var sheet = ss.getSheetByName(CATEI_SHEET)

  if (e.parameter.action === 'resetAll') {
    var rows = sheet.getDataRange().getValues()
    var dogs = buildDogList(rows)
    dogs.forEach(function (d) {
      sheet.getRange(d.rowNum, C_COL.A_FOST_SCOS + 1).setValue('FALSE')
    })
    return jsonOutput({ success: true, count: dogs.length })
  }

  var id = e.parameter.id
  var match = /^dog(\d+)$/.exec(id || '')
  if (!match) {
    return jsonOutput({ success: false, error: 'invalid id' })
  }
  var rowNum = parseInt(match[1], 10)

  if (e.parameter.comment !== undefined) {
    var comment = e.parameter.comment.trim()
    if (!comment) return jsonOutput({ success: false, error: 'empty comment' })

    var istoricCell = sheet.getRange(rowNum, C_COL.ISTORIC + 1)
    var existing = dash(String(istoricCell.getValue() || '').trim())
    var updated = existing ? existing + '\n' + comment : comment
    istoricCell.setValue(updated)

    return jsonOutput({ success: true, istoric: updated, notes: notesOf(updated) })
  }

  var walked = e.parameter.walked === 'true'
  // C_COL.A_FOST_SCOS is 0-based index 4 -> column E -> 1-based column 5
  sheet.getRange(rowNum, C_COL.A_FOST_SCOS + 1).setValue(walked ? 'TRUE' : 'FALSE')

  return jsonOutput({ success: true })
}

// ---------------------------------------------------------------------------
// Editor ("/editeaza" page) — raw read + guarded cell writes.
//
// The editor composes every change on the client as a list of single-cell
// writes { sheet, row (1-based), col (0-based), expected, value }. Every
// "expected" value is checked before anything is written, so if another
// volunteer changed the same cell meanwhile the whole edit is refused
// ("conflict") instead of silently overwriting their change. Only data
// columns are writable: Grupuri A-C, Catei A-D (never the walked checkbox or
// the notes history).
//
// After every edit, "Căței în Padoc" is rewritten for each group the edit
// touched, from the names of the dogs now matched to its boxes.
// ---------------------------------------------------------------------------

var EDITOR_TIP = /prietenos|fricos|inactiv/i
var WRITABLE_COLS = { Grupuri: 2, Catei: 3 } // highest writable 0-based col

function withLock(fn) {
  var lock = LockService.getScriptLock()
  lock.waitLock(15000)
  try {
    return fn()
  } catch (err) {
    return { success: false, error: String(err) }
  } finally {
    lock.releaseLock()
  }
}

function rawData(ss) {
  var gRows = ss.getSheetByName(GRUPURI_SHEET).getDataRange().getValues()
  var cRows = ss.getSheetByName(CATEI_SHEET).getDataRange().getValues()
  var groups = []
  var dogs = []

  for (var i = 0; i < gRows.length; i++) {
    var tarc = cell(gRows[i], G_COL.TARC)
    var pen = normalizePen(tarc)
    if (!pen) continue
    groups.push({
      rowNum: i + 1,
      tarc: tarc,
      pen: pen,
      idPadoc: cell(gRows[i], G_COL.ID_PADOC),
      names: cell(gRows[i], G_COL.CATEI_IN_PADOC),
    })
  }

  for (var j = 0; j < cRows.length; j++) {
    var name = dash(cell(cRows[j], C_COL.NAME))
    if (!name || name.toUpperCase() === 'TOTAL') continue
    var tip = cell(cRows[j], C_COL.TIP)
    if (!EDITOR_TIP.test(tip)) continue
    dogs.push({
      rowNum: j + 1,
      name: cell(cRows[j], C_COL.NAME),
      idPadoc: cell(cRows[j], C_COL.ID_PADOC),
      harness: cell(cRows[j], C_COL.HARNESS),
      tip: tip,
    })
  }

  return { success: true, groups: groups, dogs: dogs }
}

function sheetFor(ss, name) {
  if (name === GRUPURI_SHEET || name === CATEI_SHEET) return ss.getSheetByName(name)
  return null
}

function addBoxes(set, raw) {
  splitList(raw === undefined || raw === null ? '' : String(raw)).forEach(function (b) { set[b] = true })
}

function applyEdits(ss, writes) {
  if (!writes.length) return { success: false, error: 'no writes' }
  var cRows = ss.getSheetByName(CATEI_SHEET).getDataRange().getValues()
  var affectedBoxes = {}
  var touchedGroups = {}
  var namesWritten = {}

  for (var i = 0; i < writes.length; i++) {
    var w = writes[i]
    var sheet = sheetFor(ss, w.sheet)
    if (!sheet || !(w.row >= 2) || !(w.col >= 0) || w.col > WRITABLE_COLS[w.sheet]) {
      return { success: false, error: 'invalid write' }
    }
    if (w.expected !== undefined && w.expected !== null) {
      var current = String(sheet.getRange(w.row, w.col + 1).getValue()).trim()
      if (current !== String(w.expected).trim()) {
        var conflict = rawData(ss)
        conflict.success = false
        conflict.error = 'conflict'
        return conflict
      }
    }
    if (w.sheet === CATEI_SHEET) {
      addBoxes(affectedBoxes, w.expected)
      addBoxes(affectedBoxes, w.value)
      if (cRows[w.row - 1]) addBoxes(affectedBoxes, cell(cRows[w.row - 1], C_COL.ID_PADOC))
    } else {
      touchedGroups[w.row] = true
      if (w.col === G_COL.CATEI_IN_PADOC) namesWritten[w.row] = true
    }
  }

  var wasBoxMatched = boxMatchedRows(ss)
  writes.forEach(function (w) {
    var range = sheetFor(ss, w.sheet).getRange(w.row, w.col + 1)
    // Plain-text format so a box like "10/12" isn't auto-parsed into a date.
    range.setNumberFormat('@')
    range.setValue(w.value === undefined || w.value === null ? '' : String(w.value))
  })

  SpreadsheetApp.flush()
  syncGroupNames(ss, affectedBoxes, touchedGroups, wasBoxMatched, namesWritten)
  return rawData(ss)
}

// First empty row right after the last real entry; inserts one if the next
// row is taken (e.g. by a TOTAL row) so existing entries never shift rows.
function nextFreeRow(sheet, isEntry) {
  var rows = sheet.getDataRange().getValues()
  var last = 1
  for (var i = 0; i < rows.length; i++) if (isEntry(rows[i])) last = i + 1
  var next = rows[last]
  var nextEmpty = !next || next.every(function (v) { return String(v).trim() === '' })
  if (!nextEmpty) sheet.insertRowAfter(last)
  return last + 1
}

function appendRowTo(ss, sheetName, values) {
  var sheet = sheetFor(ss, sheetName)
  if (!sheet || !values.length || values.length > WRITABLE_COLS[sheetName] + 1) {
    return { success: false, error: 'invalid append' }
  }
  var isEntry = sheetName === GRUPURI_SHEET
    ? function (r) { return normalizePen(cell(r, G_COL.TARC)) !== null }
    : function (r) { return EDITOR_TIP.test(cell(r, C_COL.TIP)) }
  var row = nextFreeRow(sheet, isEntry)
  var wasBoxMatched = boxMatchedRows(ss)

  // Copy the previous row's formatting (incl. the walked checkbox) first.
  if (row > 2) {
    var width = sheet.getLastColumn()
    sheet.getRange(row - 1, 1, 1, width).copyTo(sheet.getRange(row, 1, 1, width), { formatOnly: true })
  }
  var range = sheet.getRange(row, 1, 1, values.length)
  range.setNumberFormat('@')
  range.setValues([values.map(function (v) { return v === undefined || v === null ? '' : String(v) })])
  if (sheetName === CATEI_SHEET) sheet.getRange(row, C_COL.A_FOST_SCOS + 1).setValue(false)

  SpreadsheetApp.flush()
  var boxes = {}
  var groups = {}
  if (sheetName === CATEI_SHEET) addBoxes(boxes, values[C_COL.ID_PADOC])
  else groups[row] = true
  syncGroupNames(ss, boxes, groups, wasBoxMatched, {})

  var result = rawData(ss)
  result.rowNum = row
  return result
}

// Mirrors buildTeams' matching (first group wins a dog; a group with no
// box match falls back to names). Returns, per group row that lists boxes,
// { nums, byBox } where byBox is the dogs it claims by box number.
function matchGroups(gRows, cRows) {
  var dogs = buildDogList(cRows)
  var result = {}

  for (var i = 0; i < gRows.length; i++) {
    if (!normalizePen(cell(gRows[i], G_COL.TARC))) continue
    var field = dash(cell(gRows[i], G_COL.ID_PADOC))
    var nums = field ? splitList(field) : []

    var byBox = []
    if (nums.length) {
      byBox = dogs.filter(function (d) { return !d.matched && d.idPadoc && nums.indexOf(d.idPadoc) !== -1 })
      byBox.forEach(function (d) { d.matched = true })
      result[i + 1] = { nums: nums, byBox: byBox }
    }

    if (byBox.length === 0) {
      splitList(dash(cell(gRows[i], G_COL.CATEI_IN_PADOC))).forEach(function (name) {
        for (var j = 0; j < dogs.length; j++) {
          if (!dogs[j].matched && dogs[j].name.toUpperCase() === name.toUpperCase()) {
            dogs[j].matched = true
            break
          }
        }
      })
    }
  }

  return result
}

// Rows of groups whose dogs are currently matched by box number — for those
// "Căței în Padoc" is derived data; for the rest it's the source of truth.
function boxMatchedRows(ss) {
  var m = matchGroups(
    ss.getSheetByName(GRUPURI_SHEET).getDataRange().getValues(),
    ss.getSheetByName(CATEI_SHEET).getDataRange().getValues()
  )
  var rows = {}
  for (var r in m) if (m[r].byBox.length) rows[r] = true
  return rows
}

// Rewrites "Căței în Padoc" for the groups this edit affected — but only for
// groups matched by box (before or after the edit). Groups whose dogs are
// matched by name keep their names list, and a names cell the client wrote
// explicitly in this edit is never overridden.
function syncGroupNames(ss, affectedBoxes, touchedGroups, wasBoxMatched, namesWritten) {
  var gSheet = ss.getSheetByName(GRUPURI_SHEET)
  var gRows = gSheet.getDataRange().getValues()
  var m = matchGroups(gRows, ss.getSheetByName(CATEI_SHEET).getDataRange().getValues())

  for (var r in m) {
    var row = Number(r)
    var g = m[r]
    if (namesWritten[row]) continue
    var affected = touchedGroups[row] || g.nums.some(function (n) { return affectedBoxes[n] })
    if (!affected) continue
    if (g.byBox.length === 0 && !wasBoxMatched[row]) continue

    var names = g.byBox.map(function (d) { return d.name }).join(' / ')
    if (names !== cell(gRows[row - 1], G_COL.CATEI_IN_PADOC)) {
      var range = gSheet.getRange(row, G_COL.CATEI_IN_PADOC + 1)
      range.setNumberFormat('@')
      range.setValue(names)
    }
  }
}
