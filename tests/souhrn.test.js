/**
 * Týdenní souhrn do Slacku a hodinové párování z Fio (chyby z triggeru, souběh s tlačítkem).
 * Google služby jsou napodobené; ověřuje se jen logika skriptu.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HEADERS = ['Časová značka', 'Jméno a Příjmení', 'Celkem žádám o proplacení', 'Oddíl', 'Způsob úhrady'];
const KARTOU = 'Střediskovou kartou – jen odevzdávám doklad';
const VLASTNI = 'Vlastními penězi – žádám o proplacení';

function makeSheet(rows) {
  const data = [HEADERS.slice()].concat(rows.map(r => r.slice()));
  const cell = (r, c) => (data[r - 1] || [])[c - 1];
  const set = (r, c, v) => { while (data.length < r) data.push([]); data[r - 1][c - 1] = v; };
  const width = () => Math.max(...data.map(r => r.length));
  const sheet = {
    data,
    getName: () => 'Odpovědi formuláře 1',
    getSheetId: () => 42,
    getParent: () => ({ getUrl: () => 'https://docs.example.invalid/ss' }),
    getLastRow: () => data.length,
    getLastColumn: () => width(),
    getMaxColumns: () => 40,
    insertColumnAfter: () => {},
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) =>
        Array.from({ length: nc }, (_, j) => cell(r + i, c + j) ?? '')),
      getValue: () => cell(r, c) ?? '',
      setValue(v) { set(r, c, v); return this; },
      setFontWeight() { return this; }
    })
  };
  return sheet;
}

function load(props, rows, fetchHandler) {
  const sheet = makeSheet(rows);
  const calls = { slack: [], mail: [], toasts: [], cache: {} };
  const ctx = {
    console: { log() {}, error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => props }) },
    SpreadsheetApp: {
      getActive: () => ({ getSheetByName: n => (n === 'Karty' ? null : sheet), toast: m => calls.toasts.push(m) }),
      flush: () => {}
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => calls.cache[k] || null, put: (k, v) => { calls.cache[k] = v; } }) },
    Utilities: { formatDate: (d, tz, f) => (f === 'yyyy-MM-dd' ? '2026-12-14' : '14. 12. 2026') },
    Logger: { log() {} },
    Session: { getActiveUser: () => ({ getEmail: () => '' }) },
    MailApp: { sendEmail: (a, b, c) => calls.mail.push(typeof a === 'string' ? { to: a, subject: b, body: c } : a) },
    UrlFetchApp: {
      fetch(url, opts) {
        if (url.startsWith('https://slack.com/api/')) {
          calls.slack.push({ method: url.split('/').pop(), body: JSON.parse(opts.payload) });
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ ok: true, ts: '1.1' }) };
        }
        return fetchHandler(url, opts);
      }
    }
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'apps-script', 'src');
  for (const f of ['Lib.js', 'Config.js', 'Slack.js', 'Sheet.js', 'Fio.js', 'Main.js', 'Souhrn.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  }
  // Správní sloupce za odpověďmi formuláře.
  const cols = ctx.ensureAdminColumns(sheet);
  return { ctx, sheet, calls, cols };
}

const PROPS = { SLACK_BOT_TOKEN: 'xoxb-test', SLACK_CHANNEL_ID: 'C1', ADMIN_EMAIL: 'admin@example.invalid',
  FIO_TOKEN: 'fio-test' };

/** Zapíše správní hodnoty do řádku (2 = první žádost). */
function admin(env, row, values) {
  for (const [name, v] of Object.entries(values)) env.sheet.getRange(row, env.cols[name]).setValue(v);
}

test('souhrn: neproplacené po skupinách, chybějící OZ/FP, bez zaúčtovaných a karet v neproplacených', () => {
  const env = load(PROPS, [
    ['1.12.2026 10:00:00', 'Jana Nováková', '1 200', 'Vlčata', VLASTNI], // 2 Schváleno, bez OZ/FP
    ['5.12.2026 10:00:00', 'Petr Svoboda', '300,50', 'Skauti', VLASTNI], // 3 Podáno
    ['2.12.2026 10:00:00', 'Eva Malá', '99', 'Světlušky', VLASTNI], // 4 Vráceno
    ['1.11.2026 10:00:00', 'Karel Starý', '500', 'Středisko', VLASTNI], // 5 Zaúčtováno – nikde
    ['3.12.2026 10:00:00', 'Lída Kartová', '450', 'Skautky', KARTOU], // 6 Doklad přijat, bez OZ/FP
    ['4.12.2026 10:00:00', 'Ota Hotový', '700', 'Skauti', VLASTNI], // 7 Proplaceno, OZ/FP založené
    ['6.12.2026 10:00:00', 'Zdena Nová', '80', 'Vlčata', KARTOU] // 8 Podáno, karta – nic
  ]);
  admin(env, 2, { ID: '2026-0043', Stav: 'Schváleno', 'Schváleno dne': '2026-12-04' });
  admin(env, 3, { ID: '2026-0044', Stav: 'Podáno' });
  admin(env, 4, { ID: '2026-0045', Stav: 'Vráceno k doplnění' });
  admin(env, 5, { ID: '2026-0010', Stav: 'Zaúčtováno', 'Schváleno dne': '2026-11-02' });
  admin(env, 6, { ID: '2026-0046', Stav: 'Doklad přijat', 'Schváleno dne': '2026-12-13' });
  admin(env, 7, { ID: '2026-0047', Stav: 'Proplaceno', 'Schváleno dne': '2026-12-05',
    'OZ/FP založil': 'Slack: jana (U1)', 'OZ/FP založeno dne': '2026-12-06' });
  admin(env, 8, { ID: '2026-0048', Stav: 'Podáno' });

  const s = env.ctx.buildWeeklySummary(env.ctx.readSummaryItems_(env.ctx.getConfig()), new Date(2026, 11, 14, 8, 15));
  assert.equal(s.neproplaceno, 3);
  assert.equal(s.bezOzfp, 2);
  const t = s.text;
  assert.match(t, /Týdenní souhrn dokladů\* · 14\. 12\. 2026/);
  assert.match(t, /Neproplacené žádosti: 3\* \(celkem 1\u00a0599,50\u00a0Kč\)/);
  assert.match(t, /_Schváleno, čeká na platbu: 1 \(1\u00a0200\u00a0Kč\)_\n• <https:\/\/docs\.example\.invalid\/ss#gid=42&range=A2\|2026-0043> · Jana Nováková · 1\u00a0200\u00a0Kč · Vlčata · schváleno 4\. 12\. 2026 \(10 dní\)/);
  assert.match(t, /_Čeká na schválení: 1 \(300,50\u00a0Kč\)_\n• .*2026-0044.* · podáno 5\. 12\. 2026 \(9 dní\)/);
  assert.match(t, /_Vráceno k doplnění, čeká na žadatele: 1 \(99\u00a0Kč\)_/);
  assert.match(t, /Bez založeného OZ\/FP: 2\*/);
  assert.match(t, /2026-0046> · Lída Kartová · 450\u00a0Kč · Skautky · karta, přijato 13\. 12\. 2026 \(1 den\)/);
  assert.doesNotMatch(t, /2026-0010|2026-0047|2026-0048/, 'zaúčtované, hotové OZ/FP a karta v Podáno se neuvádějí');
  assert.match(t, /2026-0043> · Jana Nováková · 1\u00a0200\u00a0Kč · Vlčata · schváleno 4\. 12\. 2026 \(10 dní\)\n• .*2026-0046>/);
  // Pořadí v OZ/FP: nejdřív nejstarší schválení.
  assert.ok(t.indexOf('2026-0043>') < t.indexOf('2026-0046>'));
});

test('souhrn: prázdný stav a zkrácení dlouhého seznamu', () => {
  const ctx = load(PROPS, []).ctx;
  const prazdny = ctx.buildWeeklySummary([], new Date(2026, 11, 14));
  assert.match(prazdny.text, /Neproplacené žádosti:\* žádné ✅/);
  assert.match(prazdny.text, /Bez založeného OZ\/FP:\* žádné ✅/);

  const items = Array.from({ length: 5 }, (_, i) => ({ id: '2026-000' + i, typ: 'Proplacení', stav: 'Podáno',
    jmeno: 'X <b>', castka: NaN, oddil: '', podano: 'neznámé' }));
  const t = ctx.buildWeeklySummary(items, new Date(2026, 11, 14), { maxPolozek: 2 }).text;
  assert.match(t, /• 2026-0000 · X &lt;b&gt; · částka neuvedena · -\n• 2026-0001 /);
  assert.match(t, /… a dalších 3 \(viz tabulka\)/);
});

test('weeklySummary: pošle do Slacku, SOUHRN_CHANNEL_ID přesměruje, SOUHRN=false vypne trigger', () => {
  const env = load(Object.assign({}, PROPS, { SOUHRN_CHANNEL_ID: 'C9' }), []);
  env.ctx.weeklySummary({ triggerUid: 't1' });
  assert.equal(env.calls.slack.length, 1);
  assert.equal(env.calls.slack[0].body.channel, 'C9');
  assert.match(env.calls.slack[0].body.text, /Týdenní souhrn/);

  const off = load(Object.assign({}, PROPS, { SOUHRN: 'false' }), []);
  off.ctx.weeklySummary({ triggerUid: 't1' });
  assert.equal(off.calls.slack.length, 0);
  off.ctx.weeklySummary(); // z menu i tak pošle
  assert.equal(off.calls.slack.length, 1);
  assert.equal(off.calls.slack[0].body.channel, 'C1');
  assert.match(off.calls.toasts[0], /Souhrn odeslán/);
});

test('Fio z triggeru: chyba jde správci nejvýš jednou za 6 h a vyhodí se dál', () => {
  const env = load(PROPS, [['1.12.2026 10:00:00', 'Jana', '100', 'Vlčata', VLASTNI]],
    () => ({ getResponseCode: () => 401, getContentText: () => '' }));
  admin(env, 2, { ID: '2026-0043', VS: '20260043', Stav: 'Schváleno' });
  assert.throws(() => env.ctx.syncFioPayments({ triggerUid: 't' }), /HTTP 401/);
  assert.throws(() => env.ctx.syncFioPayments({ triggerUid: 't' }), /HTTP 401/);
  assert.equal(env.calls.mail.length, 1);
  assert.match(env.calls.mail[0].subject, /Párování plateb z Fio selhalo/);
  assert.doesNotMatch(env.calls.mail[0].body, /fio-test/, 'token se do e-mailu nedostane');
});

test('Fio z menu: bez tokenu jen hláška, bez schválených žádostí se banky neptá', () => {
  const bez = load({ SLACK_BOT_TOKEN: 'x', SLACK_CHANNEL_ID: 'C1' }, [], () => { throw new Error('nevolat'); });
  bez.ctx.syncFioPayments();
  assert.match(bez.calls.toasts[0], /Chybí FIO_TOKEN/);

  const nic = load(PROPS, [['1.12.2026 10:00:00', 'Jana', '100', 'Vlčata', VLASTNI]], () => { throw new Error('nevolat'); });
  admin(nic, 2, { ID: '2026-0043', VS: '20260043', Stav: 'Podáno' });
  nic.ctx.syncFioPayments();
  assert.match(nic.calls.toasts[0], /Žádná schválená žádost/);
});

test('Fio: žádost označenou mezitím ručně nepřepíše', () => {
  let env;
  env = load(PROPS, [['1.12.2026 10:00:00', 'Jana', '100', 'Vlčata', VLASTNI]], () => {
    // Během stahování z Fio někdo klikne na „Označit jako proplacené“.
    admin(env, 2, { Stav: 'Proplaceno', 'Proplaceno dne': '2026-12-13' });
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ accountStatement: { transactionList: {
      transaction: [{ column22: { value: 555 }, column0: { value: '2026-12-12+0100' }, column1: { value: -100 },
        column5: { value: '20260043' } }] } } }) };
  });
  admin(env, 2, { ID: '2026-0043', VS: '20260043', Stav: 'Schváleno' });
  env.ctx.syncFioPayments();
  const row = env.sheet.data[1];
  assert.equal(row[env.cols['Proplaceno dne'] - 1], '2026-12-13');
  assert.equal(row[env.cols['Fio ID pohybu'] - 1] ?? '', '');
  assert.match(env.calls.toasts[0], /Spárováno plateb: 0/);
  assert.equal(env.calls.mail.length, 0, 'žadatel nedostane druhý e-mail');
});
