/**
 * Párování odchozích plateb z Fio API se schválenými žádostmi.
 * Používá token JEN PRO ČTENÍ a dotaz za období (ne /last/), takže je
 * opakovatelný a neposouvá zarážku stahování v bance.
 * Fio povoluje jeden dotaz na token za 30 s – trigger běží max. jednou za hodinu.
 */
function fetchFioTransactions(cfg, from, to) {
  requireConfig(cfg, ['fioToken']);
  var fmt = function (d) { return Utilities.formatDate(d, 'Europe/Prague', 'yyyy-MM-dd'); };
  var url = 'https://fioapi.fio.cz/v1/rest/periods/' + encodeURIComponent(cfg.fioToken) +
    '/' + fmt(from) + '/' + fmt(to) + '/transactions.json';
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    // Token je součástí URL – do chybové hlášky ji nedáváme.
    throw new Error('Fio API vrátilo HTTP ' + res.getResponseCode());
  }
  return parseFioTransactions(JSON.parse(res.getContentText()));
}

/** Menu / časový trigger → Spárovat platby z Fio. */
function syncFioPayments() {
  var cfg = getConfig();
  if (!cfg.fioToken) return;
  var sheet = getResponsesSheet(cfg);
  var cols = ensureAdminColumns(sheet);
  var headers = getHeaders(sheet);
  var castkaCol = findColumn(headers, OTAZKY.castka);
  var zpusobCol = findColumn(headers, OTAZKY.zpusobUhrady);
  var last = sheet.getLastRow();
  if (last < 2) return;

  var data = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var open = [];
  data.forEach(function (r, i) {
    if (r[cols['Stav'] - 1] !== STAVY.SCHVALENO) return;
    // Doklady placené kartou se neproplácejí (stav Schváleno by u nich šlo nastavit jen ručně).
    if (zpusobCol !== -1 && requestType(r[zpusobCol]) === TYPY.KARTA) return;
    open.push({
      row: i + 2,
      id: String(r[cols['ID'] - 1]),
      vs: String(r[cols['VS'] - 1]),
      castka: parseAmount(r[castkaCol]),
      slackTs: String(r[cols['Slack ts'] - 1] || '')
    });
  });
  if (!open.length) return;

  var to = new Date();
  var from = new Date(to.getTime() - cfg.fioLookbackDays * 24 * 3600 * 1000);
  var matches = matchPayments(open, fetchFioTransactions(cfg, from, to));

  matches.forEach(function (m) {
    sheet.getRange(m.row, cols['Stav']).setValue(STAVY.PROPLACENO);
    sheet.getRange(m.row, cols['Proplaceno dne']).setValue(m.date);
    sheet.getRange(m.row, cols['Fio ID pohybu']).setValue(m.txId);
    onStatusChanged(cfg, sheet, m.row, STAVY.PROPLACENO, 'platba nalezena ve Fio');
    Logger.log('Spárováno ' + m.id + ' s pohybem ' + m.txId);
  });
}
