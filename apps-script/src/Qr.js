/**
 * QR platby pro hospodáře: dialog v tabulce se všemi schválenými žádostmi.
 * Každá má QR kód (SPAYD) s účtem, částkou, VS a zprávou – hospodář ho
 * naskenuje v mobilním bankovnictví. Po odeslání platby s VS se žádost
 * sama označí jako proplacená (párování z Fio), případně tlačítkem ve Slacku.
 *
 * QR se generuje lokálně (src/vendor/qrcode.js), číslo účtu neopouští Google
 * a nikdy se neposílá do Slacku.
 */
function showPaymentQrDialog() {
  var cfg = getConfig();
  var me = Session.getActiveUser().getEmail();
  if (cfg.approvers.length && cfg.approvers.indexOf(me) === -1) {
    SpreadsheetApp.getUi().alert('QR platby může zobrazit jen schvalovatel (APPROVERS).');
    return;
  }
  var sheet = getResponsesSheet(cfg);
  var items = [];
  for (var row = 2; row <= sheet.getLastRow(); row++) {
    var req = readRequest(sheet, row);
    if (req.stav === STAVY.SCHVALENO) items.push(req);
  }
  var html = HtmlService.createHtmlOutput(buildQrDialogHtml(items)).setWidth(760).setHeight(640);
  SpreadsheetApp.getUi().showModalDialog(html, 'QR platby – schválené žádosti (' + items.length + ')');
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
      : '<div class="warn" style="width:180px">QR nelze vytvořit – zkontrolujte číslo účtu a částku v tabulce.</div>';
    return '<div class="z">' + qr + '<div>' +
      '<div class="id">' + htmlEscape(r.id) + ' · ' +
      htmlEscape(isNaN(r.castka) ? '?' : formatCzk(r.castka)) + '</div><table>' +
      '<tr><td>Příjemce</td><td>' + htmlEscape(r.jmeno) + '</td></tr>' +
      '<tr><td>Účet</td><td>' + htmlEscape(r.ucet) + '</td></tr>' +
      '<tr><td>VS</td><td>' + htmlEscape(r.vs) + '</td></tr>' +
      '<tr><td>Oddíl</td><td>' + htmlEscape(r.oddil) + '</td></tr>' +
      (r.akce ? '<tr><td>Akce / dotace</td><td>' + htmlEscape(r.akce) + '</td></tr>' : '') +
      '<tr><td>Schválil</td><td>' + htmlEscape(r.schvalil) + '</td></tr>' +
      '</table></div></div>';
  }).join('');
  return css + '<p>Naskenujte QR v mobilním bankovnictví a zkontrolujte údaje. ' +
    'Celkem k proplacení: <b>' + htmlEscape(formatCzk(total)) + '</b>. ' +
    'Platba s VS se do hodiny sama spáruje a žádost přejde do stavu Proplaceno.</p>' + body;
}
