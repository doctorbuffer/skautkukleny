/** Práce s listem odpovědí: správní sloupce, validace, ochrana. */

function getResponsesSheet(cfg) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(cfg.responsesSheetName);
  if (!sheet) throw new Error('List "' + cfg.responsesSheetName + '" neexistuje.');
  return sheet;
}

function getHeaders(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

/**
 * Doplní chybějící správní sloupce na konec listu. Formulář zapisuje vždy
 * do „svých“ sloupců podle názvu otázky, takže sloupce za nimi nepřepíše.
 * Vrací mapu název -> číslo sloupce (1-based).
 */
function ensureAdminColumns(sheet) {
  var headers = getHeaders(sheet);
  var map = {};
  SPRAVNI_SLOUPCE.forEach(function (name) {
    var idx = findColumn(headers, [name]);
    if (idx === -1) {
      var col = headers.length + 1;
      if (col > sheet.getMaxColumns()) sheet.insertColumnAfter(sheet.getMaxColumns());
      sheet.getRange(1, col).setValue(name).setFontWeight('bold');
      headers.push(name);
      idx = col - 1;
    }
    map[name] = idx + 1;
  });
  return map;
}

/** Menu → Nastavit tabulku. Idempotentní, lze spouštět opakovaně. */
function setupSheet() {
  var cfg = getConfig();
  var sheet = getResponsesSheet(cfg);
  var cols = ensureAdminColumns(sheet);
  var maxRows = sheet.getMaxRows();

  // Rozbalovací seznam stavů.
  var stavy = Object.keys(STAVY).map(function (k) { return STAVY[k]; });
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(stavy, true)
    .setAllowInvalid(false)
    .build();
  sheet.getRange(2, cols['Stav'], maxRows - 1, 1).setDataValidation(rule);

  // Podmíněné formátování stavů.
  var stavRange = sheet.getRange(2, cols['Stav'], maxRows - 1, 1);
  var barvy = {};
  barvy[STAVY.PODANO] = '#fff2cc';
  barvy[STAVY.SCHVALENO] = '#cfe2f3';
  barvy[STAVY.VRACENO] = '#fce5cd';
  barvy[STAVY.ZAMITNUTO] = '#f4cccc';
  barvy[STAVY.PROPLACENO] = '#d9ead3';
  barvy[STAVY.ZAUCTOVANO] = '#b6d7a8';
  barvy[STAVY.PRIJATO] = '#d9ead3';
  var rules = sheet.getConditionalFormatRules().filter(function (r) {
    return !r.getRanges().some(function (rg) { return rg.getColumn() === cols['Stav']; });
  });
  Object.keys(barvy).forEach(function (stav) {
    rules.push(SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo(stav).setBackground(barvy[stav]).setRanges([stavRange]).build());
  });
  sheet.setConditionalFormatRules(rules);

  // Ochrana správních sloupců: upravovat smí jen schvalovatelé (a vlastník).
  if (cfg.approvers.length) {
    var first = cols[SPRAVNI_SLOUPCE[0]];
    var last = cols[SPRAVNI_SLOUPCE[SPRAVNI_SLOUPCE.length - 1]];
    var range = sheet.getRange(1, first, maxRows, last - first + 1);
    sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) {
      if (p.getDescription() === 'Proplácení – správní sloupce') p.remove();
    });
    var prot = range.protect().setDescription('Proplácení – správní sloupce');
    prot.removeEditors(prot.getEditors());
    prot.addEditors(cfg.approvers);
    if (prot.canDomainEdit()) prot.setDomainEdit(false);
  }
  SpreadsheetApp.getActive().toast('Tabulka nastavena.', 'Proplácení');
}

/**
 * Menu → Doplnit ID starším žádostem. Přidělí ID řádkům bez ID podle roku
 * časové značky. Stav nechává prázdný – historický stav nelze odvodit.
 */
function backfillIds() {
  var cfg = getConfig();
  var sheet = getResponsesSheet(cfg);
  var cols = ensureAdminColumns(sheet);
  var headers = getHeaders(sheet);
  var tsCol = findColumn(headers, OTAZKY.casovaZnacka);
  var last = sheet.getLastRow();
  if (last < 2) return;
  var data = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var ids = data.map(function (r) { return r[cols['ID'] - 1]; });
  var count = 0;
  data.forEach(function (r, i) {
    if (ids[i]) return;
    var ts = r[tsCol];
    var year = ts instanceof Date ? ts.getFullYear() : new Date().getFullYear();
    var id = formatRequestId(year, nextSequence(ids, year));
    ids[i] = id;
    sheet.getRange(i + 2, cols['ID']).setValue(id);
    sheet.getRange(i + 2, cols['VS']).setValue(idToVs(id));
    count++;
  });
  SpreadsheetApp.getActive().toast('Doplněno ID: ' + count, 'Proplácení');
}

/**
 * Seznam střediskových karet z listu „Karty“ ([{last4, oznaceni}]).
 * Když list chybí, vrací [] a karta se proti seznamu neověřuje.
 * Výsledek se pamatuje do konce běhu skriptu.
 */
var kartyCache_ = null;
function readCards(cfg) {
  if (kartyCache_) return kartyCache_;
  var sheet = SpreadsheetApp.getActive().getSheetByName(cfg.cardsSheetName);
  if (!sheet || sheet.getLastRow() < 1) return (kartyCache_ = []);
  var values = sheet.getRange(1, 1, sheet.getLastRow(), Math.max(sheet.getLastColumn(), 1)).getValues();
  return (kartyCache_ = parseCards(values));
}

/** Načte žádost z řádku tabulky (pro překreslení Slack zprávy a e-maily). */
function readRequest(sheet, row) {
  var cols = ensureAdminColumns(sheet);
  var headers = getHeaders(sheet);
  var v = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  var get = function (aliases) {
    var i = findColumn(headers, aliases);
    return i === -1 ? '' : String(v[i] == null ? '' : v[i]).trim();
  };
  var admin = function (name) { return v[cols[name] - 1]; };
  var tsIdx = findColumn(headers, OTAZKY.casovaZnacka);
  var req = {
    row: row,
    id: String(admin('ID') || ''),
    vs: String(admin('VS') || ''),
    stav: String(admin('Stav') || ''),
    schvalil: String(admin('Schválil') || ''),
    slackTs: String(admin('Slack ts') || ''),
    poznamka: String(admin('Poznámka hospodáře') || ''),
    schvalenoDne: admin('Schváleno dne'),
    proplacenoDne: admin('Proplaceno dne'),
    kosilka: String(admin('Košilka') || ''),
    ozfpZalozil: String(admin('OZ/FP založil') || ''),
    ozfpDne: admin('OZ/FP založeno dne'),
    podano: tsIdx === -1 ? '' : v[tsIdx],
    popis: get(OTAZKY.popis),
    jmeno: get(OTAZKY.jmeno),
    email: get(OTAZKY.email),
    ucet: get(OTAZKY.ucet),
    castka: parseAmount(get(OTAZKY.castka)),
    oddil: get(OTAZKY.oddil),
    ucel: get(OTAZKY.ucel),
    fioId: String(admin('Fio ID pohybu') || ''),
    doklady: get(OTAZKY.doklady),
    typ: requestType(get(OTAZKY.zpusobUhrady)),
    karta: get(OTAZKY.karta),
    rowUrl: rowUrl(sheet, row)
  };
  req.karty = req.typ === TYPY.KARTA ? readCards(getConfig()) : null;
  req.skeny = extractDriveIds(get(OTAZKY.skeny));
  req.pocetSkenu = req.skeny.length;
  req.varovani = computeWarnings(req);
  return req;
}

/** Najde řádek podle ID žádosti; vrací číslo řádku nebo -1. */
function findRowById(sheet, id) {
  var cols = ensureAdminColumns(sheet);
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var ids = sheet.getRange(2, cols['ID'], last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function rowUrl(sheet, row) {
  return sheet.getParent().getUrl() + '#gid=' + sheet.getSheetId() + '&range=A' + row;
}
