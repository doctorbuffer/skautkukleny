/**
 * Simulace celého toku v Node.js s napodobenými Google službami:
 * odeslání formuláře → Slack zpráva s tlačítky → kliknutí → párování z Fio.
 * Neověřuje chování skutečných Google/Slack/Fio služeb, jen logiku skriptu.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HEADERS = ['Časová značka', 'E-mailová adresa', 'Jméno a Příjmení ', 'Číslo účtu ', 'Doklady',
  'Celkem žádám o proplacení', 'Doklady (čitelný sken/fotka)', 'Oddíl', 'Účel',
  'Způsob úhrady', 'Která karta'];

const KARTOU = 'Střediskovou kartou – jen odevzdávám doklad';

/** List „Karty“ jako jednoduchý mock (jen čtení). */
function makeCardsSheet(values) {
  return {
    getLastRow: () => values.length,
    getLastColumn: () => Math.max(...values.map(r => r.length)),
    getRange: (r, c, nr, nc) => ({
      getValues: () => values.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc))
    })
  };
}

function makeSheet() {
  const data = [HEADERS.slice()];
  const cell = (r, c) => (data[r - 1] || [])[c - 1];
  const set = (r, c, v) => {
    while (data.length < r) data.push([]);
    data[r - 1][c - 1] = v;
  };
  const width = () => Math.max(...data.map(r => r.length));
  const sheet = {
    data,
    getName: () => 'Odpovědi formuláře 1',
    getSheetId: () => 42,
    getParent: () => ({ getUrl: () => 'https://docs.example.invalid/ss' }),
    getLastRow: () => data.length,
    getLastColumn: () => width(),
    getMaxColumns: () => 30,
    insertColumnAfter: () => {},
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) =>
        Array.from({ length: nc }, (_, j) => cell(r + i, c + j) ?? '')),
      getValue: () => cell(r, c) ?? '',
      setValue(v) { set(r, c, typeof v === 'string' && v[0] === "'" ? v.slice(1) : v); return this; },
      setFontWeight() { return this; },
      getColumn: () => c, getRow: () => r, getNumRows: () => nr,
      getSheet: () => sheet
    })
  };
  return sheet;
}

function loadScript(props, fetchHandler, sessionEmail = '', cards = null) {
  const sheet = makeSheet();
  const cardsSheet = cards ? makeCardsSheet(cards) : null;
  const calls = { slack: [], mail: [], ephemeral: [], renamed: [], dialogs: [], uploads: [], files: [], trashed: [] };
  const blob = (bytes, type, name) => ({
    getBytes: () => bytes, getName: () => name, type,
    setName(n) { name = n; return this; },
    // HTML → PDF: v testu jen obalíme HTML, ať jde obsah zkontrolovat.
    getAs: t => blob(Array.from(Buffer.from('%PDF-sim\n' + Buffer.from(bytes).toString())), t, name),
    html: type === 'text/html' ? String(bytes) : undefined
  });
  const folder = (id) => ({
    id,
    createFile(b) {
      const f = { folder: id, name: b.getName(), blob: b, url: 'https://drive.example.invalid/' + (calls.files.length + 1) };
      calls.files.push(f);
      return { getUrl: () => f.url };
    }
  });
  let tsCounter = 100;
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => props }) },
    SpreadsheetApp: {
      getActive: () => ({ getSheetByName: n => (n === 'Karty' ? cardsSheet : sheet) }), flush: () => {},
      getUi: () => ({ showModalDialog: (h, t) => calls.dialogs.push({ html: h.html, title: t }),
        alert: m => calls.dialogs.push({ alert: m }) })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      sleep() {},
      base64Decode: b => Array.from(Buffer.from(b, 'base64')),
      newBlob: (bytes, type, name) => blob(typeof bytes === 'string' ? Array.from(Buffer.from(bytes)) : bytes, type, name),
      formatDate: (d, tz, f) => f === 'yyyy-MM-dd' ? '2026-12-11' : '11. 12. 2026'
    },
    Logger: { log() {} },
    Session: {
      getActiveUser: () => ({ getEmail: () => '' }),
      getEffectiveUser: () => ({ getEmail: () => sessionEmail })
    },
    MailApp: { sendEmail: m => calls.mail.push(m) },
    DriveApp: {
      getFileById: id => ({
        getName: () => (calls.renamed.find(r => r[0] === id) || [])[1] || 'IMG.JPG',
        setName: n => calls.renamed.push([id, n]),
        getParents: () => { let done = false; return { hasNext: () => !done, next: () => { done = true; return folder('SKENY'); } }; },
        setTrashed: t => calls.trashed.push([id, t])
      }),
      getFolderById: id => folder(id),
      createFile: b => folder('ROOT').createFile(b)
    },
    ContentService: { createTextOutput: t => ({ text: t }) },
    HtmlService: { createHtmlOutput: h => ({ html: h, setWidth() { return this; }, setHeight() { return this; } }) },
    UrlFetchApp: {
      fetch(url, opts) {
        if (url.startsWith('https://slack.com/api/')) {
          const method = url.split('/').pop();
          const body = typeof opts.payload === 'string' ? JSON.parse(opts.payload) : opts.payload;
          calls.slack.push({ method, body });
          const res = method === 'files.getUploadURLExternal'
            ? { ok: true, upload_url: 'https://files.slack.com/upload/v1/abc', file_id: 'F1' }
            : { ok: true, ts: String(++tsCounter) };
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify(res) };
        }
        if (url.startsWith('https://files.slack.com/upload/')) {
          calls.uploads.push(opts.payload);
          return { getResponseCode: () => 200, getContentText: () => 'OK' };
        }
        if (url.startsWith('https://hooks.slack.com/')) {
          calls.ephemeral.push(JSON.parse(opts.payload).text);
          return { getResponseCode: () => 200, getContentText: () => 'ok' };
        }
        return fetchHandler(url, opts);
      }
    }
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'apps-script', 'src');
  for (const f of ['vendor/qrcode.js', 'Lib.js', 'Config.js', 'Slack.js', 'Sheet.js', 'Fio.js', 'Main.js',
    'WebApp.js', 'Qr.js', 'Logo.js', 'Kosilka.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  return { ctx, sheet, calls };
}

const PROPS = {
  SLACK_BOT_TOKEN: 'xoxb-test', SLACK_CHANNEL_ID: 'C1', SLACK_VERIFICATION_TOKEN: 'vt',
  SLACK_TEAM_ID: 'T1', SLACK_APPROVER_IDS: 'U1', FIO_TOKEN: 'fio-test'
};

function submit(env, values) {
  const row = env.sheet.data.length + 1;
  HEADERS.forEach((h, i) => env.sheet.getRange(row, i + 1).setValue(values[h] ?? ''));
  const namedValues = {};
  HEADERS.forEach(h => { namedValues[h] = [values[h] ?? '']; });
  env.ctx.onFormSubmit({ range: env.sheet.getRange(row, 1), namedValues });
  return row;
}

function click(env, action, id, userId = 'U1') {
  return env.ctx.doPost({ parameter: { payload: JSON.stringify({
    type: 'block_actions', token: 'vt', team: { id: 'T1' }, channel: { id: 'C1' },
    user: { id: userId, name: userId === 'U1' ? 'hospodar' : 'nekdo' }, message: { ts: '101' },
    response_url: 'https://hooks.slack.com/actions/x',
    actions: [{ action_id: 'proplaceni_' + action, value: id }]
  }) } });
}

const col = (env, name) => env.sheet.data[0].indexOf(name);
const qrUploads = env => env.calls.uploads.filter(b => b.type === 'image/gif');
const pdfUploads = env => env.calls.uploads.filter(b => b.type === 'application/pdf');
const pdfText = b => Buffer.from(b.getBytes()).toString();

test('celý tok: formulář → schválení tlačítkem → spárování z Fio', () => {
  const env = loadScript(PROPS, (url) => {
    assert.ok(url.startsWith('https://fioapi.fio.cz/v1/rest/periods/fio-test/'));
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ accountStatement: {
      transactionList: { transaction: [
        { column0: { value: '2026-12-10+0100' }, column1: { value: -1161.58 },
          column5: { value: '20260001' }, column22: { value: 999 } }
      ] } } }) };
  });

  const row = submit(env, {
    'Časová značka': '11.12.2026 9:30:00', 'E-mailová adresa': 'zadatel@example.invalid', 'Jméno a Příjmení ': 'Jana Testová',
    'Číslo účtu ': '19-2000145399/0800', 'Doklady': 'Jídlo 609,48\nJídlo 492,30\nJídlo 59,80',
    'Celkem žádám o proplacení': '1161,58', 'Oddíl': 'Vlčata', 'Účel': 'Potraviny na výpravu',
    'Doklady (čitelný sken/fotka)': 'https://drive.google.com/open?id=1AbCdEfGhIjKlMn'
  });
  const r = () => env.sheet.data[row - 1];
  assert.equal(r()[col(env, 'ID')], '2026-0001');
  assert.match(env.calls.slack[0].body.text, /· Vlčata · Potraviny na výpravu – Podáno/);
  assert.match(env.calls.mail[0].body, /Oddíl: Vlčata\nÚčel: Potraviny na výpravu/);
  assert.equal(r()[col(env, 'VS')], '20260001');
  assert.equal(r()[col(env, 'Stav')], 'Podáno');
  assert.equal(r()[col(env, 'Slack ts')], '101');
  assert.deepEqual(env.calls.renamed, [['1AbCdEfGhIjKlMn', '2026-0001_jana-testova_vlcata_1161,58Kc_01.jpg']]);

  assert.equal(env.calls.slack.length, 1, 'jen jedna zpráva, žádné vlákno');
  const main = env.calls.slack[0];
  assert.equal(main.method, 'chat.postMessage');
  assert.ok(main.body.blocks.some(b => b.type === 'actions'));
  const blocksText = JSON.stringify(main.body.blocks);
  assert.match(blocksText, /Jídlo 609,48/);
  assert.match(blocksText, /Otevřít žádost v tabulce/);
  assert.ok(!blocksText.includes('⚠️'), 'bez varování – součet i účet sedí');
  const slackText = JSON.stringify(env.calls.slack);
  assert.ok(!slackText.includes('2000145399') && !slackText.includes('zadatel@'), 'Slack bez osobních údajů');
  assert.equal(env.calls.mail[0].to, 'zadatel@example.invalid');

  // Někdo bez oprávnění – nic se nezmění.
  click(env, 'schvalit', '2026-0001', 'U9');
  assert.equal(r()[col(env, 'Stav')], 'Podáno');
  assert.match(env.calls.ephemeral.pop(), /schvalovat jen.*tvoje Slack ID: U9/);

  // Schvalovatel schválí.
  env.calls.slack.length = 0;
  click(env, 'schvalit', '2026-0001');
  assert.equal(r()[col(env, 'Stav')], 'Schváleno');
  assert.equal(r()[col(env, 'Schválil')], 'Slack: hospodar (U1)');
  const update = env.calls.slack.find(c => c.method === 'chat.update');
  assert.equal(update.body.ts, '101');
  const btns = update.body.blocks.find(b => b.type === 'actions').elements.map(e => e.action_id);
  assert.deepEqual(btns, ['proplaceni_proplaceno', 'proplaceni_ozfp']);
  assert.equal(env.calls.mail.at(-1).subject, 'Žádost o proplacení 2026-0001: Schváleno');
  // QR platba ve vlákně (obrázek GIF), číslo účtu jen uvnitř QR, ne v textu.
  const done = env.calls.slack.filter(c => c.method === 'files.completeUploadExternal');
  assert.equal(done[0].body.thread_ts, '101');
  assert.equal(done[0].body.channel_id, 'C1');
  assert.match(done[0].body.initial_comment, /QR platba.*2026-0001.*VS 20260001/);
  assert.equal(Buffer.from(env.calls.uploads[0].getBytes()).subarray(0, 4).toString(), 'GIF8');
  assert.ok(!JSON.stringify(env.calls.slack).includes('2000145399'));

  // Účetní košilka po schválení: celá vyplněná, vedle skenů, odkaz v tabulce, do vlákna po QR.
  assert.equal(env.calls.files.length, 1);
  const kos = env.calls.files[0];
  assert.equal(kos.folder, 'SKENY');
  assert.equal(kos.name, '2026-0001_jana-testova_vlcata_1161,58Kc_kosilka.pdf');
  assert.equal(r()[col(env, 'Košilka')], kos.url);
  const up = env.calls.slack.filter(c => c.method === 'files.completeUploadExternal')[1];
  assert.match(up.body.initial_comment, /Účetní košilka 2026-0001.*podepiš.*Na Disku/);
  assert.equal(up.body.thread_ts, '101');
  const html = pdfText(pdfUploads(env)[0]);
  assert.match(html, /^%PDF/);
  assert.match(html, /Účetní košilka/);
  assert.match(html, /1\u00a0161,58\u00a0Kč/);
  assert.match(html, /<th>Oddíl<\/th><td>Vlčata/);
  assert.match(html, /<th>Účel<\/th><td>Potraviny na výpravu/);
  assert.match(html, /variabilní symbol <b>20260001<\/b>/);
  assert.ok(!/Proplaceno dne|ID pohybu/.test(html), 'datum proplacení ještě není');
  assert.match(html, /Jídlo 609,48/);
  assert.match(html, /Žádost podána<\/th><td>11\. 12\. 2026/);
  assert.match(html, /Slack: hospodar \(U1\), 11\. 12\. 2026/);
  assert.match(html, /2026-0001_jana-testova_vlcata_1161,58Kc_01\.jpg/);
  assert.ok(!/☐|<td>–<\/td>/.test(html), 'nic k doplnění');
  assert.ok(!html.includes('2000145399') && !html.includes('zadatel@'), 'košilka bez účtu a e-mailu');

  // Druhé kliknutí na Schválit (stará zpráva) – odmítnuto.
  click(env, 'schvalit', '2026-0001');
  assert.match(env.calls.ephemeral.pop(), /už je ve stavu/);

  // Fio najde platbu.
  env.calls.slack.length = 0;
  env.ctx.syncFioPayments();
  assert.equal(r()[col(env, 'Stav')], 'Proplaceno');
  assert.equal(r()[col(env, 'Fio ID pohybu')], '999');
  assert.equal(r()[col(env, 'Proplaceno dne')], '2026-12-10');
  const final = env.calls.slack.find(c => c.method === 'chat.update');
  assert.deepEqual(final.body.blocks.find(b => b.type === 'actions').elements.map(e => e.action_id),
    ['proplaceni_ozfp'], 'po proplacení zbývá jen OZ/FP');

  assert.equal(env.calls.files.length, 1, 'po proplacení žádná další košilka');

  // Účetní založí OZ/FP v ESO: zapíše se kdo a kdy, stav se nemění, žadateli se nepíše.
  env.calls.slack.length = 0;
  const maily = env.calls.mail.length;
  click(env, 'ozfp', '2026-0001');
  assert.equal(r()[col(env, 'Stav')], 'Proplaceno');
  assert.equal(r()[col(env, 'OZ/FP založil')], 'Slack: hospodar (U1)');
  assert.equal(r()[col(env, 'OZ/FP založeno dne')], '2026-12-11');
  assert.equal(env.calls.mail.length, maily);
  const poOz = env.calls.slack.find(c => c.method === 'chat.update');
  assert.equal(poOz.body.ts, '101');
  assert.equal(poOz.body.blocks.find(b => b.type === 'actions'), undefined);
  assert.match(JSON.stringify(poOz.body.blocks), /Stav: \*Proplaceno\* · 10\. 12\. 2026 · VS 20260001 · 🧾 OZ\/FP založeno \(@hospodar, 11\. 12\. 2026\)/);
  const vlakno = env.calls.slack.filter(c => c.method === 'chat.postMessage');
  assert.equal(vlakno.length, 1);
  assert.equal(vlakno[0].body.thread_ts, '101');
  assert.match(vlakno[0].body.text, /🧾 \*OZ\/FP založeno\* v ESO · @hospodar, 11\. 12\. 2026/);
  assert.equal(env.calls.files.length, 1, 'OZ/FP nevystavuje košilku');

  // Druhé kliknutí (stará zpráva) nic nepřepíše.
  click(env, 'ozfp', '2026-0001', 'U1');
  assert.match(env.calls.ephemeral.pop(), /už je založené \(@hospodar, 11\. 12\. 2026\)/);
});

test('OZ/FP: nejde před schválením, u platby kartou jde po přijetí dokladu', () => {
  const env = loadScript(PROPS, () => { throw new Error('Fio se nemá volat'); });
  const row = submit(env, { 'E-mailová adresa': 'a@example.invalid', 'Jméno a Příjmení ': 'A',
    'Způsob úhrady': KARTOU, 'Celkem žádám o proplacení': '10', 'Oddíl': 'Roveři',
    'Doklady (čitelný sken/fotka)': 'https://drive.google.com/open?id=1AbCdEfGhIjKlMn' });
  const r = () => env.sheet.data[row - 1];
  click(env, 'ozfp', '2026-0001');
  assert.equal(r()[col(env, 'OZ/FP založil')] ?? '', '');
  assert.match(env.calls.ephemeral.pop(), /ve stavu „Podáno“\. OZ\/FP jde označit až u schválené žádosti/);

  click(env, 'ozfp', '2026-0001', 'U9');
  assert.equal(r()[col(env, 'OZ/FP založil')] ?? '', '', 'jen schvalovatelé');

  click(env, 'prijmout', '2026-0001');
  env.calls.slack.length = 0;
  click(env, 'ozfp', '2026-0001');
  assert.equal(r()[col(env, 'Stav')], 'Doklad přijat');
  assert.equal(r()[col(env, 'OZ/FP založil')], 'Slack: hospodar (U1)');
  const upd = env.calls.slack.find(c => c.method === 'chat.update');
  assert.match(JSON.stringify(upd.body.blocks), /Stav: \*Doklad přijat\* · @hospodar, 11\. 12\. 2026 · 🧾 OZ\/FP založeno/);

  // Ruční změna stavu později OZ/FP nesmaže a tlačítko se už neukáže.
  env.calls.slack.length = 0;
  env.sheet.getRange(row, col(env, 'Stav') + 1).setValue('Zaúčtováno');
  env.ctx.onStatusChanged(env.ctx.getConfig(), env.sheet, row, 'Zaúčtováno', 'hospodar@example.invalid');
  const zauct = env.calls.slack.find(c => c.method === 'chat.update');
  assert.equal(zauct.body.blocks.find(b => b.type === 'actions'), undefined);
  assert.match(JSON.stringify(zauct.body.blocks), /OZ\/FP založeno/);
});

test('varování ve vlákně: špatný účet, nesedící součet, chybí příloha', () => {
  const env = loadScript(PROPS, () => { throw new Error('Fio se nemá volat'); });
  submit(env, {
    'E-mailová adresa': 'zadatel@example.invalid', 'Jméno a Příjmení ': 'Petr Test',
    'Číslo účtu ': '2000145398/0800', 'Doklady': 'Barva 100 Kč\nŠtětec 50 Kč',
    'Celkem žádám o proplacení': '200', 'Oddíl': 'Skauti'
  });
  const thread = JSON.stringify(env.calls.slack[0].body.blocks);
  assert.match(thread, /Součet položek/);
  assert.match(thread, /Číslo účtu neprošlo/);
  assert.match(thread, /nemá přiložený doklad/);
});

test('vrácení a zamítnutí', () => {
  const env = loadScript(PROPS, () => { throw new Error('Fio se nemá volat'); });
  const row = submit(env, { 'E-mailová adresa': 'a@example.invalid', 'Jméno a Příjmení ': 'A',
    'Číslo účtu ': '19/0800', 'Celkem žádám o proplacení': '10', 'Oddíl': 'Roveři' });
  click(env, 'vratit', '2026-0001');
  assert.equal(env.sheet.data[row - 1][col(env, 'Stav')], 'Vráceno k doplnění');
  assert.match(env.calls.ephemeral.pop(), /Napiš mu prosím důvod/);
  assert.match(env.calls.mail.at(-1).body, /doplň žádost/);
  click(env, 'zamitnout', '2026-0001');
  assert.equal(env.sheet.data[row - 1][col(env, 'Stav')], 'Zamítnuto');
  click(env, 'schvalit', '2026-0001');
  assert.equal(env.sheet.data[row - 1][col(env, 'Stav')], 'Zamítnuto');
});

test('cizí požadavek bez platného tokenu se ignoruje', () => {
  const env = loadScript(PROPS, () => { throw new Error('Fio se nemá volat'); });
  submit(env, { 'Jméno a Příjmení ': 'A', 'Celkem žádám o proplacení': '10' });
  env.ctx.doPost({ parameter: { payload: JSON.stringify({ type: 'block_actions', token: 'spatny',
    user: { id: 'U1' }, response_url: 'https://hooks.slack.com/x',
    actions: [{ action_id: 'proplaceni_schvalit', value: '2026-0001' }] }) } });
  env.ctx.doPost({ parameter: {} });
  assert.equal(env.sheet.data[1][col(env, 'Stav')], 'Podáno');
  assert.equal(env.calls.ephemeral.length, 0);
});

test('QR dialog ukáže jen schválené žádosti a účet nikdy nejde do Slacku', () => {
  const env = loadScript(PROPS, () => { throw new Error('Fio se nemá volat'); });
  submit(env, { 'E-mailová adresa': 'a@example.invalid', 'Jméno a Příjmení ': 'Jana Testová',
    'Číslo účtu ': '19-2000145399/0800', 'Celkem žádám o proplacení': '1161,58', 'Oddíl': 'Vlčata' });
  submit(env, { 'E-mailová adresa': 'b@example.invalid', 'Jméno a Příjmení ': 'Petr Test',
    'Číslo účtu ': '2000145398/0800', 'Celkem žádám o proplacení': '50', 'Oddíl': 'Skauti' });
  submit(env, { 'Jméno a Příjmení ': 'Neschválený <script>', 'Číslo účtu ': '19/0800',
    'Celkem žádám o proplacení': '10' });
  click(env, 'schvalit', '2026-0001');
  click(env, 'schvalit', '2026-0002');
  assert.equal(qrUploads(env).length, 1, 'QR jen pro platný účet');
  assert.equal(pdfUploads(env).length, 2, 'košilka i bez platného účtu');
  const vlakno = env.calls.slack.filter(c => c.body.thread_ts).map(c => c.body.text).join('\n');
  assert.match(vlakno, /QR platbu nejde vytvořit/);

  env.ctx.showPaymentQrDialog();
  const d = env.calls.dialogs.pop();
  assert.match(d.title, /\(2\)/);
  assert.equal((d.html.match(/<svg/g) || []).length, 1, 'QR jen pro platný účet');
  assert.match(d.html, /QR nelze vytvořit/);
  assert.match(d.html, /2026-0001/);
  assert.match(d.html, /1\u00a0211,58\u00a0Kč/); // součet 1161,58 + 50
  assert.ok(!d.html.includes('Neschválený'));
  assert.ok(!JSON.stringify(env.calls.slack).includes('2000145399'));
});

test('SLACK_POST_QR=false: žádný obrázek, jen odkaz na dialog v tabulce', () => {
  const env = loadScript(Object.assign({}, PROPS, { SLACK_POST_QR: 'false' }), () => { throw new Error(); });
  submit(env, { 'Jméno a Příjmení ': 'A', 'Číslo účtu ': '19/0800', 'Celkem žádám o proplacení': '10' });
  click(env, 'schvalit', '2026-0001');
  assert.equal(qrUploads(env).length, 0);
  assert.ok(env.calls.slack.some(c => /Proplácení → QR platby/.test(c.body.text || '')));
});

test('QR dialog: schvalovatel se pozná i bez ohledu na velikost písmen', () => {
  const env = loadScript(Object.assign({}, PROPS, { APPROVERS: 'Hospodar@Example.invalid ' }),
    () => { throw new Error(); }, 'hospodar@example.INVALID');
  env.ctx.showPaymentQrDialog();
  assert.ok(env.calls.dialogs.pop().html !== undefined);
});

test('QR dialog je jen pro schvalovatele', () => {
  const env = loadScript(Object.assign({}, PROPS, { APPROVERS: 'hospodar@example.invalid' }),
    () => { throw new Error(); });
  env.ctx.showPaymentQrDialog();
  assert.match(env.calls.dialogs.pop().alert, /jen schvalovatel[\s\S]*nezjistil/);
  const env2 = loadScript(Object.assign({}, PROPS, { APPROVERS: 'hospodar@example.invalid' }),
    () => { throw new Error(); }, 'jiny@example.invalid');
  env2.ctx.showPaymentQrDialog();
  assert.match(env2.calls.dialogs.pop().alert, /vidí jako: jiny@example.invalid/);
});

test('platba kartou: bez VS a QR, tlačítko Doklad v pořádku, Fio ji nepáruje', () => {
  const env = loadScript(PROPS, () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({
    accountStatement: { transactionList: { transaction: [
      { column0: { value: '2026-12-10+0100' }, column1: { value: -500 }, column22: { value: 7 } }
    ] } } }) }), '', [['Poslední 4 číslice', 'Označení'], [1234, 'Vlčata'], ['0042', 'Hospodář']]);

  const row = submit(env, {
    'E-mailová adresa': 'zadatel@example.invalid', 'Jméno a Příjmení ': 'Jana Testová',
    'Způsob úhrady': KARTOU, 'Která karta': '…1234 – Vlčata', 'Doklady': 'Potraviny na výpravu 500 Kč',
    'Celkem žádám o proplacení': '500', 'Oddíl': 'Vlčata',
    'Doklady (čitelný sken/fotka)': 'https://drive.google.com/open?id=1AbCdEfGhIjKlMn'
  });
  const r = () => env.sheet.data[row - 1];
  assert.equal(r()[col(env, 'ID')], '2026-0001');
  assert.equal(r()[col(env, 'VS')] ?? '', '', 'platba kartou nemá VS');
  assert.equal(r()[col(env, 'Stav')], 'Podáno');
  assert.deepEqual(env.calls.renamed, [['1AbCdEfGhIjKlMn', '2026-0001_jana-testova_vlcata_KARTA_500Kc_01.jpg']]);

  const main = env.calls.slack[0].body;
  assert.match(main.text, /💳.*odevzdává doklad k platbě kartou …1234 – Vlčata/);
  assert.ok(!JSON.stringify(main.blocks).includes('⚠️'), 'karta je v listu Karty, sken je');
  const btns = main.blocks.find(b => b.type === 'actions').elements.map(e => e.action_id);
  assert.deepEqual(btns, ['proplaceni_prijmout', 'proplaceni_vratit']);
  assert.match(env.calls.mail[0].subject, /Doklad 2026-0001 k platbě kartou přijat/);
  assert.match(env.calls.mail[0].body, /Nic se ti proplácet nebude/);
  assert.ok(!/variabilním symbolem/.test(env.calls.mail[0].body));

  // Tlačítko pro proplacení (ze staré zprávy / podvržené) u karty nejde.
  click(env, 'schvalit', '2026-0001');
  assert.equal(r()[col(env, 'Stav')], 'Podáno');
  assert.match(env.calls.ephemeral.pop(), /nejde u žádosti 2026-0001 \(Karta\)/);

  env.calls.slack.length = 0;
  const maily = env.calls.mail.length;
  click(env, 'prijmout', '2026-0001');
  assert.equal(r()[col(env, 'Stav')], 'Doklad přijat');
  assert.equal(r()[col(env, 'Schválil')], 'Slack: hospodar (U1)');
  assert.equal(qrUploads(env).length, 0, 'žádné QR');
  assert.equal(env.calls.files.length, 0, 'u platby kartou se košilka nevystavuje');
  assert.equal(env.calls.mail.length, maily, 'po přijetí dokladu se žadateli nepíše');
  const update = env.calls.slack.find(c => c.method === 'chat.update');
  assert.deepEqual(update.body.blocks.find(b => b.type === 'actions').elements.map(e => e.action_id),
    ['proplaceni_ozfp']);
  assert.ok(env.calls.slack.some(c => /👌 \*Doklad přijat\*/.test(c.body.text || '')));

  // Ani ručně nastavené Schváleno se u karty nepáruje s Fio.
  env.sheet.getRange(row, col(env, 'Stav') + 1).setValue('Schváleno');
  env.ctx.syncFioPayments();
  assert.equal(r()[col(env, 'Stav')], 'Schváleno');
});

test('platba kartou: varování na neznámou kartu a chybějící sken, vrácení pošle e-mail', () => {
  const env = loadScript(PROPS, () => { throw new Error('Fio se nemá volat'); }, '',
    [['Poslední 4 číslice', 'Označení'], ['1234', 'Vlčata']]);
  submit(env, { 'E-mailová adresa': 'a@example.invalid', 'Jméno a Příjmení ': 'A', 'Způsob úhrady': KARTOU,
    'Která karta': '…9999', 'Celkem žádám o proplacení': '10', 'Oddíl': 'Roveři' });
  const blocks = JSON.stringify(env.calls.slack[0].body.blocks);
  assert.match(blocks, /Karta …9999 není v listu Karty/);
  assert.match(blocks, /Chybí sken dokladu/);
  assert.ok(!/Číslo účtu/.test(blocks), 'účet se u karty nekontroluje');
  click(env, 'vratit', '2026-0001');
  assert.equal(env.calls.mail.at(-1).subject, 'Doklad 2026-0001 k platbě kartou: Vráceno k doplnění');
  assert.match(env.calls.mail.at(-1).body, /doplň ho a pošli znovu/);
  // Po vrácení jde doklad znovu přijmout, varování ve zprávě zůstávají.
  click(env, 'prijmout', '2026-0001');
  assert.equal(env.sheet.data[1][col(env, 'Stav')], 'Doklad přijat');
  const upd = env.calls.slack.filter(c => c.method === 'chat.update').at(-1);
  assert.match(JSON.stringify(upd.body.blocks), /není v listu Karty/);
});

test('bez listu Karty se karta neověřuje a karta není povinná', () => {
  const env = loadScript(PROPS, () => { throw new Error(); });
  submit(env, { 'Jméno a Příjmení ': 'A', 'Způsob úhrady': KARTOU, 'Která karta': '…9999',
    'Celkem žádám o proplacení': '10' });
  submit(env, { 'Jméno a Příjmení ': 'B', 'Způsob úhrady': KARTOU, 'Celkem žádám o proplacení': '10' });
  assert.ok(!/není v listu/.test(JSON.stringify(env.calls.slack[0].body.blocks)));
  const druha = JSON.stringify(env.calls.slack[1].body.blocks);
  assert.ok(!/kart[ay] (neuvedena|vybran)/i.test(druha));
  assert.match(druha, /odevzdává doklad k platbě kartou · \*/);
});

test('košilka: e-mail na KOSILKA_EMAIL, složka z nastavení, znovu vystavená nahradí starou', () => {
  const env = loadScript(Object.assign({}, PROPS, { KOSILKA_EMAIL: 'ucetni@example.invalid',
    KOSILKA_FOLDER_ID: 'FOLDER1' }), () => { throw new Error(); });
  const row = submit(env, { 'E-mailová adresa': 'a@example.invalid', 'Jméno a Příjmení ': 'Petr <b>Test</b>',
    'Číslo účtu ': '19-2000145399/0800', 'Celkem žádám o proplacení': '50', 'Oddíl': 'Skauti' });
  click(env, 'schvalit', '2026-0001');
  assert.equal(env.calls.files[0].folder, 'FOLDER1');
  const m = env.calls.mail.find(x => x.to === 'ucetni@example.invalid');
  assert.match(m.subject, /Účetní košilka 2026-0001 – Petr <b>Test<\/b>, 50\sKč/);
  assert.equal(m.attachments[0].type, 'application/pdf');
  const html = pdfText(m.attachments[0]);
  assert.ok(html.includes('Petr &lt;b&gt;Test&lt;/b&gt;'), 'jméno je escapované');

  // Ručně z menu pro vybraný řádek: nová košilka, stará do koše.
  env.ctx.SpreadsheetApp.getActiveSheet = () => Object.assign({}, env.sheet, {
    getActiveRange: () => ({ getRow: () => row }) });
  env.ctx.SpreadsheetApp.getActive = ((orig) => () => Object.assign(orig(), { toast() {} }))(env.ctx.SpreadsheetApp.getActive);
  env.sheet.getRange(row, col(env, 'Košilka') + 1).setValue('https://drive.google.com/file/d/1StaraKosilka123/view');
  click(env, 'proplaceno', '2026-0001');
  assert.equal(env.calls.files.length, 1, 'proplacení košilku nevystaví znovu');
  env.ctx.coverSheetForActiveRow();
  assert.equal(env.calls.files.length, 2);
  assert.match(pdfText(env.calls.files[1].blob), /Proplaceno dne<\/th><td>11\. 12\. 2026/);
  assert.deepEqual(env.calls.trashed, [['1StaraKosilka123', true]]);
  assert.equal(env.sheet.data[row - 1][col(env, 'Košilka')], env.calls.files[1].url);
});

test('KOSILKA=false: žádné PDF; vrácení ani zamítnutí košilku nevystaví', () => {
  const env = loadScript(Object.assign({}, PROPS, { KOSILKA: 'false' }), () => { throw new Error(); });
  submit(env, { 'Jméno a Příjmení ': 'A', 'Číslo účtu ': '19-2000145399/0800', 'Celkem žádám o proplacení': '10' });
  click(env, 'schvalit', '2026-0001');
  click(env, 'proplaceno', '2026-0001');
  assert.equal(env.calls.files.length, 0);
  const env2 = loadScript(PROPS, () => { throw new Error(); });
  submit(env2, { 'Jméno a Příjmení ': 'A', 'Číslo účtu ': '19-2000145399/0800', 'Celkem žádám o proplacení': '10' });
  click(env2, 'vratit', '2026-0001');
  click(env2, 'zamitnout', '2026-0001');
  assert.equal(env2.calls.files.length, 0);
});

test('košilka z menu: jen pro schválené žádosti o proplacení, ne pro kartu', () => {
  const env = loadScript(PROPS, () => { throw new Error(); });
  const row = submit(env, { 'Jméno a Příjmení ': 'A', 'Číslo účtu ': '19-2000145399/0800',
    'Celkem žádám o proplacení': '10' });
  const row2 = submit(env, { 'Jméno a Příjmení ': 'B', 'Způsob úhrady': KARTOU, 'Celkem žádám o proplacení': '10' });
  let active = row;
  env.ctx.SpreadsheetApp.getActiveSheet = () => Object.assign({}, env.sheet, {
    getActiveRange: () => ({ getRow: () => active }) });
  env.ctx.coverSheetForActiveRow();
  assert.match(env.calls.dialogs.pop().alert, /až po schválení.*Podáno/);
  active = row2;
  env.ctx.coverSheetForActiveRow();
  assert.match(env.calls.dialogs.pop().alert, /jen k proplacení/);
  assert.equal(env.calls.files.length, 0);
});
