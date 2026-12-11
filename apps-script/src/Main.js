/**
 * Vstupní body: menu, odeslání formuláře, změna stavu, triggery.
 * Projekt je vázaný na tabulku „Proplacení dokladů (Odpovědi)“.
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Proplácení')
    .addItem('Nastavit tabulku', 'setupSheet')
    .addItem('Doplnit ID starším žádostem', 'backfillIds')
    .addItem('QR platby (schválené žádosti)', 'showPaymentQrDialog')
    .addItem('Spárovat platby z Fio', 'syncFioPayments')
    .addSeparator()
    .addItem('Instalovat triggery', 'installTriggers')
    .addToUi();
}

/** Nainstaluje triggery (spustit jednou ručně, z účtu vlastníka). */
function installTriggers() {
  var ss = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (['onFormSubmit', 'onStatusEdit', 'syncFioPayments'].indexOf(fn) !== -1) {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  // Instalovatelný onEdit – jednoduchý onEdit nesmí volat UrlFetch ani MailApp.
  ScriptApp.newTrigger('onStatusEdit').forSpreadsheet(ss).onEdit().create();
  if (getConfig().fioToken) {
    ScriptApp.newTrigger('syncFioPayments').timeBased().everyHours(1).create();
  }
  ss.toast('Triggery nainstalovány.', 'Proplácení');
}

/** Trigger: odeslání formuláře. */
function onFormSubmit(e) {
  var cfg = getConfig();
  var sheet = e.range.getSheet();
  var row = e.range.getRow();
  var nv = e.namedValues || {};
  var id = '';
  try {
    var cols = ensureAdminColumns(sheet);

    // ID přidělujeme pod zámkem, aby dvě souběžná odeslání nedostala stejné.
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      var last = sheet.getLastRow();
      var ids = sheet.getRange(2, cols['ID'], Math.max(last - 1, 1), 1).getValues()
        .map(function (r) { return r[0]; });
      var year = new Date().getFullYear();
      id = formatRequestId(year, nextSequence(ids, year));
      sheet.getRange(row, cols['ID']).setValue(id);
      sheet.getRange(row, cols['VS']).setValue(idToVs(id));
      sheet.getRange(row, cols['Stav']).setValue(STAVY.PODANO);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    var req = {
      id: id,
      jmeno: namedValue(nv, OTAZKY.jmeno),
      email: namedValue(nv, OTAZKY.email),
      castka: parseAmount(namedValue(nv, OTAZKY.castka)),
      oddil: namedValue(nv, OTAZKY.oddil),
      akce: namedValue(nv, OTAZKY.akce),
      doklady: namedValue(nv, OTAZKY.doklady),
      skeny: extractDriveIds(namedValue(nv, OTAZKY.skeny)),
      rowUrl: rowUrl(sheet, row),
      varovani: []
    };
    req.pocetSkenu = req.skeny.length;

    // Kontroly – výsledky jdou jen jako varování do vlákna, žádost se přijme vždy.
    if (isNaN(req.castka)) req.varovani.push('Celkovou částku nejde přečíst jako číslo.');
    var soucet = sumAmountsInText(req.doklady);
    if (soucet !== null && !isNaN(req.castka) && Math.abs(soucet - req.castka) > 1) {
      req.varovani.push('Součet položek v popisu (' + formatCzk(soucet) +
        ') nesedí s celkovou částkou (' + formatCzk(req.castka) + ').');
    }
    if (!validateCzAccount(namedValue(nv, OTAZKY.ucet)).ok) {
      req.varovani.push('Číslo účtu neprošlo kontrolou – ověřte v tabulce.');
    }
    if (!req.pocetSkenu) req.varovani.push('Žádost nemá přiložený doklad.');

    if (cfg.renameAttachments) renameAttachments(req);

    req.vs = idToVs(id);
    var msgs = buildSlackMessages(req);
    var main = buildRequestBlocks(req, STAVY.PODANO, '');
    var ts = slackPost(cfg, main.text, null, main.blocks);
    sheet.getRange(row, cols['Slack ts']).setValue("'" + ts);
    if (cfg.slackThreadDelayMs > 0) Utilities.sleep(cfg.slackThreadDelayMs);
    slackPost(cfg, msgs.thread, ts);

    if (cfg.sendConfirmationEmail && req.email) sendConfirmationEmail(req);
  } catch (err) {
    notifyAdmin(cfg, 'Chyba při zpracování žádosti ' + (id || 'řádek ' + row), err);
  }
}

/** Přejmenuje přílohy na <ID>_<oddíl>_<částka>Kc_NN.ext. Chyby jen loguje. */
function renameAttachments(req) {
  req.skeny.forEach(function (fileId, i) {
    try {
      var f = DriveApp.getFileById(fileId);
      f.setName(attachmentName(req.id, req.oddil, req.castka, i, f.getName()));
    } catch (err) {
      Logger.log('Přejmenování přílohy ' + fileId + ' selhalo: ' + err);
    }
  });
}

function sendConfirmationEmail(req) {
  MailApp.sendEmail({
    to: req.email,
    subject: 'Žádost o proplacení ' + req.id + ' přijata',
    body: 'Ahoj,\n\npřijali jsme tvou žádost o proplacení.\n\n' +
      'Číslo žádosti: ' + req.id + '\n' +
      'Částka: ' + (isNaN(req.castka) ? '(neuvedena)' : formatCzk(req.castka)) + '\n' +
      'Oddíl: ' + (req.oddil || '-') + '\n' +
      (req.akce ? 'Akce / dotace: ' + req.akce + '\n' : '') +
      'Počet příloh: ' + req.pocetSkenu + '\n\n' +
      'Až bude žádost schválena a proplacena, dáme ti vědět e-mailem. ' +
      'Platba přijde s variabilním symbolem ' + idToVs(req.id) + '.\n\n' +
      'Hospodář střediska'
  });
}

/** Instalovatelný trigger onEdit: reaguje na ruční změnu sloupce Stav. */
function onStatusEdit(e) {
  if (!e || !e.range) return;
  var cfg = getConfig();
  var sheet = e.range.getSheet();
  if (sheet.getName() !== cfg.responsesSheetName) return;
  var cols = ensureAdminColumns(sheet);
  if (e.range.getColumn() !== cols['Stav'] || e.range.getNumRows() !== 1 || e.range.getRow() < 2) {
    return;
  }
  var row = e.range.getRow();
  var stav = String(e.value || '');
  if (!stav || stav === String(e.oldValue || '')) return;
  var kdo = (e.user && e.user.getEmail && e.user.getEmail()) ||
    Session.getActiveUser().getEmail() || '';

  try {
    var today = Utilities.formatDate(new Date(), 'Europe/Prague', 'yyyy-MM-dd');
    if (stav === STAVY.SCHVALENO) {
      sheet.getRange(row, cols['Schválil']).setValue(kdo);
      sheet.getRange(row, cols['Schváleno dne']).setValue(today);
    }
    if (stav === STAVY.PROPLACENO && !sheet.getRange(row, cols['Proplaceno dne']).getValue()) {
      sheet.getRange(row, cols['Proplaceno dne']).setValue(today);
    }
    onStatusChanged(cfg, sheet, row, stav, kdo);
  } catch (err) {
    notifyAdmin(cfg, 'Chyba při změně stavu na řádku ' + row, err);
  }
}

/**
 * Společná reakce na změnu stavu (z tabulky, ze Slack tlačítka i z Fio):
 * překreslí hlavní Slack zprávu (jiná tlačítka), napíše do vlákna
 * a pošle e-mail žadateli.
 */
function onStatusChanged(cfg, sheet, row, stav, kdo) {
  var req = readRequest(sheet, row);
  var dnes = Utilities.formatDate(new Date(), 'Europe/Prague', 'd. M. yyyy');
  var info = (kdo ? kdo + ', ' : '') + dnes;

  if (req.slackTs && cfg.slackToken) {
    var main = buildRequestBlocks(req, stav, info);
    try {
      slackUpdate(cfg, req.slackTs, main.text, main.blocks);
    } catch (err) {
      // Starší zprávy (před nasazením tlačítek) poslal jiný skript – nejde je upravit.
      Logger.log('Úprava Slack zprávy ' + req.id + ' selhala: ' + err);
    }
    var ikony = {};
    ikony[STAVY.SCHVALENO] = '👍';
    ikony[STAVY.VRACENO] = '↩️';
    ikony[STAVY.ZAMITNUTO] = '⛔';
    ikony[STAVY.PROPLACENO] = '✅';
    ikony[STAVY.ZAUCTOVANO] = '📒';
    slackPost(cfg, (ikony[stav] || 'ℹ️') + ' *' + slackEscape(stav) + '* · ' + slackEscape(info) +
      (stav === STAVY.SCHVALENO
        ? '\n💳 K proplacení: v tabulce menu *Proplácení → QR platby* (platit s VS ' + slackEscape(req.vs) + ')'
        : ''),
      req.slackTs);
  }

  var notifikovat = [STAVY.SCHVALENO, STAVY.VRACENO, STAVY.ZAMITNUTO, STAVY.PROPLACENO];
  if (cfg.sendConfirmationEmail && req.email && notifikovat.indexOf(stav) !== -1) {
    var duvod = req.poznamka
      ? '\nPoznámka hospodáře: ' + req.poznamka + '\n'
      : ([STAVY.VRACENO, STAVY.ZAMITNUTO].indexOf(stav) !== -1
        ? '\nDůvod ti sdělí ' + (kdo || 'hospodář') + '.\n' : '');
    MailApp.sendEmail({
      to: req.email,
      subject: 'Žádost o proplacení ' + req.id + ': ' + stav,
      body: 'Ahoj,\n\ntvoje žádost o proplacení ' + req.id +
        (isNaN(req.castka) ? '' : ' (' + formatCzk(req.castka) + ')') +
        ' má nový stav: ' + stav + '.\n' + duvod +
        (stav === STAVY.VRACENO ? '\nProsím doplň žádost a pošli ji znovu.\n' : '') +
        '\nHospodář střediska'
    });
  }
}

function notifyAdmin(cfg, subject, err) {
  var msg = subject + ': ' + (err && err.stack ? err.stack : err);
  Logger.log(msg);
  console.error(msg);
  if (cfg.adminEmail) {
    try {
      MailApp.sendEmail(cfg.adminEmail, '[Proplácení] ' + subject, msg);
    } catch (mailErr) {
      console.error('Nelze poslat upozornění: ' + mailErr);
    }
  }
}
