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

/**
 * Menu / časový trigger (jednou za hodinu, viz installTriggers) → Spárovat platby z Fio.
 * Z menu ukáže výsledek v tabulce. Z triggeru chybu pošle na ADMIN_EMAIL (nejvýš jednou
 * za 6 h, ať hodinový běh nezahltí schránku) a vyhodí ji dál, aby byl běh v přehledu
 * spuštění vidět jako neúspěšný.
 */
function syncFioPayments(e) {
  var fromTrigger = !!(e && e.triggerUid);
  var cfg = getConfig();
  if (!cfg.fioToken) {
    if (!fromTrigger) fioToast_('Chybí FIO_TOKEN ve Vlastnostech skriptu.');
    return;
  }
  try {
    var n = matchFioPayments_(cfg);
    if (!fromTrigger) {
      fioToast_(n === null ? 'Žádná schválená žádost nečeká na platbu.' : 'Spárováno plateb: ' + n);
    }
  } catch (err) {
    if (fromTrigger) notifyFioError_(cfg, err);
    throw err;
  }
}

/** Stáhne pohyby a spáruje je. Vrací počet spárovaných, null když nebylo co párovat. */
function matchFioPayments_(cfg) {
  var sheet = getResponsesSheet(cfg);
  var cols = ensureAdminColumns(sheet);
  var headers = getHeaders(sheet);
  var castkaCol = findColumn(headers, OTAZKY.castka);
  var zpusobCol = findColumn(headers, OTAZKY.zpusobUhrady);
  var last = sheet.getLastRow();
  if (last < 2) return null;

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
  if (!open.length) return null;

  var to = new Date();
  var from = new Date(to.getTime() - cfg.fioLookbackDays * 24 * 3600 * 1000);
  var matches = matchPayments(open, fetchFioTransactions(cfg, from, to));

  var count = 0;
  matches.forEach(function (m) {
    // Zápis pod stejným zámkem jako tlačítka ve Slacku: mezitím mohl někdo žádost
    // označit jako proplacenou ručně, pak ji podruhé nepřepisujeme (ani neposíláme e-mail).
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      if (String(sheet.getRange(m.row, cols['ID']).getValue()) !== m.id ||
          sheet.getRange(m.row, cols['Stav']).getValue() !== STAVY.SCHVALENO) {
        return;
      }
      sheet.getRange(m.row, cols['Stav']).setValue(STAVY.PROPLACENO);
      sheet.getRange(m.row, cols['Proplaceno dne']).setValue(m.date);
      sheet.getRange(m.row, cols['Fio ID pohybu']).setValue(m.txId);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    count++;
    Logger.log('Spárováno ' + m.id + ' s pohybem ' + m.txId);
    try {
      onStatusChanged(cfg, sheet, m.row, STAVY.PROPLACENO, 'platba nalezena ve Fio');
    } catch (err) {
      // Stav je zapsaný; nepovedla se jen Slack zpráva nebo e-mail. Další žádosti zpracujeme.
      notifyAdmin(cfg, 'Chyba po spárování platby ' + m.id, err);
    }
  });
  return count;
}

/** Upozorní správce na chybu Fio párování, nejvýš jednou za 6 hodin. */
function notifyFioError_(cfg, err) {
  var cache = CacheService.getScriptCache();
  if (cache.get('fio-chyba-oznamena')) {
    Logger.log('Fio párování selhalo (upozornění už odešlo): ' + err);
    return;
  }
  notifyAdmin(cfg, 'Párování plateb z Fio selhalo (další upozornění nejdřív za 6 h)', err);
  cache.put('fio-chyba-oznamena', '1', 6 * 3600);
}

function fioToast_(msg) {
  try {
    SpreadsheetApp.getActive().toast(msg, 'Fio');
  } catch (err) {
    Logger.log(msg);
  }
}
