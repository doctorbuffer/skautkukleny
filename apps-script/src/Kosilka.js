/**
 * Účetní košilka: PDF průvodka účetního dokladu. Jen pro proplacení a až ve
 * stavu Proplaceno (spárování z Fio, tlačítko ve Slacku, ruční změna), aby
 * byla vyplněná celá a hospodář ji jen podepsal. Ručně z menu pro vybraný řádek. Uloží se na Disk (vedle skenů, nebo do
 * KOSILKA_FOLDER_ID), odkaz se zapíše do sloupce „Košilka“, PDF jde do Slack
 * vlákna žádosti a volitelně e-mailem na KOSILKA_EMAIL.
 * Obsah viz buildCoverSheetHtml v Lib.js (bez čísla účtu a e-mailu žadatele).
 */

/** Má se po této změně stavu vystavit košilka? */
function coverSheetDue(stav, typ) {
  return stav === STAVY.PROPLACENO && typ === TYPY.PROPLACENI;
}

/**
 * Vytvoří PDF, uloží ho na Disk a zapíše odkaz do sloupce „Košilka“.
 * Předchozí košilku stejné žádosti přesune do koše (jde obnovit).
 * Vrací {blob, url, name}.
 */
function createCoverSheet(cfg, sheet, row, req) {
  var prilohy = req.skeny.map(function (id) {
    try { return DriveApp.getFileById(id).getName(); } catch (err) { return id; }
  });
  var html = buildCoverSheetHtml(req, {
    organizace: cfg.organizace,
    logoBase64: typeof LOGO_PNG_BASE64 !== 'undefined' ? LOGO_PNG_BASE64 : '',
    vystaveno: Utilities.formatDate(new Date(), 'Europe/Prague', 'yyyy-MM-dd'),
    prilohy: prilohy
  });
  var name = coverSheetName(req);
  var pdf = Utilities.newBlob(html, 'text/html', name.replace(/\.pdf$/, '.html'))
    .getAs('application/pdf').setName(name);

  var folder = coverSheetFolder(cfg, req);
  var file = folder ? folder.createFile(pdf) : DriveApp.createFile(pdf);

  // getUrl() vrací tvar …/file/d/<id>/view.
  var stara = (/\/d\/([A-Za-z0-9_-]{10,})/.exec(req.kosilka) || []).slice(1);
  stara.forEach(function (id) {
    try { DriveApp.getFileById(id).setTrashed(true); } catch (err) { /* už neexistuje */ }
  });
  var cols = ensureAdminColumns(sheet);
  sheet.getRange(row, cols['Košilka']).setValue(file.getUrl());
  return { blob: pdf, url: file.getUrl(), name: name };
}

/** Složka pro košilky: KOSILKA_FOLDER_ID, jinak složka prvního skenu, jinak kořen Disku (null). */
function coverSheetFolder(cfg, req) {
  if (cfg.kosilkaFolderId) return DriveApp.getFolderById(cfg.kosilkaFolderId);
  if (req.skeny.length) {
    try {
      var parents = DriveApp.getFileById(req.skeny[0]).getParents();
      if (parents.hasNext()) return parents.next();
    } catch (err) {
      Logger.log('Složku skenu ' + req.skeny[0] + ' nejde zjistit: ' + err);
    }
  }
  return null;
}

/**
 * Po změně stavu: vystaví košilku a rozešle ji (Slack vlákno, KOSILKA_EMAIL).
 * Chyby nezastaví zbytek zpracování, jen dají vědět do vlákna a správci.
 */
function issueCoverSheet(cfg, sheet, row, req) {
  var k;
  try {
    k = createCoverSheet(cfg, sheet, row, req);
  } catch (err) {
    notifyAdmin(cfg, 'Účetní košilku ' + req.id + ' se nepodařilo vytvořit', err);
    if (req.slackTs && cfg.slackToken) {
      try {
        slackPost(cfg, '⚠️ Účetní košilku se nepodařilo vytvořit. V tabulce ji vystavíš přes ' +
          '*Proplácení → Účetní košilka (vybraný řádek)*.', req.slackTs);
      } catch (e2) { Logger.log(e2); }
    }
    return null;
  }
  if (req.slackTs && cfg.slackToken) {
    try {
      slackUploadToThread(cfg, k.blob, 'Účetní košilka ' + req.id, req.slackTs,
        '📄 Účetní košilka ' + req.id + ' – vytiskni, podepiš, přilož originál dokladu a odevzdej k zaúčtování. ' +
        '<' + k.url + '|Na Disku>');
    } catch (err) {
      Logger.log('Košilka do Slacku selhala (' + req.id + '): ' + err);
      try {
        slackPost(cfg, '📄 Účetní košilka ' + req.id + ' je <' + k.url + '|na Disku> ' +
          '(nahrání do Slacku selhalo).', req.slackTs);
      } catch (e2) { Logger.log(e2); }
    }
  }
  if (cfg.kosilkaEmails.length) {
    try {
      MailApp.sendEmail({
        to: cfg.kosilkaEmails.join(','),
        subject: 'Účetní košilka ' + req.id + ' – ' + req.jmeno +
          (isNaN(req.castka) ? '' : ', ' + formatCzk(req.castka)),
        body: 'V příloze je účetní košilka k proplacenému dokladu ' + req.id + '.\n' +
          'Na Disku: ' + k.url + '\nŘádek v tabulce: ' + req.rowUrl + '\n',
        attachments: [k.blob]
      });
    } catch (err) {
      notifyAdmin(cfg, 'Košilku ' + req.id + ' se nepodařilo poslat e-mailem', err);
    }
  }
  return k;
}

/** Menu → Účetní košilka (vybraný řádek): vystaví (znovu) košilku pro aktivní řádek. */
function coverSheetForActiveRow() {
  var cfg = getConfig();
  var ui = SpreadsheetApp.getUi();
  var sheet = SpreadsheetApp.getActiveSheet();
  if (sheet.getName() !== cfg.responsesSheetName) {
    ui.alert('Vyber řádek žádosti v listu „' + cfg.responsesSheetName + '“.');
    return;
  }
  var row = sheet.getActiveRange().getRow();
  var req = row >= 2 ? readRequest(sheet, row) : null;
  if (!req || !req.id) {
    ui.alert('Na vybraném řádku není žádost s ID.');
    return;
  }
  if (req.typ !== TYPY.PROPLACENI) {
    ui.alert('Košilka se vystavuje jen k proplacení, ne k platbě kartou.');
    return;
  }
  if ([STAVY.PROPLACENO, STAVY.ZAUCTOVANO].indexOf(req.stav) === -1) {
    ui.alert('Košilka se vystavuje až po proplacení (žádost ' + req.id + ' je ve stavu „' +
      (req.stav || '-') + '“).');
    return;
  }
  var k = issueCoverSheet(cfg, sheet, row, req);
  if (k) SpreadsheetApp.getActive().toast('Košilka ' + req.id + ' je na Disku a ve Slacku.', 'Proplácení');
}
