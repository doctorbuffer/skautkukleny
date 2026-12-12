/**
 * Webová aplikace pro Slack Interactivity: zpracuje kliknutí na tlačítka
 * Schválit / Vrátit k doplnění / Zamítnout / Označit jako proplacené.
 *
 * Nasazení: Nasadit → Nové nasazení → Webová aplikace, spouštět jako „Já“,
 * přístup „Kdokoli“. URL /exec patří do Slack app → Interactivity → Request URL.
 *
 * Bezpečnost: Apps Script v doPost nevidí HTTP hlavičky, takže nelze ověřit
 * podpis X-Slack-Signature. Kontroluje se verification token aplikace,
 * workspace, kanál a Slack ID schvalovatele (viz parseSlackInteraction).
 * Zápis do tabulky probíhá jen přes povolené přechody stavů.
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
    approverIds: cfg.slackApproverIds
  });
  if (!act.ok) {
    Logger.log('Odmítnutá Slack interakce: ' + act.reason +
      (act.userId ? ' (kliknul ' + act.userId + ', schvalovatelů v nastavení: ' +
        cfg.slackApproverIds.length + ')' : ''));
    // Ephemeral odpověď jen pro ověřený požadavek, kde kliká někdo bez oprávnění.
    // Slack ID není tajné a pomůže správci doplnit SLACK_APPROVER_IDS.
    if (act.userId && act.responseUrl) {
      slackEphemeral(act.responseUrl, '🙅 ' + act.reason + ' (tvoje Slack ID: ' + act.userId + ')');
    }
    return ok;
  }

  var akce = SLACK_AKCE[act.actionKey];
  var kdo = '@' + act.userName;
  try {
    var sheet = getResponsesSheet(cfg);
    var cols = ensureAdminColumns(sheet);
    var row;
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      row = findRowById(sheet, act.id);
      if (row === -1) {
        slackEphemeral(act.responseUrl, 'Žádost ' + act.id + ' jsem v tabulce nenašel.');
        return ok;
      }
      var aktualni = String(sheet.getRange(row, cols['Stav']).getValue() || STAVY.PODANO);
      var typ = readRequest(sheet, row).typ;
      if (!actionAllowedForType(act.actionKey, typ)) {
        slackEphemeral(act.responseUrl, 'Akci „' + akce.label + '“ nejde u žádosti ' + act.id +
          ' (' + typ + ') provést.');
        return ok;
      }
      if (akce.from.indexOf(aktualni) === -1) {
        slackEphemeral(act.responseUrl, 'Žádost ' + act.id + ' už je ve stavu „' + aktualni +
          '“, akci „' + akce.label + '“ nelze provést.');
        return ok;
      }
      var dnes = Utilities.formatDate(new Date(), 'Europe/Prague', 'yyyy-MM-dd');
      sheet.getRange(row, cols['Stav']).setValue(akce.stav);
      if (akce.stav === STAVY.SCHVALENO || akce.stav === STAVY.PRIJATO) {
        sheet.getRange(row, cols['Schválil']).setValue('Slack: ' + act.userName + ' (' + act.userId + ')');
        sheet.getRange(row, cols['Schváleno dne']).setValue(dnes);
      }
      if (akce.stav === STAVY.PROPLACENO && !sheet.getRange(row, cols['Proplaceno dne']).getValue()) {
        sheet.getRange(row, cols['Proplaceno dne']).setValue(dnes);
      }
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    onStatusChanged(cfg, sheet, row, akce.stav, kdo);

    if (akce.stav === STAVY.VRACENO || akce.stav === STAVY.ZAMITNUTO) {
      slackEphemeral(act.responseUrl, 'Žadatel dostal e-mail o změně stavu. Napiš mu prosím důvod – ' +
        'do vlákna, nebo do sloupce „Poznámka hospodáře“ v tabulce.');
    }
  } catch (err) {
    notifyAdmin(cfg, 'Chyba při zpracování Slack tlačítka (' + act.id + ', ' + act.actionKey + ')', err);
    slackEphemeral(act.responseUrl, '⚠️ Akci se nepodařilo dokončit, správce dostal upozornění.');
  }
  return ok;
}
