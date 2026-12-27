/**
 * Simulace pronájmů klubovny v Node.js s napodobenými Google službami:
 * setup → formulář správce → zpráva do Slacku → tlačítko Faktura vystavena →
 * doposlání po chybě → pondělní připomínka. Neověřuje skutečné chování
 * Google ani Slacku, jen logiku skriptu.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'apps-script', 'pronajmy-klubovny', 'src');
const FILES = ['Lib.js', 'Config.js', 'Slack.js', 'Sheet.js', 'Main.js', 'WebApp.js'];

const REZ_HEADERS = ['Timestamp', 'Email Address', 'Jméno', 'Jméno / Přezdívka', 'Příjezd', 'Odjezd',
  'Počet lidí', 'Jste členy Junáka?', 'Název', 'Typ akce', 'Kontaktní telefon', 'Poznámka',
  'Fakturační údaje (název, adresa, IČO)', 'Request #', 'Overall Status', '', '', 'Event Status'];

const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const plus = (dd, n) => new Date(dd.getFullYear(), dd.getMonth(), dd.getDate() + n);

function rezRow(id, prijezd, odjezd, nazev, stav = 'Complete', fakturace = 'Spolek Test, Ulice 1, IČO 12345678') {
  const r = new Array(REZ_HEADERS.length).fill('');
  r[1] = 'najemce@example.invalid'; r[2] = 'Jana Testová'; r[4] = prijezd; r[5] = odjezd;
  r[8] = nazev; r[12] = fakturace; r[13] = id; r[14] = stav;
  return r;
}

let sheetIds = 100;
function makeSheet(name, rows, formUrl = null) {
  const data = rows.map(r => r.slice());
  const raw = [];
  const cell = (r, c) => (data[r - 1] || [])[c - 1];
  const set = (r, c, v) => {
    while (data.length < r) data.push([]);
    data[r - 1][c - 1] = v;
  };
  const id = ++sheetIds;
  const range = (r, c, nr = 1, nc = 1) => ({
    getValues: () => Array.from({ length: nr }, (_, i) =>
      Array.from({ length: nc }, (_, j) => cell(r + i, c + j) ?? '')),
    getValue: () => cell(r, c) ?? '',
    setValue(v) {
      raw.push([r, c, v]);
      set(r, c, typeof v === 'string' && v[0] === "'" ? v.slice(1) : v);
      return this;
    },
    setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => set(r + i, c + j, v))); return this; },
    setFontWeight() { return this; }, setNumberFormat() { return this; }, setNote() { return this; }
  });
  const sheet = {
    data, raw,
    name,
    getName: () => sheet.name,
    setName(n) { sheet.name = n; return sheet; },
    getSheetId: () => id,
    getFormUrl: () => formUrl,
    getParent: () => ({ getUrl: () => 'https://docs.example.invalid/ss' }),
    getLastRow: () => data.length,
    getLastColumn: () => Math.max(0, ...data.map(r => r.length)),
    getMaxColumns: () => 40,
    getMaxRows: () => 1000,
    insertColumnAfter: () => {},
    setFrozenRows: () => {},
    getDataRange: () => range(1, 1, data.length, Math.max(0, ...data.map(r => r.length))),
    getRange: (a, b, c, d) => (typeof a === 'string' ? range(1, 1) : range(a, b, c, d))
  };
  return sheet;
}

function makeEnv({ props = {}, reservations = [], slackFails = false } = {}) {
  const calls = { slack: [], ephemeral: [], mail: [], triggers: [], toasts: [] };
  const reservationsSheet = makeSheet('Form Responses 1', [REZ_HEADERS, ...reservations]);
  const sheets = [makeSheet('List 1', [])];
  const ss = {
    getId: () => 'SS-PRONAJMY',
    getSheets: () => sheets.slice(),
    getSheetByName: n => sheets.find(s => s.getName() === n) || null,
    insertSheet: n => { const s = makeSheet(n, []); sheets.push(s); return s; },
    toast: (m) => calls.toasts.push(m),
    setSpreadsheetTimeZone: (tz) => { calls.timeZone = tz; }
  };
  const allProps = { SLACK_BOT_TOKEN: 'xoxb-test', SLACK_CHANNEL_ID: 'C1', SLACK_VERIFICATION_TOKEN: 'vt',
    SLACK_TEAM_ID: 'T1', SLACK_INVOICER_IDS: 'U1', RESERVATIONS_SHEET_ID: 'REZ', ADMIN_EMAIL: 'admin@example.invalid',
    ...props };

  let form = null;
  const builder = (item) => {
    const b = {
      setTitle(t) { item.title = t; return b; }, setHelpText() { return b; },
      setChoiceValues(v) { item.choices = v.slice(); return b; },
      setRequired() { return b; }, setValidation() { return b; }
    };
    return b;
  };
  const makeForm = () => {
    const items = [];
    const add = type => () => { const it = { type, title: '', choices: [] }; items.push(it); return builder(it); };
    return {
      items,
      getId: () => 'FORM1',
      getPublishedUrl: () => 'https://forms.example.invalid/FORM1/viewform',
      getEditUrl: () => 'https://forms.example.invalid/FORM1/edit',
      setDescription() {}, setConfirmationMessage() {},
      addListItem: add('LIST'), addTextItem: add('TEXT'), addDateItem: add('DATE'),
      addParagraphTextItem: add('PARAGRAPH'),
      getItems: type => items.filter(it => it.type === type).map(it => ({
        getTitle: () => it.title,
        asListItem: () => ({ setChoiceValues: v => { it.choices = v.slice(); } })
      })),
      setDestination(type, id) {
        assert.equal(id, 'SS-PRONAJMY');
        const headers = ['Časová značka', ...items.map(it => it.title)];
        sheets.push(makeSheet('Odpovědi formuláře 1', [headers], 'https://forms.example.invalid/FORM1'));
      }
    };
  };
  const validation = { setHelpText() { return validation; }, requireNumberGreaterThanOrEqualTo() { return validation; },
    build: () => ({}) };
  const triggerBuilder = (name) => {
    const t = { name, kind: [] };
    const b = new Proxy({}, { get: (_, k) => (k === 'create'
      ? () => { calls.triggers.push(t); return { getHandlerFunction: () => name }; }
      : (...a) => { t.kind.push(k + (a.length && typeof a[0] !== 'object' ? '(' + a.join(',') + ')' : '')); return b; }) });
    return b;
  };

  let ts = 1000;
  const ctx = {
    console: { error() {}, log() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...allProps }),
      setProperty: (k, v) => { allProps[k] = v; }
    }) },
    SpreadsheetApp: {
      getActive: () => ss,
      openById: id => { assert.equal(id, 'REZ'); return { getSheets: () => [reservationsSheet], getSheetByName: () => reservationsSheet }; },
      flush: () => {},
      getUi: () => ({})
    },
    FormApp: {
      create: () => (form = makeForm()),
      openById: id => { assert.equal(id, 'FORM1'); return form; },
      ItemType: { LIST: 'LIST' },
      DestinationType: { SPREADSHEET: 'SPREADSHEET' },
      createTextValidation: () => validation
    },
    ScriptApp: {
      getProjectTriggers: () => calls.triggers.map(t => ({ getHandlerFunction: () => t.name, t })),
      deleteTrigger: x => { calls.triggers.splice(calls.triggers.indexOf(x.t), 1); },
      newTrigger: triggerBuilder,
      WeekDay: { MONDAY: 'MONDAY' }
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'Europe/Prague' },
    MailApp: { sendEmail: (to, subject, body) => calls.mail.push({ to, subject, body }) },
    ContentService: { createTextOutput: t => ({ text: t }) },
    UrlFetchApp: {
      fetch(url, opts) {
        if (url.startsWith('https://hooks.slack.com/')) {
          calls.ephemeral.push(JSON.parse(opts.payload).text);
          return { getResponseCode: () => 200, getContentText: () => 'ok' };
        }
        assert.ok(url.startsWith('https://slack.com/api/'), url);
        assert.equal(opts.headers.Authorization, 'Bearer xoxb-test');
        const method = url.split('/').pop();
        const body = JSON.parse(opts.payload);
        if (env.slackFails) {
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ ok: false, error: 'not_in_channel' }) };
        }
        const tsv = '1765.' + (++ts);
        calls.slack.push({ method, body, ts: tsv });
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ ok: true, ts: tsv }) };
      }
    }
  };
  vm.createContext(ctx);
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f });
  const env = { ctx, ss, calls, props: allProps, reservationsSheet, slackFails, form: () => form };
  return env;
}

const pronajmy = env => env.ss.getSheetByName('Pronájmy');
const col = (env, name) => pronajmy(env).data[0].indexOf(name);
const rezervaceChoices = env => env.form().items.find(it => it.title === 'Rezervace').choices;

function submit(env, answers, when = new Date()) {
  const sheet = pronajmy(env);
  const headers = sheet.data[0];
  const row = sheet.data.length + 1;
  headers.forEach((h, i) => {
    const v = h === 'Časová značka' ? when : answers[h];
    if (v !== undefined) sheet.getRange(row, i + 1).setValue(v);
  });
  env.ctx.onFormSubmit({ range: sheet.getRange(row, 1) });
  return row;
}
/** Rozsah v e.range potřebuje getSheet() a getRow(). */
function withSheet(env) {
  const sheet = pronajmy(env);
  const orig = sheet.getRange;
  sheet.getRange = (...a) => Object.assign(orig(...a), { getSheet: () => sheet, getRow: () => a[0] });
}

function click(env, ts, userId = 'U1', blocks = null, actionId = 'pronajmy_faktura_vystavena') {
  const msg = env.calls.slack.find(c => c.method === 'chat.postMessage' && c.ts === ts);
  return env.ctx.doPost({ parameter: { payload: JSON.stringify({
    type: 'block_actions', token: 'vt', team: { id: 'T1' }, channel: { id: 'C1' },
    user: { id: userId, name: userId === 'U1' ? 'hospodar' : 'nekdo' },
    message: { ts, blocks: blocks || (msg ? msg.body.blocks : []) },
    response_url: 'https://hooks.slack.com/actions/x',
    actions: [{ action_id: actionId, value: '123' }]
  }) } });
}

function setupEnv(opts) {
  const t = today();
  const env = makeEnv({ reservations: [
    rezRow(123, plus(t, -3), plus(t, -1), 'Výprava Vlčat'),
    rezRow(124, plus(t, -10), plus(t, -8), 'Soukromá oslava'),
    rezRow(125, plus(t, -3), plus(t, -1), 'Zamítnutá', 'Declined'),
    rezRow(126, plus(t, -200), plus(t, -198), 'Dávno'),
    rezRow(127, plus(t, -5), plus(t, -4), 'Vzorec', 'Complete_', '=HYPERLINK("https://zlo.invalid")')
  ], ...opts });
  env.ctx.setup();
  withSheet(env);
  return env;
}

const ANSWERS = {
  'Elektroměr VT1 – začátek': '1000', 'Elektroměr VT1 – konec': '1012.5',
  'Elektroměr NT2 – začátek': '500', 'Elektroměr NT2 – konec': '503',
  'Počet osobonocí': '20', 'Skutečný příjezd': '', 'Skutečný odjezd': '', 'Poznámka': ''
};

test('setup založí ceník, formulář, list Pronájmy, nabídku rezervací a triggery', () => {
  const env = setupEnv();
  assert.equal(env.props.FORM_ID, 'FORM1');
  assert.equal(env.calls.timeZone, 'Europe/Prague');
  assert.ok(pronajmy(env), 'list s odpověďmi je přejmenovaný na Pronájmy');
  assert.deepEqual(env.ss.getSheetByName('Ceník').data[1].slice(1), [8, 6, 65]);
  const headers = pronajmy(env).data[0];
  assert.ok(headers.includes('Rezervace') && headers.includes('Faktura vystavena dne') && headers.includes('Slack ts'));
  const choices = rezervaceChoices(env);
  assert.equal(choices.length, 4);
  assert.match(choices[0], /^#123 · Výprava Vlčat · /);
  assert.match(choices[1], /^#127 · Vzorec · /);
  assert.match(choices[2], /^#124 · Soukromá oslava · /);
  assert.equal(choices[3], 'Bez rezervace');
  assert.deepEqual(env.calls.triggers.map(t => t.name).sort(),
    ['catchUpRentals', 'onFormSubmit', 'refreshReservationChoices', 'weeklyReminder']);
  env.ctx.setup();
  assert.equal(env.calls.triggers.length, 4, 'opakovaný setup triggery nezdvojí');
  assert.equal(env.ss.getSheets().filter(s => s.getFormUrl()).length, 1, 'a nezaloží druhý formulář');
});

test('celý tok: formulář → Slack → Faktura vystavena', () => {
  const env = setupEnv();
  const row = submit(env, { ...ANSWERS, Rezervace: rezervaceChoices(env)[0] });
  const r = pronajmy(env).data[row - 1];
  assert.equal(r[col(env, 'Request #')], '123');
  assert.equal(r[col(env, 'Akce')], 'Výprava Vlčat');
  assert.equal(r[col(env, 'E-mail nájemce')], 'najemce@example.invalid');
  assert.match(r[col(env, 'Fakturační údaje')], /IČO 12345678/);
  assert.equal(r[col(env, 'Cena (Kč)')], 12.5 * 8 + 3 * 6 + 20 * 65);
  assert.equal(r[col(env, 'Upozornění')], '');
  assert.equal(r[col(env, 'Slack ts')], '1765.1001');
  assert.ok(pronajmy(env).raw.some(([, c, v]) => c === col(env, 'Slack ts') + 1 && v === "'1765.1001"),
    'ts se zapisuje jako text');

  const post = env.calls.slack.find(c => c.method === 'chat.postMessage');
  assert.equal(post.body.channel, 'C1');
  assert.match(post.body.blocks[0].text.text, /Výprava Vlčat \(#123\)/);
  assert.match(post.body.blocks[0].text.text, /1 418 Kč/);
  assert.ok(!JSON.stringify(post.body).includes('IČO'), 'fakturační údaje nejdou do Slacku');
  assert.match(JSON.stringify(post.body), new RegExp('range=A' + row));

  assert.ok(!rezervaceChoices(env).some(c => c.startsWith('#123 ')), 'zapsaná rezervace z nabídky zmizí');

  click(env, '1765.1001');
  assert.match(r[col(env, 'Faktura vystavil')], /Slack: hospodar \(U1\)/);
  assert.equal(Object.prototype.toString.call(r[col(env, 'Faktura vystavena dne')]), '[object Date]');
  const upd = env.calls.slack.find(c => c.method === 'chat.update');
  assert.equal(upd.body.ts, '1765.1001');
  assert.ok(!JSON.stringify(upd.body.blocks).includes('pronajmy_faktura_vystavena'), 'tlačítko zmizí');
  assert.match(JSON.stringify(upd.body.blocks), /✅ Faktura vystavena: @hospodar/);

  click(env, '1765.1001');
  assert.match(env.calls.ephemeral.pop(), /už je označená jako vystavená \(Slack: hospodar \(U1\)/);
  assert.equal(env.calls.slack.filter(c => c.method === 'chat.update').length, 1);
});

test('Faktura odeslána: zapíše jen datum odeslání a druhé tlačítko nechá', () => {
  const ODESLANA = 'pronajmy_faktura_odeslana';
  const env = setupEnv();
  const row = submit(env, { ...ANSWERS, Rezervace: rezervaceChoices(env)[0] });
  const r = pronajmy(env).data[row - 1];
  const updates = () => env.calls.slack.filter(c => c.method === 'chat.update');

  click(env, '1765.1001', 'U9', null, ODESLANA);
  assert.equal(r[col(env, 'Faktura odeslána dne')] ?? '', '', 'bez oprávnění se nezapíše');
  assert.match(env.calls.ephemeral.pop(), /tvoje Slack ID: U9/);

  click(env, '1765.1001', 'U1', null, ODESLANA);
  assert.equal(Object.prototype.toString.call(r[col(env, 'Faktura odeslána dne')]), '[object Date]');
  assert.equal(r[col(env, 'Faktura vystavil')] ?? '', '');
  assert.equal(r[col(env, 'Faktura vystavena dne')] ?? '', '');
  const po = updates()[0].body.blocks;
  assert.ok(!JSON.stringify(po).includes(ODESLANA), 'použité tlačítko zmizí');
  assert.ok(JSON.stringify(po).includes('pronajmy_faktura_vystavena'), 'druhé zůstane');
  assert.match(JSON.stringify(po), /✅ Faktura odeslána: @hospodar/);

  click(env, '1765.1001', 'U1', po);
  const konec = JSON.stringify(updates()[1].body.blocks);
  assert.match(konec, /✅ Faktura odeslána: @hospodar.*✅ Faktura vystavena: @hospodar/);
  assert.ok(konec.includes('pronajmy_odkaz'), 'odkaz na řádek zůstane');

  click(env, '1765.1001', 'U1', null, ODESLANA);
  assert.match(env.calls.ephemeral.pop(), /už je označená jako odeslaná \(\d/);
  assert.equal(updates().length, 2);
});

test('setup doplní sloupec Faktura odeslána dne na konec staršího listu', () => {
  const env = setupEnv();
  const headers = pronajmy(env).data[0];
  assert.equal(headers.pop(), 'Faktura odeslána dne');
  const puvodni = headers.slice();
  env.ctx.setup();
  assert.deepEqual([...pronajmy(env).data[0]], [...puvodni, 'Faktura odeslána dne']);
});

test('kliknutí bez oprávnění nic nezapíše a řekne Slack ID', () => {
  const env = setupEnv();
  const row = submit(env, { ...ANSWERS, Rezervace: rezervaceChoices(env)[0] });
  click(env, '1765.1001', 'U9');
  assert.equal(pronajmy(env).data[row - 1][col(env, 'Faktura vystavena dne')] ?? '', '');
  assert.match(env.calls.ephemeral[0], /hospodář nebo pověřená osoba\. \(tvoje Slack ID: U9\)/);
  env.ctx.doPost({ parameter: { payload: JSON.stringify({ type: 'block_actions', token: 'spatny',
    user: { id: 'U1' }, actions: [] }) } });
  assert.equal(env.calls.ephemeral.length, 1, 'neověřený požadavek nedostane odpověď');
});

test('bez rezervace a dvakrát stejná rezervace: zpráva odejde s upozorněním', () => {
  const env = setupEnv();
  const volba = rezervaceChoices(env)[0];
  submit(env, { ...ANSWERS, Rezervace: volba });
  const row2 = submit(env, { ...ANSWERS, Rezervace: volba }); // formulář otevřený ze dřívějška
  assert.match(pronajmy(env).data[row2 - 1][col(env, 'Upozornění')], /už je záznam na řádku 2/);
  const row3 = submit(env, { ...ANSWERS, Rezervace: 'Bez rezervace', 'Skutečný příjezd': plus(today(), -2),
    'Skutečný odjezd': plus(today(), -1) });
  const posts = env.calls.slack.filter(c => c.method === 'chat.postMessage');
  assert.equal(posts.length, 3);
  assert.match(posts[2].body.blocks.map(b => JSON.stringify(b)).join(), /fakturační údaje doplň ručně/);
  assert.equal(pronajmy(env).data[row3 - 1][col(env, 'Request #')], '');
});

test('text z rezervace, který vypadá jako vzorec, se zapíše jako text', () => {
  const env = setupEnv();
  const volba = rezervaceChoices(env).find(c => c.startsWith('#127 '));
  const row = submit(env, { ...ANSWERS, Rezervace: volba });
  const fakt = col(env, 'Fakturační údaje') + 1;
  const zapis = pronajmy(env).raw.find(([r, c]) => r === row && c === fakt);
  assert.equal(zapis[2], '\'=HYPERLINK("https://zlo.invalid")');
});

test('výpadek Slacku: chyba v tabulce, jeden e-mail, doposlání každou hodinu', () => {
  const env = setupEnv();
  env.slackFails = true;
  const row = submit(env, { ...ANSWERS, Rezervace: rezervaceChoices(env)[0] });
  const r = pronajmy(env).data[row - 1];
  assert.match(r[col(env, 'Chyba')], /not_in_channel/);
  assert.equal(r[col(env, 'Slack ts')] ?? '', '');
  assert.equal(env.calls.mail.length, 1);
  assert.equal(r[col(env, 'Request #')], '123', 'výpočet se zapsal i bez Slacku');

  env.ctx.catchUpRentals();
  assert.equal(env.calls.mail.length, 1, 'stejná chyba podruhé e-mail neposílá');

  env.slackFails = false;
  assert.equal(env.ctx.catchUpRentals(), 1);
  assert.equal(r[col(env, 'Slack ts')], '1765.1001');
  assert.equal(r[col(env, 'Chyba')], '');
  assert.equal(env.ctx.catchUpRentals(), 0, 'podruhé už nic neposílá');
});

test('pondělní připomínka: staré nevystavené faktury a nedoručené zprávy', () => {
  const env = setupEnv();
  const choices = rezervaceChoices(env);
  submit(env, { ...ANSWERS, Rezervace: choices[0] }, plus(today(), -9)); // stará, bez faktury
  submit(env, { ...ANSWERS, Rezervace: choices[1] }, plus(today(), -9)); // stará, vystavená
  click(env, '1765.1002');
  submit(env, { ...ANSWERS, Rezervace: choices[2] }); // čerstvá
  env.slackFails = true;
  submit(env, { ...ANSWERS, Rezervace: 'Bez rezervace' }, plus(today(), -9)); // neodeslaná
  env.slackFails = false;

  const text = env.ctx.weeklyReminder();
  assert.match(text, /bez vystavené faktury \(starší než 7 dní\): 1\*/);
  assert.match(text, /Výprava Vlčat>, .*, 1 418 Kč, 9 dní/);
  assert.match(text, /K 1 záznamům se nepodařilo poslat zprávu/);
  const last = env.calls.slack[env.calls.slack.length - 1];
  assert.equal(last.method, 'chat.postMessage');
  assert.equal(last.body.text, text);
});
