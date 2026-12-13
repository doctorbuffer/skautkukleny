/**
 * Konfigurace z Script Properties (Nastavení projektu → Vlastnosti skriptu).
 * Žádné tajné hodnoty v kódu – viz apps-script/README.md.
 *
 * Povinné:
 *   SLACK_BOT_TOKEN        xoxb-… token Slack aplikace
 *   SLACK_CHANNEL_ID       ID kanálu pro žádosti (C…)
 *   SLACK_VERIFICATION_TOKEN  Verification Token Slack aplikace (Basic Information
 *                          → App Credentials); ověřuje kliknutí na tlačítka
 *   SLACK_TEAM_ID          ID workspace (T…)
 *   SLACK_APPROVER_IDS     Slack ID schvalovatelů (U…) oddělená čárkou
 * Volitelné:
 *   ADMIN_EMAIL            kam posílat upozornění na chyby
 *   APPROVERS              e-maily oddělené čárkou; smí měnit správní sloupce
 *   FIO_TOKEN              Fio API token JEN PRO ČTENÍ (párování plateb)
 *   FIO_LOOKBACK_DAYS      kolik dní zpět párovat platby (výchozí 60, max. 89 –
 *                          starší data Fio bez dodatečné autorizace nevydá)
 *   SLACK_POST_QR          "false" vypne QR platbu ve Slack vlákně po schválení
 *                          (QR obsahuje číslo účtu žadatele – kanál má být soukromý)
 *   SEND_CONFIRMATION_EMAIL  "false" vypne potvrzovací e-maily žadatelům
 *   RENAME_ATTACHMENTS     "false" vypne přejmenování příloh
 *   RESPONSES_SHEET_NAME   název listu s odpověďmi (výchozí "Odpovědi formuláře 1")
 *   CARDS_SHEET_NAME       název listu se seznamem střediskových karet (výchozí "Karty")
 *   KOSILKA                "false" vypne účetní košilku (PDF po schválení žádosti o proplacení)
 *   KOSILKA_FOLDER_ID      ID složky na Disku pro košilky; bez něj se ukládá vedle
 *                          prvního skenu (složka nahraných souborů formuláře)
 *   KOSILKA_EMAIL          e-maily oddělené čárkou, kam košilku poslat jako přílohu
 *                          (např. účetní); prázdné = jen Disk a Slack
 *   ORGANIZACE             název účetní jednotky v hlavičce košilky
 *   SOUHRN                 "false" vypne týdenní souhrn do Slacku (pondělí 8–9 h:
 *                          neproplacené žádosti a doklady bez OZ/FP)
 *   SOUHRN_CHANNEL_ID      kanál pro týdenní souhrn (C…); prázdné = SLACK_CHANNEL_ID
 */
function getConfig() {
  var p = PropertiesService.getScriptProperties().getProperties();
  var flag = function (name, def) {
    if (p[name] == null || p[name] === '') return def;
    return String(p[name]).toLowerCase() !== 'false';
  };
  var list = function (v) {
    return (v || '').split(',').map(function (s) { return s.trim(); }).filter(String);
  };
  return {
    slackToken: p.SLACK_BOT_TOKEN || '',
    slackChannelId: p.SLACK_CHANNEL_ID || '',
    slackPostQr: flag('SLACK_POST_QR', true),
    slackVerificationToken: p.SLACK_VERIFICATION_TOKEN || '',
    slackTeamId: p.SLACK_TEAM_ID || '',
    slackApproverIds: normalizeSlackIds(p.SLACK_APPROVER_IDS),
    adminEmail: p.ADMIN_EMAIL || '',
    approvers: list(p.APPROVERS),
    fioToken: p.FIO_TOKEN || '',
    fioLookbackDays: p.FIO_LOOKBACK_DAYS ? Number(p.FIO_LOOKBACK_DAYS) : 60,
    sendConfirmationEmail: flag('SEND_CONFIRMATION_EMAIL', true),
    renameAttachments: flag('RENAME_ATTACHMENTS', true),
    responsesSheetName: p.RESPONSES_SHEET_NAME || 'Odpovědi formuláře 1',
    cardsSheetName: p.CARDS_SHEET_NAME || 'Karty',
    kosilka: flag('KOSILKA', true),
    kosilkaFolderId: p.KOSILKA_FOLDER_ID || '',
    kosilkaEmails: list(p.KOSILKA_EMAIL),
    organizace: p.ORGANIZACE || 'Junák – český skaut, středisko Kukleny Hradec Králové, z. s.',
    weeklySummary: flag('SOUHRN', true),
    summaryChannelId: p.SOUHRN_CHANNEL_ID || ''
  };
}

function requireConfig(cfg, keys) {
  var missing = keys.filter(function (k) { return !cfg[k]; });
  if (missing.length) {
    throw new Error('Chybí nastavení ve Vlastnostech skriptu: ' + missing.join(', '));
  }
}
