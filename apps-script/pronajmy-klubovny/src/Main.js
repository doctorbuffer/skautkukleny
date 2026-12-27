/**
 * Pronájmy klubovny: formulář správce → výpočet ceny → zpráva do Slacku
 * s tlačítky Faktura vystavena a Faktura odeslána. Skript je vázaný na tabulku „Pronájmy klubovny“.
 * Postup nasazení je v README.md této složky.
 */

var HANDLERY = ['onFormSubmit', 'catchUpRentals', 'refreshReservationChoices', 'weeklyReminder'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Pronájmy')
    .addItem('Obnovit seznam rezervací ve formuláři', 'refreshReservationChoicesUi')
    .addItem('Doposlat chybějící zprávy do Slacku', 'catchUpRentals')
    .addItem('Poslat připomínku nevystavených faktur', 'weeklyReminder')
    .addSeparator()
    .addItem('Nastavit (setup)', 'setup')
    .addToUi();
}

/**
 * Založí list Ceník, formulář správce s listem Pronájmy, naplní seznam
 * rezervací a nainstaluje triggery. Lze spouštět opakovaně: formulář
 * se zakládá jen jednou (pak je jeho ID ve vlastnosti FORM_ID).
 */
function setup() {
  var cfg = getConfig();
  requireConfig(cfg, ['reservationsSheetId']);
  var ss = SpreadsheetApp.getActive();
  // Tabulka založená přes clasp má pásmo UTC a data by se zapisovala o den dřív.
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone());
  loadReservations(cfg); // ověří přístup k rezervační tabulce a její sloupce
  ensureCenik_(ss);
  var form = cfg.formId ? FormApp.openById(cfg.formId) : createForm_(ss);
  var sheet = getPronajmySheet();
  formatSheet_(sheet, ensureColumns(sheet));
  var pocet = refreshReservationChoices();
  installTriggers();
  var msg = 'Hotovo. Formulář pro správce: ' + form.getPublishedUrl() +
    ' (úpravy: ' + form.getEditUrl() + '). Rezervací v nabídce: ' + pocet + '.';
  Logger.log(msg);
  ss.toast(msg, 'Pronájmy', 15);
  return msg;
}

function createForm_(ss) {
  var form = FormApp.create('Pronájem klubovny – odečet po pronájmu');
  form.setDescription('Vyplňuje správce klubovny po skončení pronájmu. Z odpovědi skript ' +
    'spočítá cenu a pošle hospodáři zprávu k vystavení faktury.');
  form.setConfirmationMessage('Díky, záznam je uložený a hospodář dostane zprávu ve Slacku.');
  form.addListItem().setTitle(OTAZKY.rezervace)
    .setHelpText('Schválené rezervace s odjezdem za posledních ' + OKNO_DNI_ZPET + ' dní až příštích ' +
      OKNO_DNI_DOPREDU + ' dní, které ještě nemají záznam. Seznam se obnovuje každou noc.')
    .setChoiceValues([BEZ_REZERVACE])
    .setRequired(true);
  var cislo = function (title, help) {
    var v = FormApp.createTextValidation().setHelpText('Zadej číslo (desetinná místa oddělená tečkou).')
      .requireNumberGreaterThanOrEqualTo(0).build();
    form.addTextItem().setTitle(title).setHelpText(help).setValidation(v).setRequired(true);
  };
  cislo(OTAZKY.vt1Zacatek, 'Stav při předání klubovny nájemci, kWh.');
  cislo(OTAZKY.vt1Konec, 'Stav po skončení pronájmu, kWh.');
  cislo(OTAZKY.nt2Zacatek, 'Stav při předání klubovny nájemci, kWh.');
  cislo(OTAZKY.nt2Konec, 'Stav po skončení pronájmu, kWh.');
  cislo(OTAZKY.osobonoci, 'Počet osob × počet nocí.');
  form.addDateItem().setTitle(OTAZKY.prijezd)
    .setHelpText('Vyplň jen, když se lišil od rezervace. U pronájmu bez rezervace povinné.');
  form.addDateItem().setTitle(OTAZKY.odjezd)
    .setHelpText('Vyplň jen, když se lišil od rezervace. U pronájmu bez rezervace povinné.');
  form.addParagraphTextItem().setTitle(OTAZKY.poznamka);

  var predtim = ss.getSheets().map(function (s) { return s.getSheetId(); });
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  SpreadsheetApp.flush();
  var novy = ss.getSheets().filter(function (s) {
    return predtim.indexOf(s.getSheetId()) === -1 && s.getFormUrl();
  })[0];
  if (!novy) throw new Error('Nenašel jsem list s odpověďmi nového formuláře.');
  novy.setName(LIST_PRONAJMY);
  PropertiesService.getScriptProperties().setProperty('FORM_ID', form.getId());
  return form;
}

function ensureCenik_(ss) {
  if (ss.getSheetByName(LIST_CENIK)) return;
  var sheet = ss.insertSheet(LIST_CENIK);
  sheet.getRange(1, 1, 2, 4).setValues([
    ['Platí od', 'VT1 Kč/kWh', 'NT2 Kč/kWh', 'Osobonoc Kč'],
    [new Date(2000, 0, 1), 8, 6, 65]
  ]);
  sheet.getRange(1, 1, 1, 4).setFontWeight('bold');
  sheet.getRange('A2:A').setNumberFormat('d. m. yyyy');
  sheet.getRange('A2').setNote('Uprav datum, od kdy sazby platí. Nové sazby přidej jako nový řádek, ' +
    'starý nech: platí pro pronájmy s dřívějším příjezdem.');
  sheet.setFrozenRows(1);
}

function formatSheet_(sheet, cols) {
  var rows = sheet.getMaxRows() - 1;
  ['Příjezd', 'Odjezd', 'Faktura vystavena dne', 'Faktura odeslána dne'].forEach(function (name) {
    sheet.getRange(2, cols[name], rows, 1).setNumberFormat('d. m. yyyy');
  });
  sheet.getRange(2, cols['Cena (Kč)'], rows, 1).setNumberFormat('#,##0.00');
  sheet.setFrozenRows(1);
}

function installTriggers() {
  var ss = SpreadsheetApp.getActive();
  var cfg = getConfig();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (HANDLERY.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('catchUpRentals').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('refreshReservationChoices').timeBased().everyDays(1).atHour(2).create();
  if (cfg.reminder) {
    ScriptApp.newTrigger('weeklyReminder').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
  }
}

/** Trigger „Při odeslání formuláře“ (instalovatelný, na tabulce). */
function onFormSubmit(e) {
  var cfg = getConfig();
  var sheet = e && e.range ? e.range.getSheet() : getPronajmySheet();
  if (sheet.getName() !== LIST_PRONAJMY) return;
  var row = e && e.range ? e.range.getRow() : sheet.getLastRow();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    processRow(cfg, sheet, row, {});
  } catch (err) {
    recordError_(sheet, row, err);
    notifyAdmin(cfg, 'Chyba při zpracování pronájmu (řádek ' + row + ')', err);
  } finally {
    lock.releaseLock();
  }
  try {
    refreshReservationChoices();
  } catch (err) {
    notifyAdmin(cfg, 'Obnova seznamu rezervací ve formuláři selhala', err);
  }
}

/**
 * Dopočítá řádek a pošle zprávu do Slacku. Řádek, který už má Slack ts,
 * přeskočí, takže je bezpečné volat opakovaně. Volat pod zámkem.
 * cache: {reservations, rates} pro více řádků za sebou.
 */
function processRow(cfg, sheet, row, cache) {
  requireConfig(cfg, ['slackToken', 'slackChannelId']);
  var cols = ensureColumns(sheet);
  if (!sheet.getRange(row, 1).getValue() || sheet.getRange(row, cols['Slack ts']).getValue()) return false;
  if (!cache.reservations) cache.reservations = loadReservations(cfg);
  if (!cache.rates) cache.rates = loadRates();

  var otherRows = [];
  columnValues(sheet, cols['Request #']).forEach(function (id, i) {
    if (id !== '' && i + 2 !== row) otherRows.push({ row: i + 2, requestId: String(id) });
  });
  var rec = buildRecord({
    answers: readAnswers(sheet, row, cols),
    reservations: cache.reservations,
    rates: cache.rates,
    otherRows: otherRows
  });
  var values = recordToColumns(rec);
  Object.keys(values).forEach(function (name) {
    sheet.getRange(row, cols[name]).setValue(safeCell_(values[name]));
  });
  SpreadsheetApp.flush();

  var msg = buildSlackMessage(rec, rowUrl(sheet, row), cfg.slackMention);
  var ts = slackPost(cfg, msg.text, msg.blocks);
  // Apostrof: ts musí zůstat textem, jako číslo by ztratil přesnost.
  sheet.getRange(row, cols['Slack ts']).setValue("'" + ts);
  sheet.getRange(row, cols['Chyba']).setValue('');
  SpreadsheetApp.flush();
  return true;
}

/** Text z cizí tabulky nesmí v buňce začít jako vzorec. */
function safeCell_(v) {
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}

/** Zapíše chybu do sloupce Chyba. Vrací true, když je chyba nová (jiná než minule). */
function recordError_(sheet, row, err) {
  try {
    var cols = ensureColumns(sheet);
    var text = String(err && err.message ? err.message : err);
    var cell = sheet.getRange(row, cols['Chyba']);
    if (String(cell.getValue()) === text) return false;
    cell.setValue(safeCell_(text));
    return true;
  } catch (e2) {
    return true;
  }
}

/** Každou hodinu: pošle zprávy, které se po odeslání formuláře nepodařilo poslat. */
function catchUpRentals() {
  var cfg = getConfig();
  var sheet = getPronajmySheet();
  var cols = ensureColumns(sheet);
  var stamps = columnValues(sheet, 1);
  var tss = columnValues(sheet, cols['Slack ts']);
  var cache = {};
  var nove = [];
  var odeslano = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    for (var i = 0; i < stamps.length; i++) {
      if (!stamps[i] || tss[i]) continue;
      var row = i + 2;
      try {
        if (processRow(cfg, sheet, row, cache)) odeslano++;
      } catch (err) {
        if (recordError_(sheet, row, err)) nove.push('řádek ' + row + ': ' + (err.message || err));
      }
    }
  } finally {
    lock.releaseLock();
  }
  if (nove.length) notifyAdmin(cfg, 'Doposlání zpráv o pronájmech selhalo', nove.join('\n'));
  return odeslano;
}

/**
 * Naplní otázku Rezervace ve formuláři správce schválenými rezervacemi.
 * Vrací počet nabízených rezervací (bez volby „Bez rezervace“).
 */
function refreshReservationChoices() {
  var cfg = getConfig();
  requireConfig(cfg, ['formId']);
  var form = FormApp.openById(cfg.formId);
  var items = form.getItems(FormApp.ItemType.LIST).filter(function (it) {
    return it.getTitle() === OTAZKY.rezervace;
  });
  if (!items.length) throw new Error('Ve formuláři chybí otázka „' + OTAZKY.rezervace + '“.');
  var sheet = getPronajmySheet();
  var cols = ensureColumns(sheet);
  var used = columnValues(sheet, cols['Request #']).filter(function (v) { return v !== ''; }).map(String);
  var choices = reservationChoices(loadReservations(cfg), new Date(), used);
  items[0].asListItem().setChoiceValues(choices);
  return choices.length - 1;
}

function refreshReservationChoicesUi() {
  var n = refreshReservationChoices();
  SpreadsheetApp.getActive().toast('Rezervací v nabídce: ' + n + '.', 'Pronájmy');
}

/** Pondělí 8–9 h: pronájmy bez vystavené faktury a záznamy, ke kterým neodešla zpráva. */
function weeklyReminder() {
  var cfg = getConfig();
  if (!cfg.reminder) return null;
  var sheet = getPronajmySheet();
  var cols = ensureColumns(sheet);
  var last = sheet.getLastRow();
  if (last < 2) return null;
  var data = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var dnes = new Date();
  var items = [];
  var chyby = 0;
  data.forEach(function (r, i) {
    var odeslano = toDate(r[0]);
    if (!odeslano) return;
    var get = function (name) { return r[cols[name] - 1]; };
    if (!get('Slack ts')) { chyby++; return; }
    if (get('Faktura vystavena dne')) return;
    var dni = daysBetween(odeslano, dnes);
    if (dni < cfg.reminderDays) return;
    items.push({
      akce: get('Akce'), termin: formatTerm(toDate(get('Příjezd')), toDate(get('Odjezd'))),
      cena: get('Cena (Kč)'), dni: dni, url: rowUrl(sheet, i + 2)
    });
  });
  var text = buildReminder(items, chyby, cfg.reminderDays);
  if (text) slackPost(cfg, text);
  return text;
}

function notifyAdmin(cfg, subject, err) {
  var msg = subject + ': ' + (err && err.stack ? err.stack : err);
  Logger.log(msg);
  console.error(msg);
  if (cfg.adminEmail) {
    try {
      MailApp.sendEmail(cfg.adminEmail, '[Pronájmy klubovny] ' + subject, msg);
    } catch (mailErr) {
      console.error('Nelze poslat upozornění: ' + mailErr);
    }
  }
}
