/**
 * Webová aplikace pro Slack Interactivity: tlačítka Faktura vystavena
 * a Faktura odeslána.
 *
 * Nasazení: Nasadit → Nové nasazení → Webová aplikace, spouštět jako „Já“,
 * přístup „Kdokoli“. URL /exec patří do Slack aplikace „Pronájmy klubovny“
 * → Interactivity & Shortcuts → Request URL.
 *
 * Bezpečnost: doPost nevidí HTTP hlavičky, takže nejde ověřit podpis Slacku.
 * Kontroluje se verification token aplikace, workspace, kanál a Slack ID
 * toho, kdo klikl (SLACK_INVOICER_IDS). Zápis jde jen do sloupců
 * Faktura vystavil, Faktura vystavena dne a Faktura odeslána dne řádku, ke kterému zpráva patří.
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

  var akce = FAKTURA_AKCE[act.actionId];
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
      var bunkaDne = sheet.getRange(row, cols[akce.sloupecDne]);
      var uz = bunkaDne.getValue();
      if (uz) {
        var uzKdo = akce.sloupecKdo ? (sheet.getRange(row, cols[akce.sloupecKdo]).getValue() || 'neznámo kdo') + ', ' : '';
        var uzDne = toDate(uz);
        slackEphemeral(act.responseUrl, 'Faktura už je označená jako ' + akce.stav + ' (' +
          uzKdo + (uzDne ? formatCzDate(uzDne) : String(uz)) + ').');
        return ok;
      }
      if (akce.sloupecKdo) sheet.getRange(row, cols[akce.sloupecKdo]).setValue(kdo);
      bunkaDne.setNumberFormat('d. m. yyyy').setValue(new Date());
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    slackUpdate(cfg, act.messageTs, 'Pronájem klubovny: ' + akce.tlacitko.toLowerCase(),
      markInvoicedBlocks(act.blocks, act.actionId, '@' + act.userName, formatCzDate(new Date())));
  } catch (err) {
    notifyAdmin(cfg, 'Chyba při zpracování tlačítka ' + akce.tlacitko, err);
    slackEphemeral(act.responseUrl, '⚠️ Nepodařilo se to zapsat, správce dostal upozornění.');
  }
  return ok;
}
