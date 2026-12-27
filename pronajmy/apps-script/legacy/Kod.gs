/**
 * Pronájem klubovny → Slack (podklad pro fakturaci)
 *
 * Apps Script „Nový pronájem“, vázaný na tabulku „Cena pronájmu“.
 * Formulář zapisuje do listu „Odpovědi formuláře 1“, list „calc“ z něj
 * ARRAYFORMULOU přebírá data a ve sloupci N počítá cenu.
 *
 * Co skript dělá: každý řádek listu calc, který má cenu (N) a ve sloupci Z
 * nemá „SENT“, pošle do Slacku a do Z zapíše „SENT“.
 *
 * Spouští ho:
 *  - trigger „Z tabulky – Při odesílání formuláře“ (hned po odeslání),
 *  - záložně časový trigger jednou za hodinu (když Slack zrovna nefunguje).
 * Trigger „Při úpravě“ už není potřeba, setup() ho smaže.
 *
 * Nastavení (jednou):
 *  1. Nastavení projektu → Vlastnosti skriptu:
 *       SLACK_WEBHOOK_URL = https://hooks.slack.com/services/…   ← NIKDY ne do kódu
 *       CALENDAR_URL      = odkaz na kalendář klubovny (volitelné)
 *  2. Spustit ručně funkci setup() a potvrdit oprávnění.
 */

const CONFIG = {
  SHEET_NAME: 'calc',
  FIRST_DATA_ROW: 3,      // řádek 1 = sazby, řádek 2 = záhlaví
  // Řádky 3–13 jsou testy a pronájmy z doby před skriptem (bez SENT). Nikdy je neposílat.
  FIRST_SEND_ROW: 14,
  LAST_DATA_COLUMN: 14,   // A–N
  STATUS_COLUMN: 26,      // Z
  SENT: 'SENT',
  FALLBACK_HOURS: 1,
};

// Sloupce listu calc (index od 0).
const COL = {
  TIMESTAMP: 0,   // A Časová značka
  ARRIVAL: 1,     // B Datum příjezdu
  DEPARTURE: 2,   // C Datum odjezdu
  VT1_START: 3,   // D Počáteční VT1
  NT2_START: 4,   // E Počáteční NT2
  VT1_END: 5,     // F Koncový VT1
  NT2_END: 6,     // G Koncový NT2
  PERSON_NIGHTS: 7, // H Počet osobonocí
  NOTE: 8,        // I Poznámka
  PRICE: 13,      // N cena celkem
};

const HANDLERS = ['respondToNewRow', 'sendPendingRentals'];

/** Jednorázové nastavení. Spustit ručně z editoru. */
function setup() {
  getWebhookUrl_(); // spadne hned, když chybí vlastnost skriptu

  // Smaže všechny triggery na funkce tohoto skriptu (i starý „Při úpravě“).
  ScriptApp.getProjectTriggers()
    .filter(t => HANDLERS.indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.newTrigger('respondToNewRow').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('sendPendingRentals').timeBased().everyHours(CONFIG.FALLBACK_HOURS).create();

  Logger.log('Triggery: ' + ScriptApp.getProjectTriggers()
    .map(t => t.getHandlerFunction() + ' / ' + t.getEventType()).join(', '));
}

/** Trigger „Při odesílání formuláře“. Jméno zůstává kvůli existujícímu triggeru. */
function respondToNewRow(e) {
  sendPendingRentals();
}

/** Pošle do Slacku všechny řádky s cenou a bez SENT. Lze spustit i ručně. */
function sendPendingRentals() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return; // běží jiná instance, dožene to příští běh

  try {
    SpreadsheetApp.flush(); // ať jsou vzorce v calc přepočítané po zápisu odpovědi
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = getSheet_(ss);
    const timezone = ss.getSpreadsheetTimeZone();
    const lastRow = getLastDataRow_(sheet);
    if (lastRow < CONFIG.FIRST_DATA_ROW) return;

    const count = lastRow - CONFIG.FIRST_DATA_ROW + 1;
    const rows = sheet.getRange(CONFIG.FIRST_DATA_ROW, 1, count, CONFIG.LAST_DATA_COLUMN).getValues();
    const statuses = sheet.getRange(CONFIG.FIRST_DATA_ROW, CONFIG.STATUS_COLUMN, count, 1).getValues();
    const errors = [];

    rows.forEach((data, i) => {
      const rowNumber = CONFIG.FIRST_DATA_ROW + i;
      if (rowNumber < CONFIG.FIRST_SEND_ROW) return;
      if (!data[COL.TIMESTAMP] || statuses[i][0]) return; // prázdný řádek nebo už vyřízený
      if (!data[COL.PRICE]) {
        Logger.log('Řádek ' + rowNumber + ' přeskočen: chybí cena ve sloupci N.');
        return;
      }
      try {
        sendToSlack_(buildMessage_(data, timezone));
        sheet.getRange(rowNumber, CONFIG.STATUS_COLUMN).setValue(CONFIG.SENT);
        SpreadsheetApp.flush();
        Logger.log('Odesláno do Slacku: řádek ' + rowNumber);
      } catch (err) {
        errors.push('Řádek ' + rowNumber + ': ' + err.message);
      }
    });

    // Vyhozená chyba = běh „Selhalo“ v Spuštění a Google pošle vlastníkovi triggeru e-mail.
    if (errors.length) throw new Error(errors.join('\n'));
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------

function buildMessage_(data, timezone) {
  const fmt = v => (v instanceof Date) ? Utilities.formatDate(v, timezone, 'dd.MM.yyyy') : String(v);
  const lines = [
    '*💸 <!channel>, je třeba vystavit fakturu pro pronájem!*',
    '',
    '*Termín:* ' + fmt(data[COL.ARRIVAL]) + ' – ' + fmt(data[COL.DEPARTURE]),
    '*Částka:* ' + data[COL.PRICE] + ' Kč',
    '*Poznámka:* ' + (data[COL.NOTE] || '-'),
  ];

  const warnings = checkRow_(data);
  if (warnings.length) lines.push('', '⚠️ *Zkontrolovat před fakturací:* ' + warnings.join('; '));

  const calendarUrl = PropertiesService.getScriptProperties().getProperty('CALENDAR_URL');
  if (calendarUrl) lines.push('', calendarUrl);
  return { text: lines.join('\n') };
}

/** Zjevné chyby v odpovědi (překlep v datu nebo ve stavu elektroměru). */
function checkRow_(data) {
  const w = [];
  const a = data[COL.ARRIVAL], d = data[COL.DEPARTURE];
  if (a instanceof Date && d instanceof Date) {
    if (d < a) w.push('odjezd je před příjezdem');
    else if ((d - a) / 86400000 > 14) w.push('pronájem delší než 14 dní');
  }
  if (Number(data[COL.VT1_END]) < Number(data[COL.VT1_START])) w.push('koncový VT1 je menší než počáteční');
  if (Number(data[COL.NT2_END]) < Number(data[COL.NT2_START])) w.push('koncový NT2 je menší než počáteční');
  if (Number(data[COL.PRICE]) <= 0) w.push('cena není kladná');
  return w;
}

function sendToSlack_(payload) {
  const response = UrlFetchApp.fetch(getWebhookUrl_(), {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) {
    throw new Error('Slack HTTP ' + response.getResponseCode() + ': ' + response.getContentText());
  }
}

function getWebhookUrl_() {
  const url = PropertiesService.getScriptProperties().getProperty('SLACK_WEBHOOK_URL');
  if (!url) throw new Error('Chybí vlastnost skriptu SLACK_WEBHOOK_URL (Nastavení projektu → Vlastnosti skriptu).');
  return url;
}

function getSheet_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) throw new Error('List "' + CONFIG.SHEET_NAME + '" neexistuje.');
  return sheet;
}

/** Poslední řádek s časovou značkou ve sloupci A (vzorce v J–N jsou předvyplněné níž). */
function getLastDataRow_(sheet) {
  const values = sheet.getRange('A1:A' + sheet.getMaxRows()).getValues();
  let lastRow = values.length;
  while (lastRow > 0 && (values[lastRow - 1][0] === '' || values[lastRow - 1][0] === null)) lastRow--;
  return lastRow;
}
