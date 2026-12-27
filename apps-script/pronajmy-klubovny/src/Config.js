/**
 * Konfigurace z Vlastností skriptu (Nastavení projektu → Vlastnosti skriptu).
 * Žádné tajné hodnoty v kódu, návod je v README.md této složky.
 *
 * Povinné:
 *   SLACK_BOT_TOKEN           xoxb-… token aplikace „Pronájmy klubovny“
 *   SLACK_CHANNEL_ID          ID kanálu pro zprávy (C…)
 *   SLACK_VERIFICATION_TOKEN  Verification Token aplikace (Basic Information
 *                             → App Credentials), ověřuje kliknutí na tlačítko
 *   SLACK_TEAM_ID             ID workspace (T…)
 *   SLACK_INVOICER_IDS        Slack ID (U…) hospodáře a pověřených osob, oddělená čárkou
 *   RESERVATIONS_SHEET_ID     ID tabulky „Rezervace (odpovědi)“
 * Volitelné:
 *   RESERVATIONS_SHEET_NAME   název listu s rezervacemi (výchozí: první list)
 *   ADMIN_EMAIL               kam posílat upozornění na chyby
 *   SLACK_MENTION             text na začátek zprávy, např. <!channel> nebo <@U…>
 *   REMINDER                  "false" vypne pondělní připomínku
 *   REMINDER_DAYS             po kolika dnech bez faktury připomínat (výchozí 7)
 * Zapisuje setup():
 *   FORM_ID                   ID formuláře správce
 */
function getConfig() {
  var p = PropertiesService.getScriptProperties().getProperties();
  var flag = function (name, def) {
    if (p[name] == null || p[name] === '') return def;
    return String(p[name]).toLowerCase() !== 'false';
  };
  return {
    slackToken: p.SLACK_BOT_TOKEN || '',
    slackChannelId: p.SLACK_CHANNEL_ID || '',
    slackVerificationToken: p.SLACK_VERIFICATION_TOKEN || '',
    slackTeamId: p.SLACK_TEAM_ID || '',
    slackInvoicerIds: normalizeSlackIds(p.SLACK_INVOICER_IDS),
    slackMention: p.SLACK_MENTION || '',
    reservationsSheetId: p.RESERVATIONS_SHEET_ID || '',
    reservationsSheetName: p.RESERVATIONS_SHEET_NAME || '',
    adminEmail: p.ADMIN_EMAIL || '',
    reminder: flag('REMINDER', true),
    reminderDays: p.REMINDER_DAYS ? Number(p.REMINDER_DAYS) : 7,
    formId: p.FORM_ID || ''
  };
}

function requireConfig(cfg, keys) {
  var missing = keys.filter(function (k) { return !cfg[k] || (Array.isArray(cfg[k]) && !cfg[k].length); });
  if (missing.length) {
    var names = {
      slackToken: 'SLACK_BOT_TOKEN', slackChannelId: 'SLACK_CHANNEL_ID',
      slackVerificationToken: 'SLACK_VERIFICATION_TOKEN', slackTeamId: 'SLACK_TEAM_ID',
      slackInvoicerIds: 'SLACK_INVOICER_IDS', reservationsSheetId: 'RESERVATIONS_SHEET_ID',
      formId: 'FORM_ID (spusť setup)'
    };
    throw new Error('Chybí nastavení ve Vlastnostech skriptu: ' +
      missing.map(function (k) { return names[k] || k; }).join(', '));
  }
}
