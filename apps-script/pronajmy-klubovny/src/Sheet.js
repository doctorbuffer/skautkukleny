/**
 * Práce s tabulkou „Pronájmy klubovny“ (list Pronájmy a Ceník)
 * a čtení rezervační tabulky.
 */

function getPronajmySheet() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(LIST_PRONAJMY);
  if (!sheet) throw new Error('List „' + LIST_PRONAJMY + '“ neexistuje. Spusť nejdřív setup().');
  return sheet;
}

function getHeaders(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

/**
 * Doplní chybějící správní sloupce na konec listu a vrátí mapu
 * název → číslo sloupce (1-based) pro správní sloupce i otázky formuláře.
 */
function ensureColumns(sheet) {
  var headers = getHeaders(sheet);
  var map = {};
  SPRAVNI_SLOUPCE.forEach(function (name) {
    var idx = headers.indexOf(name);
    if (idx === -1) {
      var col = headers.length + 1;
      if (col > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
      sheet.getRange(1, col).setValue(name).setFontWeight('bold');
      headers.push(name);
      idx = col - 1;
    }
    map[name] = idx + 1;
  });
  Object.keys(OTAZKY).forEach(function (k) {
    var i = findColumn(headers, [OTAZKY[k]]);
    if (i !== -1) map[OTAZKY[k]] = i + 1;
  });
  return map;
}

/** Odpovědi správce z řádku jako objekt pro buildRecord (answers). */
function readAnswers(sheet, row, cols) {
  var values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  var out = {};
  Object.keys(OTAZKY).forEach(function (k) {
    var c = cols[OTAZKY[k]];
    out[k] = c ? values[c - 1] : '';
  });
  return out;
}

/** Hodnoty jednoho sloupce pro řádky 2..last (pole, index 0 = řádek 2). */
function columnValues(sheet, col) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, col, last - 1, 1).getValues().map(function (r) { return r[0]; });
}

function rowUrl(sheet, row) {
  return sheet.getParent().getUrl() + '#gid=' + sheet.getSheetId() + '&range=A' + row;
}

function findRowBySlackTs(sheet, cols, ts) {
  var values = columnValues(sheet, cols['Slack ts']);
  for (var i = 0; i < values.length; i++) {
    if (String(values[i]) === String(ts)) return i + 2;
  }
  return -1;
}

function loadReservations(cfg) {
  requireConfig(cfg, ['reservationsSheetId']);
  var ss = SpreadsheetApp.openById(cfg.reservationsSheetId);
  var sheet = cfg.reservationsSheetName ? ss.getSheetByName(cfg.reservationsSheetName) : ss.getSheets()[0];
  if (!sheet) throw new Error('V rezervační tabulce chybí list „' + cfg.reservationsSheetName + '“.');
  return parseReservations(sheet.getDataRange().getValues());
}

function loadRates() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(LIST_CENIK);
  if (!sheet) throw new Error('List „' + LIST_CENIK + '“ neexistuje. Spusť setup().');
  return parseRates(sheet.getDataRange().getValues());
}
