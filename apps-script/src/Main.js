/**
 * Vstupní body: menu, odeslání formuláře, změna stavu, triggery.
 * Projekt je vázaný na tabulku „Proplacení dokladů (Odpovědi)“.
 */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Proplácení')
    .addItem('Nastavit tabulku', 'setupSheet')
    .addItem('Doplnit ID starším žádostem', 'backfillIds')
    .addItem('QR platby (schválené žádosti)', 'showPaymentQrDialog')
    .addItem('Účetní košilka (vybraný řádek)', 'coverSheetForActiveRow')
    .addItem('Spárovat platby z Fio', 'syncFioPayments')
    .addItem('Poslat týdenní souhrn do Slacku', 'weeklySummary')
    .addSeparator()
    .addItem('Instalovat triggery', 'installTriggers')
    .addToUi();
}

/**
 * Nainstaluje triggery (spustit ručně z účtu vlastníka; znovu po změně FIO_TOKEN nebo SOUHRN).
 * Fio párování jednou za hodinu jen s FIO_TOKEN, týdenní souhrn v pondělí mezi 8 a 9 h.
 */
function installTriggers() {
  var ss = SpreadsheetApp.getActive();
  var cfg = getConfig();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (['onFormSubmit', 'onStatusEdit', 'syncFioPayments', 'weeklySummary'].indexOf(fn) !== -1) {
      ScriptApp.deleteTrigger(t);
    }
  });
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  // Instalovatelný onEdit – jednoduchý onEdit nesmí volat UrlFetch ani MailApp.
  ScriptApp.newTrigger('onStatusEdit').forSpreadsheet(ss).onEdit().create();
  var extra = [];
  if (cfg.fioToken) {
    ScriptApp.newTrigger('syncFioPayments').timeBased().everyHours(1).create();
    extra.push('Fio každou hodinu');
  }
  if (cfg.weeklySummary && cfg.slackToken) {
    ScriptApp.newTrigger('weeklySummary').timeBased()
      .onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
    extra.push('souhrn v pondělí 8–9 h');
  }
  ss.toast('Triggery nainstalovány' + (extra.length ? ' (' + extra.join(', ') + ')' : '') + '.' +
    (cfg.fioToken ? '' : ' Bez FIO_TOKEN se platby nepárují.'), 'Proplácení');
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
      // Platba kartou se neproplácí, takže nemá variabilní symbol.
      var typ = requestType(namedValue(nv, OTAZKY.zpusobUhrady));
      sheet.getRange(row, cols['ID']).setValue(id);
      if (typ === TYPY.PROPLACENI) sheet.getRange(row, cols['VS']).setValue(idToVs(id));
      sheet.getRange(row, cols['Stav']).setValue(STAVY.PODANO);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    var req = {
      id: id,
      typ: typ,
      vs: typ === TYPY.PROPLACENI ? idToVs(id) : '',
      jmeno: namedValue(nv, OTAZKY.jmeno),
      email: namedValue(nv, OTAZKY.email),
      ucet: namedValue(nv, OTAZKY.ucet),
      castka: parseAmount(namedValue(nv, OTAZKY.castka)),
      oddil: namedValue(nv, OTAZKY.oddil),
      ucel: namedValue(nv, OTAZKY.ucel),
      doklady: namedValue(nv, OTAZKY.doklady),
      skeny: extractDriveIds(namedValue(nv, OTAZKY.skeny)),
      karta: namedValue(nv, OTAZKY.karta),
      rowUrl: rowUrl(sheet, row)
    };
    req.karty = typ === TYPY.KARTA ? readCards(cfg) : null;
    req.pocetSkenu = req.skeny.length;
    req.varovani = computeWarnings(req);

    if (cfg.renameAttachments) renameAttachments(req);

    // Jedna zpráva se vším (souhrn, doklady, varování, tlačítka). Vlákno slouží
    // jen pro změny stavu a QR platbu.
    var main = buildRequestBlocks(req, STAVY.PODANO, '');
    var ts = slackPost(cfg, main.text, null, main.blocks);
    sheet.getRange(row, cols['Slack ts']).setValue("'" + ts);

    if (cfg.sendConfirmationEmail && req.email) sendConfirmationEmail(req);
  } catch (err) {
    notifyAdmin(cfg, 'Chyba při zpracování žádosti ' + (id || 'řádek ' + row), err);
  }
}

/** Přejmenuje přílohy na <ID>_<jméno>_<účel>[_KARTA]_<částka>Kc_NN.ext. Chyby jen loguje. */
function renameAttachments(req) {
  req.skeny.forEach(function (fileId, i) {
    try {
      var f = DriveApp.getFileById(fileId);
      f.setName(attachmentName(req.id, req.jmeno, req.oddil, req.castka, i, f.getName(),
        req.typ === TYPY.KARTA ? 'KARTA' : ''));
    } catch (err) {
      Logger.log('Přejmenování přílohy ' + fileId + ' selhalo: ' + err);
    }
  });
}

function sendConfirmationEmail(req) {
  if (req.typ === TYPY.KARTA) {
    MailApp.sendEmail({
      to: req.email,
      subject: 'Doklad ' + req.id + ' k platbě kartou přijat',
      body: 'Ahoj,\n\ndíky, dostali jsme doklad k platbě střediskovou kartou. ' +
        'Nic se ti proplácet nebude.\n\n' +
        'Číslo dokladu: ' + req.id + '\n' +
        (req.karta ? 'Karta: ' + req.karta + '\n' : '') +
        'Částka: ' + (isNaN(req.castka) ? '(neuvedena)' : formatCzk(req.castka)) + '\n' +
        'Oddíl: ' + (req.oddil || '-') + '\n' +
        (req.ucel ? 'Účel: ' + req.ucel + '\n' : '') +
        'Počet příloh: ' + req.pocetSkenu + '\n\n' +
        'Kdyby s dokladem něco nebylo v pořádku, ozveme se ti.\n\n' +
        'Účetní tým'
    });
    return;
  }
  MailApp.sendEmail({
    to: req.email,
    subject: 'Žádost o proplacení ' + req.id + ' přijata',
    body: 'Ahoj,\n\npřijali jsme tvou žádost o proplacení.\n\n' +
      'Číslo žádosti: ' + req.id + '\n' +
      'Částka: ' + (isNaN(req.castka) ? '(neuvedena)' : formatCzk(req.castka)) + '\n' +
      'Oddíl: ' + (req.oddil || '-') + '\n' +
      (req.ucel ? 'Účel: ' + req.ucel + '\n' : '') +
      'Počet příloh: ' + req.pocetSkenu + '\n\n' +
      'Až bude žádost schválena a proplacena, dáme ti vědět e-mailem. ' +
      'Platba přijde s variabilním symbolem ' + idToVs(req.id) + '.\n\n' +
      'Účetní tým'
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
    if (stav === STAVY.SCHVALENO || stav === STAVY.PRIJATO) {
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
    ikony[STAVY.PRIJATO] = '👌';
    var platit = stav === STAVY.SCHVALENO && req.typ === TYPY.PROPLACENI;
    slackPost(cfg, (ikony[stav] || 'ℹ️') + ' *' + slackEscape(stav) + '* · ' + slackEscape(info) +
      (platit && !cfg.slackPostQr
        ? '\n💳 K proplacení: v tabulce menu *Proplácení → QR platby* (platit s VS ' + slackEscape(req.vs) + ')'
        : ''),
      req.slackTs);
    if (platit && cfg.slackPostQr) {
      try {
        postQrToSlack(cfg, req);
      } catch (err) {
        Logger.log('QR do Slacku selhal (' + req.id + '): ' + err);
        slackPost(cfg, '⚠️ QR platbu se nepodařilo nahrát (' + slackEscape(String(err.message || err)) +
          '). Najdeš ji v tabulce: *Proplácení → QR platby*.', req.slackTs);
      }
    }
  }

  // Účetní košilka (PDF) po schválení proplacení – Disk, Slack vlákno, KOSILKA_EMAIL. Chyby řeší sama.
  if (cfg.kosilka && coverSheetDue(stav, req.typ)) issueCoverSheet(cfg, sheet, row, req);

  // U platby kartou žadatele zajímá jen to, že má doklad doplnit (nebo že ho hospodář neuznal).
  var karta = req.typ === TYPY.KARTA;
  var notifikovat = karta
    ? [STAVY.VRACENO, STAVY.ZAMITNUTO]
    : [STAVY.SCHVALENO, STAVY.VRACENO, STAVY.ZAMITNUTO, STAVY.PROPLACENO];
  if (cfg.sendConfirmationEmail && req.email && notifikovat.indexOf(stav) !== -1) {
    var duvod = req.poznamka
      ? '\nPoznámka hospodáře: ' + req.poznamka + '\n'
      : ([STAVY.VRACENO, STAVY.ZAMITNUTO].indexOf(stav) !== -1
        ? '\nDůvod ti sdělí ' + (kdo || 'hospodář') + '.\n' : '');
    var castka = isNaN(req.castka) ? '' : ' (' + formatCzk(req.castka) + ')';
    MailApp.sendEmail({
      to: req.email,
      subject: (karta ? 'Doklad ' + req.id + ' k platbě kartou: ' : 'Žádost o proplacení ' + req.id + ': ') + stav,
      body: 'Ahoj,\n\n' +
        (karta ? 'tvůj doklad k platbě střediskovou kartou ' : 'tvoje žádost o proplacení ') + req.id +
        castka + ' má nový stav: ' + stav + '.\n' + duvod +
        (stav === STAVY.VRACENO
          ? (karta ? '\nProsím doplň ho a pošli znovu přes formulář.\n' : '\nProsím doplň žádost a pošli ji znovu.\n')
          : '') +
        '\nÚčetní tým'
    });
  }
}

/**
 * Po kliknutí na „OZ/FP založeno“: překreslí zprávu (bez tlačítka, s poznámkou
 * kdo a kdy) a napíše do vlákna. Stav se nemění, žadateli se nepíše.
 */
function onOzfpCreated(cfg, sheet, row, kdo) {
  var req = readRequest(sheet, row);
  if (!req.slackTs || !cfg.slackToken) return;
  var main = buildRequestBlocks(req, req.stav || STAVY.PODANO, stateInfoFromRequest(req));
  try {
    slackUpdate(cfg, req.slackTs, main.text, main.blocks);
  } catch (err) {
    Logger.log('Úprava Slack zprávy ' + req.id + ' selhala: ' + err);
  }
  slackPost(cfg, '🧾 *OZ/FP založeno* v ESO · ' + slackEscape(whoAndWhen(kdo, req.ozfpDne)), req.slackTs);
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
