/**
 * Pronájmy klubovny → Slack (podklad pro fakturaci)
 *
 * Skript musí být VÁZANÝ NA TABULKU s odpověďmi (Rozšíření → Apps Script),
 * ne na formulář.
 *
 * Jak to funguje:
 *  - Každý řádek tabulky, který ještě nemá vyplněný sloupec STATUS_HEADER,
 *    se pošle do Slacku a do sloupce se zapíše `ts` zprávy (= "odesláno").
 *  - Spouští se dvěma triggery: při odeslání formuláře a záložně každých
 *    10 minut. Díky stavovému sloupci se nic nepošle dvakrát a nic se neztratí,
 *    ani když jeden běh selže.
 *
 * Nastavení (jednou):
 *  1. Projekt → Nastavení projektu → Vlastnosti skriptu:
 *       SLACK_BOT_TOKEN   = token bota (xoxb-…)   ← NIKDY ne do kódu
 *       SLACK_CHANNEL_ID  = ID kanálu (C…)
 *       ALERT_EMAIL       = kam poslat upozornění na chybu (volitelné)
 *  2. Upravte CONFIG níže podle skutečných záhlaví sloupců.
 *  3. Smažte staré triggery v sekci Triggery (hlavně "Při úpravě"/"On edit").
 *  4. Spusťte ručně funkci `setup` a potvrďte oprávnění.
 *  5. Odešlete testovací odpověď formuláře a ověřte zprávu ve Slacku.
 */

const CONFIG = {
  // Název listu, kam formulář zapisuje odpovědi (viz Formulář → Odpovědi → propojená tabulka).
  SHEET_NAME: 'Odpovědi formuláře 1', // TODO: ověřit

  // Sloupec, do kterého skript zapisuje ts Slack zprávy. Vytvoří se sám.
  STATUS_HEADER: 'Slack ts',

  // Hlavní zpráva: šablona, {Záhlaví sloupce} se nahradí hodnotou z řádku.
  // TODO: přepsat podle skutečných záhlaví formuláře.
  SUMMARY_TEMPLATE:
    ':house: *Pronájem klubovny* – {Jméno / organizace}\n' +
    '{Datum pronájmu} {Čas od}–{Čas do}',

  // Sloupce, které se NEposílají do vlákna (osobní údaje, interní sloupce).
  // Fakturační údaje (adresa, IČ, e-mail) patří do tabulky, ne do Slacku.
  EXCLUDE_FROM_THREAD: ['E-mailová adresa', 'Telefon', 'Adresa', 'Slack ts'],

  TIMEZONE: 'Europe/Prague',
  PENDING_INTERVAL_MINUTES: 10,
};

const HANDLERS = ['handleFormSubmit', 'processPending'];

/** Jednorázové nastavení: vytvoří triggery a stavový sloupec. Spustit ručně. */
function setup() {
  const ss = SpreadsheetApp.getActive();

  // Odstraní jen triggery tohoto skriptu na naše handlery (aby nevznikaly duplicity).
  ScriptApp.getProjectTriggers()
    .filter(t => HANDLERS.indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger('handleFormSubmit').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('processPending').timeBased()
    .everyMinutes(CONFIG.PENDING_INTERVAL_MINUTES).create();

  ensureStatusColumn_(getSheet_());
  getSecrets_(); // ověří, že jsou vyplněné vlastnosti skriptu
  Logger.log('Hotovo. Triggery: ' + ScriptApp.getProjectTriggers()
    .map(t => t.getHandlerFunction() + '/' + t.getEventType()).join(', '));
}

/** Trigger "Při odeslání formuláře". Event object nepotřebuje – zpracuje vše neodeslané. */
function handleFormSubmit(e) {
  processPending();
}

/** Odešle do Slacku všechny řádky bez vyplněného STATUS_HEADER. Lze spustit i ručně. */
function processPending() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return; // běží jiná instance, dožene to příště

  try {
    const sheet = getSheet_();
    const statusCol = ensureStatusColumn_(sheet);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return;

    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
    const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
    const secrets = getSecrets_();
    const errors = [];

    rows.forEach((values, i) => {
      const rowNumber = i + 2;
      const isEmptyRow = !values[0];          // sloupec A = časová značka
      const alreadySent = values[statusCol - 1];
      if (isEmptyRow || alreadySent) return;

      try {
        const record = toRecord_(headers, values);
        const ts = postToSlack_(secrets, sheet, rowNumber, record);
        sheet.getRange(rowNumber, statusCol).setValue(ts);
        SpreadsheetApp.flush();
      } catch (err) {
        errors.push('Řádek ' + rowNumber + ': ' + err.message);
      }
    });

    if (errors.length) notifyError_(errors);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------

function postToSlack_(secrets, sheet, rowNumber, record) {
  const summary = fillTemplate_(CONFIG.SUMMARY_TEMPLATE, record);
  const main = slackPost_(secrets, { channel: secrets.channel, text: summary });

  const lines = Object.keys(record)
    .filter(h => h && record[h] !== '' && CONFIG.EXCLUDE_FROM_THREAD.indexOf(h) === -1)
    .map(h => '*' + esc_(h) + ':* ' + esc_(record[h]));
  lines.push('', '<' + rowUrl_(sheet, rowNumber) + '|Otevřít řádek ' + rowNumber + ' v tabulce>');

  slackPost_(secrets, { channel: secrets.channel, thread_ts: main.ts, text: lines.join('\n') });
  return main.ts;
}

function slackPost_(secrets, payload) {
  const res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer ' + secrets.token },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  const data = JSON.parse(res.getContentText() || '{}');
  if (!data.ok) throw new Error('Slack: ' + (data.error || ('HTTP ' + res.getResponseCode())));
  return data;
}

function getSheet_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) throw new Error('List "' + CONFIG.SHEET_NAME + '" neexistuje – upravte CONFIG.SHEET_NAME.');
  return sheet;
}

/** Vrátí číslo sloupce STATUS_HEADER; když chybí, přidá ho na konec. */
function ensureStatusColumn_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const idx = headers.indexOf(CONFIG.STATUS_HEADER);
  if (idx !== -1) return idx + 1;
  sheet.getRange(1, lastCol + 1).setValue(CONFIG.STATUS_HEADER);
  return lastCol + 1;
}

function getSecrets_() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty('SLACK_BOT_TOKEN');
  const channel = p.getProperty('SLACK_CHANNEL_ID');
  if (!token || !channel) throw new Error('Chybí vlastnost skriptu SLACK_BOT_TOKEN nebo SLACK_CHANNEL_ID.');
  return { token: token, channel: channel, alertEmail: p.getProperty('ALERT_EMAIL') };
}

function toRecord_(headers, values) {
  const r = {};
  headers.forEach((h, i) => { if (h) r[h] = String(values[i]).trim(); });
  return r;
}

function fillTemplate_(tpl, record) {
  return tpl.replace(/\{([^}]+)\}/g, (_, key) => esc_(record[key] !== undefined ? record[key] : '?'));
}

function rowUrl_(sheet, rowNumber) {
  return sheet.getParent().getUrl() + '#gid=' + sheet.getSheetId() + '&range=A' + rowNumber;
}

/** Escapování pro Slack mrkdwn. */
function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Pošle e-mail o chybě, nejvýš jednou za hodinu (záložní trigger běží každých 10 min). */
function notifyError_(errors) {
  console.error(errors.join('\n'));
  const p = PropertiesService.getScriptProperties();
  const to = p.getProperty('ALERT_EMAIL');
  const last = Number(p.getProperty('LAST_ALERT_MS') || 0);
  if (!to || Date.now() - last < 60 * 60 * 1000) return;
  MailApp.sendEmail(to, 'Pronájmy klubovny: zprávu do Slacku se nepodařilo odeslat',
    errors.join('\n') + '\n\nSkript to bude zkoušet znovu každých ' +
    CONFIG.PENDING_INTERVAL_MINUTES + ' minut.\n' + SpreadsheetApp.getActive().getUrl());
  p.setProperty('LAST_ALERT_MS', String(Date.now()));
}
