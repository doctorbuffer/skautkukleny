const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../apps-script/pronajmy-klubovny/src/Lib.js');

const d = (y, m, day) => new Date(y, m - 1, day);

const REZ_HEADERS = ['Timestamp', 'Email Address', 'Jméno', 'Jméno / Přezdívka', 'Příjezd', 'Odjezd',
  'Počet lidí', 'Jste členy Junáka?', 'Název', 'Typ akce', 'Kontaktní telefon', 'Poznámka',
  'Fakturační údaje (název, adresa, IČO)', 'Request #', 'Overall Status', '', '', 'Event Status'];

function rezRow({ id, stav = 'Complete', prijezd, odjezd, nazev = 'Akce', jmeno = 'Jana Testová',
  email = 'jana@example.invalid', fakturace = 'Spolek Test, Ulice 1, 500 00 Město, IČO 12345678' }) {
  const r = new Array(REZ_HEADERS.length).fill('');
  r[1] = email; r[2] = jmeno; r[4] = prijezd; r[5] = odjezd; r[8] = nazev; r[12] = fakturace;
  r[13] = id; r[14] = stav;
  return r;
}

test('toDate zvládá Date, český, americký i ISO zápis', () => {
  assert.deepEqual(L.toDate(new Date(2026, 3, 17, 15, 30)), d(2026, 4, 17));
  assert.deepEqual(L.toDate('17. 4. 2026'), d(2026, 4, 17));
  assert.deepEqual(L.toDate('4/17/2026'), d(2026, 4, 17));
  assert.deepEqual(L.toDate('2026-04-17'), d(2026, 4, 17));
  assert.equal(L.toDate('31. 2. 2026'), null);
  assert.equal(L.toDate(''), null);
});

test('formatTerm', () => {
  assert.equal(L.formatTerm(d(2026, 4, 17), d(2026, 4, 19)), '17.–19. 4. 2026');
  assert.equal(L.formatTerm(d(2026, 4, 30), d(2026, 5, 2)), '30. 4. – 2. 5. 2026');
  assert.equal(L.formatTerm(d(2026, 12, 30), d(2027, 1, 2)), '30. 12. 2026 – 2. 1. 2027');
  assert.equal(L.formatTerm(d(2026, 4, 17), d(2026, 4, 17)), '17. 4. 2026');
  assert.equal(L.formatTerm(null, null), 'neznámý termín');
});

test('parseNumber a formatCzk', () => {
  assert.equal(L.parseNumber('1 234,5'), 1234.5);
  assert.equal(L.parseNumber('1234.5'), 1234.5);
  assert.equal(L.parseNumber(12), 12);
  assert.ok(Number.isNaN(L.parseNumber('')));
  assert.ok(Number.isNaN(L.parseNumber('abc')));
  assert.equal(L.formatCzk(1234), '1 234 Kč');
  assert.equal(L.formatCzk(1234.5), '1 234,50 Kč');
});

test('isApproved bere Complete i Complete_', () => {
  assert.ok(L.isApproved('Complete'));
  assert.ok(L.isApproved(' complete_ '));
  assert.ok(!L.isApproved('In progress'));
  assert.ok(!L.isApproved('Declined'));
  assert.ok(!L.isApproved('Cancelled'));
});

test('parseReservations čte sloupce podle názvů a hlídá povinné', () => {
  const res = L.parseReservations([REZ_HEADERS,
    rezRow({ id: 123, prijezd: '4/17/2026', odjezd: '4/19/2026', nazev: 'Výprava  Vlčat' }),
    rezRow({ id: '', prijezd: '4/17/2026', odjezd: '4/19/2026' })]);
  assert.equal(res.length, 1);
  assert.equal(res[0].requestId, '123');
  assert.equal(res[0].nazev, 'Výprava Vlčat');
  assert.equal(res[0].jmeno, 'Jana Testová', 'Jméno, ne Jméno / Přezdívka');
  assert.equal(res[0].email, 'jana@example.invalid');
  assert.match(res[0].fakturace, /IČO 12345678/);
  assert.ok(res[0].schvalena);
  assert.deepEqual(res[0].prijezd, d(2026, 4, 17));
  assert.throws(() => L.parseReservations([['Příjezd', 'Odjezd']]), /Request #/);
});

test('reservationChoices: jen schválené, v okně, bez už zapsaných, nejnovější nahoře', () => {
  const dnes = d(2026, 12, 13);
  const rez = L.parseReservations([REZ_HEADERS,
    rezRow({ id: 1, prijezd: d(2026, 12, 5), odjezd: d(2026, 12, 7), nazev: 'Starší' }),
    rezRow({ id: 2, prijezd: d(2026, 12, 11), odjezd: d(2026, 12, 13), nazev: 'Novější' }),
    rezRow({ id: 3, prijezd: d(2026, 12, 11), odjezd: d(2026, 12, 13), stav: 'Declined' }),
    rezRow({ id: 4, prijezd: d(2026, 9, 1), odjezd: d(2026, 9, 3), nazev: 'Mimo okno' }),
    rezRow({ id: 5, prijezd: d(2026, 12, 19), odjezd: d(2026, 12, 20), nazev: 'Za 7 dní' }),
    rezRow({ id: 6, prijezd: d(2026, 12, 25), odjezd: d(2026, 12, 27), nazev: 'Za 14 dní' }),
    rezRow({ id: 7, prijezd: d(2026, 12, 1), odjezd: d(2026, 12, 2), nazev: 'Už zapsaná' })]);
  assert.deepEqual(L.reservationChoices(rez, dnes, ['7']), [
    '#5 · Za 7 dní · 19.–20. 12. 2026',
    '#2 · Novější · 11.–13. 12. 2026',
    '#1 · Starší · 5.–7. 12. 2026',
    'Bez rezervace'
  ]);
});

test('parseChoice', () => {
  assert.deepEqual(L.parseChoice('#123 · Akce · 17.–19. 4. 2026'), { kind: 'reservation', requestId: '123' });
  assert.deepEqual(L.parseChoice('Bez rezervace'), { kind: 'none' });
  assert.equal(L.parseChoice('něco').kind, 'unknown');
});

test('pickRate vybírá sazby platné k datu příjezdu', () => {
  const rates = L.parseRates([['Platí od', 'VT1', 'NT2', 'Osobonoc'],
    [d(2000, 1, 1), 8, 6, 65], [d(2027, 1, 1), '9,5', 7, 70], ['', 1, 1, 1]]);
  assert.equal(rates.length, 2);
  assert.equal(L.pickRate(rates, d(2026, 12, 31)).vt1, 8);
  assert.equal(L.pickRate(rates, d(2027, 1, 1)).vt1, 9.5);
  assert.equal(L.pickRate(rates, d(1999, 1, 1)), null);
});

const RATES = [{ od: d(2000, 1, 1), vt1: 8, nt2: 6, osobonoc: 65 }];
const REZ = L.parseReservations([REZ_HEADERS,
  rezRow({ id: 123, prijezd: d(2026, 4, 17), odjezd: d(2026, 4, 19), nazev: 'Výprava' })]);
const ANSWERS = { rezervace: '#123 · Výprava · 17.–19. 4. 2026', vt1Zacatek: '1000', vt1Konec: '1012,5',
  nt2Zacatek: 500, nt2Konec: 503, osobonoci: '20', prijezd: '', odjezd: '', poznamka: '' };

test('buildRecord spočítá cenu a převezme údaje z rezervace', () => {
  const rec = L.buildRecord({ answers: ANSWERS, reservations: REZ, rates: RATES, otherRows: [] });
  assert.equal(rec.requestId, '123');
  assert.equal(rec.akce, 'Výprava');
  assert.match(rec.fakturace, /IČO 12345678/);
  assert.equal(rec.spotrebaVt1, 12.5);
  assert.equal(rec.spotrebaNt2, 3);
  assert.equal(rec.cena, 12.5 * 8 + 3 * 6 + 20 * 65);
  assert.deepEqual(rec.prijezd, d(2026, 4, 17));
  assert.deepEqual(rec.warnings, []);
  const cols = L.recordToColumns(rec);
  assert.equal(cols['Cena (Kč)'], 1418);
  assert.equal(cols['Sazba osobonoc'], 65);
  assert.equal(cols['Upozornění'], '');
});

test('buildRecord upozorní na chyby, ale záznam vytvoří', () => {
  const rec = L.buildRecord({
    answers: { ...ANSWERS, vt1Konec: '900', prijezd: d(2026, 4, 18), odjezd: d(2026, 4, 17) },
    reservations: REZ, rates: RATES, otherRows: [{ row: 5, requestId: '123' }]
  });
  const w = rec.warnings.join('\n');
  assert.match(w, /už je záznam na řádku 5/);
  assert.match(w, /Skutečný termín se liší od rezervace \(17\.–19\. 4\. 2026\)/);
  assert.match(w, /Odjezd je před příjezdem/);
  assert.match(w, /VT1: konec je menší/);
  assert.ok(rec.cena != null);
});

test('buildRecord bez rezervace a s neplatnými čísly', () => {
  const rec = L.buildRecord({
    answers: { ...ANSWERS, rezervace: 'Bez rezervace', vt1Konec: '' },
    reservations: REZ, rates: RATES, otherRows: []
  });
  assert.equal(rec.requestId, '');
  assert.equal(rec.akce, 'Bez rezervace');
  assert.equal(rec.cena, null);
  const w = rec.warnings.join('\n');
  assert.match(w, /bez rezervace/);
  assert.match(w, /Chybí termín/);
  assert.match(w, /neplatný stav elektroměru/);
});

test('buildRecord: neschválená, nenalezená rezervace a chybějící ceník', () => {
  const rez = L.parseReservations([REZ_HEADERS,
    rezRow({ id: 9, stav: 'Cancelled', prijezd: d(2026, 4, 17), odjezd: d(2026, 4, 19), fakturace: '' })]);
  let w = L.buildRecord({ answers: { ...ANSWERS, rezervace: '#9 · X · 17.–19. 4. 2026' }, reservations: rez,
    rates: [], otherRows: [] }).warnings.join('\n');
  assert.match(w, /není schválená \(stav „Cancelled“\)/);
  assert.match(w, /nemá fakturační údaje/);
  assert.match(w, /V ceníku chybí sazby platné k 17\. 4\. 2026/);
  w = L.buildRecord({ answers: { ...ANSWERS, rezervace: '#77 · X · 1. 1. 2026' }, reservations: rez,
    rates: RATES, otherRows: [] }).warnings.join('\n');
  assert.match(w, /#77 jsem v rezervační tabulce nenašel/);
});

test('buildSlackMessage nedává do Slacku adresu ani kontakty', () => {
  const rec = L.buildRecord({ answers: { ...ANSWERS, poznamka: 'Rozbitý <hrnek>' }, reservations: REZ,
    rates: RATES, otherRows: [] });
  const msg = L.buildSlackMessage(rec, 'https://docs.example.invalid/ss#gid=1&range=A2', '<!channel>');
  const all = JSON.stringify(msg);
  assert.ok(!all.includes('IČO'), 'fakturační údaje nejdou do Slacku');
  assert.ok(!all.includes('jana@example.invalid'));
  assert.ok(!all.includes('Jana Testová'));
  assert.match(msg.blocks[0].text.text, /^<!channel> \*💸 Pronájem klubovny k fakturaci\*/);
  assert.match(msg.blocks[0].text.text, /\*Částka:\* 1 418 Kč/);
  assert.match(msg.blocks[0].text.text, /Rozbitý &lt;hrnek&gt;/);
  assert.match(msg.blocks[1].elements[0].text, /VT1 12,5 kWh × 8 Kč/);
  const actions = msg.blocks.find(b => b.type === 'actions');
  assert.equal(actions.elements[1].action_id, L.SLACK_AKCE_FAKTURA);
  assert.equal(actions.elements[1].value, '123');
  assert.match(msg.text, /Výprava, 17\.–19\. 4\. 2026, 1 418 Kč/);
});

test('markInvoicedBlocks odebere tlačítko a přidá kdo a kdy', () => {
  const rec = L.buildRecord({ answers: ANSWERS, reservations: REZ, rates: RATES, otherRows: [] });
  const blocks = L.markInvoicedBlocks(L.buildSlackMessage(rec, 'https://x.invalid').blocks, L.SLACK_AKCE_FAKTURA, '@hospodar', '13. 12. 2026');
  const actions = blocks.find(b => b.type === 'actions');
  assert.deepEqual(actions.elements.map(e => e.action_id), ['pronajmy_odkaz', L.SLACK_AKCE_ODESLANA],
    'zmizí jen použité tlačítko');
  assert.match(blocks[blocks.length - 1].elements[0].text, /✅ Faktura vystavena: @hospodar, 13\. 12\. 2026/);
});

test('parseSlackInteraction ověřuje token, workspace, kanál a pověřenou osobu', () => {
  const opts = { verificationToken: 'vt', teamId: 'T1', channelId: 'C1', invoicerIds: ['U1'] };
  const p = (over = {}) => ({ type: 'block_actions', token: 'vt', team: { id: 'T1' }, channel: { id: 'C1' },
    user: { id: 'U1', name: 'hospodar' }, message: { ts: '111.222', blocks: [] },
    response_url: 'https://hooks.slack.com/x', actions: [{ action_id: L.SLACK_AKCE_FAKTURA, value: '123' }], ...over });
  assert.equal(L.parseSlackInteraction(p(), opts).ok, true);
  assert.equal(L.parseSlackInteraction(p(), opts).messageTs, '111.222');
  assert.match(L.parseSlackInteraction(p({ token: 'x' }), opts).reason, /verification token/);
  assert.match(L.parseSlackInteraction(p({ team: { id: 'T2' } }), opts).reason, /workspace/);
  assert.match(L.parseSlackInteraction(p({ channel: { id: 'C2' } }), opts).reason, /kanál/);
  const cizi = L.parseSlackInteraction(p({ user: { id: 'U9', name: 'nekdo' } }), opts);
  assert.equal(cizi.ok, false);
  assert.equal(cizi.userId, 'U9');
  assert.equal(L.parseSlackInteraction(p({ actions: [{ action_id: 'pronajmy_odkaz' }] }), opts).ignore, true);
  assert.equal(L.parseSlackInteraction(p(), { ...opts, verificationToken: '' }).ok, false);
});

test('normalizeSlackIds a buildReminder', () => {
  assert.deepEqual(L.normalizeSlackIds(' u1, <@U2>;U3 '), ['U1', 'U2', 'U3']);
  assert.equal(L.buildReminder([], 0, 7), null);
  const t = L.buildReminder([{ akce: 'Výprava', termin: '17.–19. 4. 2026', cena: 1418, dni: 9, url: 'https://x.invalid' }], 1, 7);
  assert.match(t, /starší než 7 dní\): 1/);
  assert.match(t, /<https:\/\/x\.invalid\|Výprava>, 17\.–19\. 4\. 2026, 1 418 Kč, 9 dní/);
  assert.match(t, /K 1 záznamům se nepodařilo poslat zprávu/);
});
