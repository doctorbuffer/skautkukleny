/**
 * Webová aplikace pro Slack Interactivity: tlačítko Faktura vystavena.
 *
 * Nasazení: Nasadit → Nové nasazení → Webová aplikace, spouštět jako „Já“,
 * přístup „Kdokoli“. URL /exec patří do Slack aplikace „Pronájmy klubovny“
 * → Interactivity & Shortcuts → Request URL.
 *
 * Bezpečnost: doPost nevidí HTTP hlavičky, takže nejde ověřit podpis Slacku.
 * Kontroluje se verification token aplikace, workspace, kanál a Slack ID
 * toho, kdo klikl (SLACK_INVOICER_IDS). Zápis jde jen do sloupců
 * Faktura vystavil a Faktura vystavena dne řádku, ke kterému zpráva patří.
 */
function doPost(e) {
  var ok = ContentService.createTextOutput('');
  var cfg = getConfig();
  var payload;
  try {
    payload = JSON.parse((e && e.parameter && e.parameter.payload) || '');
  } catch (err) {
    return ok; // Není to požadavek ze Slacku.
  }

  var act = parseSlackInteraction(payload, {
    verificationToken: cfg.slackVerificationToken,
    teamId: cfg.slackTeamId,
    channelId: cfg.slackChannelId,
    invoicerIds: cfg.slackInvoicerIds
  });
  if (!act.ok) {
    if (act.ignore) return ok;
    Logger.log('Odmítnutá Slack interakce: ' + act.reason + (act.userId ? ' (kliknul ' + act.userId + ')' : ''));
    // Jen u ověřeného požadavku od člověka bez oprávnění. Slack ID není tajné
    // a pomůže doplnit SLACK_INVOICER_IDS.
    if (act.userId && act.responseUrl) {
      slackEphemeral(act.responseUrl, '🙅 ' + act.reason + ' (tvoje Slack ID: ' + act.userId + ')');
    }
    return ok;
  }

  try {
    var sheet = getPronajmySheet();
    var cols = ensureColumns(sheet);
    var kdo = 'Slack: ' + act.userName + ' (' + act.userId + ')';
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      var row = findRowBySlackTs(sheet, cols, act.messageTs);
      if (row === -1) {
        slackEphemeral(act.responseUrl, 'Záznam k této zprávě jsem v tabulce nenašel.');
        return ok;
      }
      var uz = sheet.getRange(row, cols['Faktura vystavena dne']).getValue();
      if (uz) {
        var uzKdo = sheet.getRange(row, cols['Faktura vystavil']).getValue();
        var uzDne = toDate(uz);
        slackEphemeral(act.responseUrl, 'Faktura už je označená jako vystavená (' +
          (uzKdo || 'neznámo kdo') + ', ' + (uzDne ? formatCzDate(uzDne) : String(uz)) + ').');
        return ok;
      }
      sheet.getRange(row, cols['Faktura vystavil']).setValue(kdo);
      sheet.getRange(row, cols['Faktura vystavena dne']).setValue(new Date());
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    slackUpdate(cfg, act.messageTs, 'Pronájem klubovny: faktura vystavena',
      markInvoicedBlocks(act.blocks, '@' + act.userName, formatCzDate(new Date())));
  } catch (err) {
    notifyAdmin(cfg, 'Chyba při zpracování tlačítka Faktura vystavena', err);
    slackEphemeral(act.responseUrl, '⚠️ Nepodařilo se to zapsat, správce dostal upozornění.');
  }
  return ok;
}
