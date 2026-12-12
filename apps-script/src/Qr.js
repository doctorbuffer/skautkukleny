/**
 * QR platby pro hospodáře: dialog v tabulce se všemi schválenými žádostmi.
 * Každá má QR kód (SPAYD) s účtem, částkou, VS a zprávou – hospodář ho
 * naskenuje v mobilním bankovnictví. Po odeslání platby s VS se žádost
 * sama označí jako proplacená (párování z Fio), případně tlačítkem ve Slacku.
 *
 * QR se generuje lokálně (src/vendor/qrcode.js), číslo účtu se neposílá žádné
 * cizí QR službě. Po schválení se QR navíc nahraje do Slack vlákna žádosti
 * (vypnout: SLACK_POST_QR=false) – QR obsahuje číslo účtu, kanál má být soukromý.
 */
function showPaymentQrDialog() {
  var cfg = getConfig();
  var me = currentUserEmail();
  var approvers = cfg.approvers.map(function (a) { return a.toLowerCase(); });
  if (approvers.length && approvers.indexOf(me) === -1) {
    SpreadsheetApp.getUi().alert('QR platby může zobrazit jen schvalovatel (vlastnost APPROVERS).\n\n' +
      (me ? 'Skript vás vidí jako: ' + me + '. Doplňte tento e-mail do APPROVERS.'
        : 'Skript nezjistil tvůj e-mail. Bývá to tím, že jsi v prohlížeči přihlášen(a) k více ' +
          'Google účtům – otevři tabulku v anonymním okně jen s jedním účtem.'));
    return;
  }
  var sheet = getResponsesSheet(cfg);
  var items = [];
  for (var row = 2; row <= sheet.getLastRow(); row++) {
    var req = readRequest(sheet, row);
    if (req.stav === STAVY.SCHVALENO && req.typ === TYPY.PROPLACENI) items.push(req);
  }
  var html = HtmlService.createHtmlOutput(buildQrDialogHtml(items)).setWidth(760).setHeight(640);
  SpreadsheetApp.getUi().showModalDialog(html, 'QR platby – schválené žádosti (' + items.length + ')');
}

/** E-mail uživatele, který spustil akci z menu (malými písmeny, nebo ''). */
function currentUserEmail() {
  var email = '';
  try { email = Session.getActiveUser().getEmail(); } catch (err) { /* níže */ }
  if (!email) {
    // Při spuštění z menu běží skript pod tím, kdo klikl.
    try { email = Session.getEffectiveUser().getEmail(); } catch (err) { /* nic */ }
  }
  return String(email || '').trim().toLowerCase();
}

/** QR jako GIF obrázek (Blob) – pro nahrání do Slacku. */
function qrGifBlob(text, name) {
  var qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  var dataUrl = qr.createDataURL(8, 4);
  var b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Utilities.newBlob(Utilities.base64Decode(b64), 'image/gif', name);
}

/** Po schválení: QR platba jako obrázek do vlákna žádosti. */
function postQrToSlack(cfg, req) {
  var spayd = buildSpayd(req);
  if (!spayd) {
    slackPost(cfg, '⚠️ QR platbu nejde vytvořit – číslo účtu nebo částka neprošly kontrolou. ' +
      '<' + req.rowUrl + '|Oprav je v tabulce>.', req.slackTs);
    return;
  }
  slackUploadToThread(cfg, qrGifBlob(spayd, 'qr-platba-' + req.id + '.gif'),
    'QR platba ' + req.id, req.slackTs,
    '💳 *QR platba* k žádosti ' + req.id + ' · ' + formatCzk(req.castka) + ' · VS ' + req.vs +
    ' · příjemce ' + slackEscape(req.jmeno) + '\nNaskenuj v bankovní aplikaci. Po odeslání platby se žádost ' +
    'do hodiny sama označí jako proplacená.');
}

function htmlEscape(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function qrSvg(text) {
  var qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag(4, 4);
}

/** HTML dialogu. Oddělené od UI kvůli testu. */
function buildQrDialogHtml(items) {
  var css = '<style>body{font-family:Arial,sans-serif;font-size:13px}' +
    '.z{display:flex;gap:16px;align-items:center;border-bottom:1px solid #ddd;padding:12px 0}' +
    '.z svg{flex:none;width:180px;height:180px}.id{font-size:16px;font-weight:bold}' +
    '.warn{color:#b00020}td{padding:1px 8px 1px 0;vertical-align:top}</style>';
  if (!items.length) return css + '<p>Žádné schválené žádosti nečekají na proplacení. 🎉</p>';
  var total = 0;
  var body = items.map(function (r) {
    var spayd = buildSpayd(r);
    if (!isNaN(r.castka)) total += r.castka;
    var qr = spayd ? qrSvg(spayd)
      : '<div class="warn" style="width:180px">QR nelze vytvořit – zkontroluj číslo účtu a částku v tabulce.</div>';
    return '<div class="z">' + qr + '<div>' +
      '<div class="id">' + htmlEscape(r.id) + ' · ' +
      htmlEscape(isNaN(r.castka) ? '?' : formatCzk(r.castka)) + '</div><table>' +
      '<tr><td>Příjemce</td><td>' + htmlEscape(r.jmeno) + '</td></tr>' +
      '<tr><td>Účet</td><td>' + htmlEscape(r.ucet) + '</td></tr>' +
      '<tr><td>VS</td><td>' + htmlEscape(r.vs) + '</td></tr>' +
      '<tr><td>Účel</td><td>' + htmlEscape(r.oddil) + '</td></tr>' +
      (r.akce ? '<tr><td>Akce / dotace</td><td>' + htmlEscape(r.akce) + '</td></tr>' : '') +
      '<tr><td>Schválil</td><td>' + htmlEscape(r.schvalil) + '</td></tr>' +
      '</table></div></div>';
  }).join('');
  return css + '<p>Naskenuj QR v mobilním bankovnictví a zkontroluj údaje. ' +
    'Celkem k proplacení: <b>' + htmlEscape(formatCzk(total)) + '</b>. ' +
    'Platba s VS se do hodiny sama spáruje a žádost přejde do stavu Proplaceno.</p>' + body;
}
