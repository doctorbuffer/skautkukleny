const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../apps-script/src/Lib.js');

test('parseAmount zvládá české i anglické zápisy', () => {
  assert.equal(L.parseAmount('1161.58'), 1161.58);
  assert.equal(L.parseAmount('1 161,58 Kč'), 1161.58);
  assert.equal(L.parseAmount('3 933,76'), 3933.76);
  assert.equal(L.parseAmount('1.234,50'), 1234.5);
  assert.equal(L.parseAmount('1,234.50'), 1234.5);
  assert.equal(L.parseAmount('510,-'), 510);
  assert.equal(L.parseAmount(79.9), 79.9);
  assert.ok(Number.isNaN(L.parseAmount('nic')));
  assert.ok(Number.isNaN(L.parseAmount('')));
});

test('formatCzk', () => {
  assert.equal(L.formatCzk(1161.58), '1 161,58 Kč');
  assert.equal(L.formatCzk(19079), '19 079 Kč');
});

test('validateCzAccount kontroluje formát a modulo 11', () => {
  assert.equal(L.validateCzAccount('19-2000145399/0800').ok, true);
  assert.equal(L.validateCzAccount(' 19 / 0800 ').ok, true);
  assert.equal(L.validateCzAccount('2000145399/0800').normalized, '2000145399/0800');
  assert.equal(L.validateCzAccount('2000145398/0800').ok, false); // překlep
  assert.equal(L.validateCzAccount('18-2000145399/0800').ok, false); // špatné předčíslí
  assert.equal(L.validateCzAccount('2000145399').ok, false); // chybí kód banky
  assert.equal(L.validateCzAccount('aadfmlaksdmflaksmdf').ok, false);
});

test('czAccountToIban (příklad ČNB)', () => {
  assert.equal(L.czAccountToIban('19-2000145399/0800'), 'CZ6508000000192000145399');
  assert.equal(L.czAccountToIban('neplatne'), null);
});

test('ID žádosti, pořadí a VS', () => {
  assert.equal(L.formatRequestId(2026, 7), '2026-0007');
  assert.equal(L.nextSequence(['2026-0001', '2025-0040', '', '2026-0012'], 2026), 13);
  assert.equal(L.nextSequence([], 2027), 1);
  assert.equal(L.idToVs('2026-0183'), '20260183');
});

test('findColumn a namedValue tolerují mezery, diakritiku a aliasy', () => {
  const headers = ['Časová značka', 'Jméno a Příjmení ', 'Číslo účtu ', 'Oddíl ', 'Účel'];
  assert.equal(L.findColumn(headers, L.OTAZKY.jmeno), 1);
  assert.equal(L.findColumn(headers, L.OTAZKY.ucet), 2);
  assert.equal(L.findColumn(headers, L.OTAZKY.oddil), 3);
  assert.equal(L.findColumn(headers, ['Akce / dotace']), -1);
  assert.equal(L.findColumn(['Jméno', 'Částka'], L.OTAZKY.castka), 1);
  assert.equal(L.findColumn(['Celkem žádám o proplacení'], L.OTAZKY.castka), 0);
  assert.equal(L.findColumn(headers, L.OTAZKY.ucel), 4);
  const nv = { 'Jméno a Příjmení ': ['Jana Testová'], 'Oddíl': [''], 'Oddíl (případně napiš "středisko")': ['Vlčata'] };
  assert.equal(L.namedValue(nv, L.OTAZKY.jmeno), 'Jana Testová');
  assert.equal(L.namedValue(nv, L.OTAZKY.oddil), 'Vlčata'); // prázdný alias přeskočí
});

test('extractDriveIds a attachmentName', () => {
  const v = 'https://drive.google.com/open?id=1AbCdEfGhIjKlMn, https://drive.google.com/open?id=1ZyXwVuTsRqPoN';
  assert.deepEqual(L.extractDriveIds(v), ['1AbCdEfGhIjKlMn', '1ZyXwVuTsRqPoN']);
  assert.equal(L.attachmentName('2026-0183', 'Jana Nováková ', 'Vlčata', 1161.58, 0, 'IMG_1234.JPG'),
    '2026-0183_jana-novakova_vlcata_1161,58Kc_01.jpg');
  assert.equal(L.attachmentName('2026-0001', '', '', NaN, 9, 'scan'), '2026-0001_nezarazeno_10');
  assert.equal(L.attachmentName('2026-0002', 'Ondřej / Kříž-Řehoř', 'Roveři', 10, 0, 'a.pdf'),
    '2026-0002_ondrej-kriz-rehor_roveri_10Kc_01.pdf');
});

test('Slack zprávy neobsahují osobní údaje', () => {
  const m = L.buildSlackMessages({
    id: '2026-0001', jmeno: 'Jana Testová', castka: 1200, oddil: 'Skauti',
    doklady: 'Látka <na kostýmy> 1200 Kč', pocetSkenu: 1, rowUrl: 'https://example.invalid/x',
    varovani: ['Test'],
    // pole, která se do Slacku dostat nesmí:
    ucet: '19-2000145399/0800', email: 'jana@example.invalid'
  });
  const all = m.main + m.details;
  assert.ok(m.main.includes('2026-0001'));
  assert.ok(m.main.includes('1 200 Kč'));
  assert.ok(all.includes('&lt;na kostýmy&gt;'));
  assert.ok(!all.includes('2000145399'));
  assert.ok(!all.includes('@example.invalid'));
});

test('sumAmountsInText', () => {
  assert.equal(L.sumAmountsInText('Jídlo 609,48\nJídlo 492,30\nJídlo 59,80'), 1161.58);
  assert.equal(L.sumAmountsInText('barva na textil 120 kč\nbílá textílie 285kč'), 405);
  assert.equal(L.sumAmountsInText('Podzimky nákup jídla 3 933,76'), 3933.76);
  assert.equal(L.sumAmountsInText('Faktura 1 - 3000 Kč - záloha\nFaktura 2 - 6000 Kč'), 9000);
  assert.equal(L.sumAmountsInText('Lékárnička - doplnění'), null);
});

test('parseFioTransactions + matchPayments', () => {
  const json = {
    accountStatement: {
      transactionList: {
        transaction: [
          { column0: { value: '2026-12-01+0100' }, column1: { value: -1161.58 },
            column5: { value: '20260183' }, column22: { value: 111 } },
          { column0: { value: '2026-12-02+0100' }, column1: { value: -500 },
            column16: { value: 'Proplaceni 2026-0184' }, column22: { value: 112 } },
          { column0: { value: '2026-12-03+0100' }, column1: { value: 500 },
            column5: { value: '20260185' }, column22: { value: 113 } } // příchozí – ignorovat
        ]
      }
    }
  };
  const tx = L.parseFioTransactions(json);
  assert.equal(tx.length, 3);
  assert.equal(tx[0].date, '2026-12-01');
  const reqs = [
    { row: 5, id: '2026-0183', vs: '20260183', castka: 1161.58 },
    { row: 6, id: '2026-0184', vs: '20260184', castka: 500 },
    { row: 7, id: '2026-0185', vs: '20260185', castka: 500 },
    { row: 8, id: '2026-0186', vs: '20260186', castka: 1161.58 } // stejná částka, jiný VS
  ];
  assert.deepEqual(L.matchPayments(reqs, tx), [
    { row: 5, id: '2026-0183', txId: '111', date: '2026-12-01' },
    { row: 6, id: '2026-0184', txId: '112', date: '2026-12-02' }
  ]);
  assert.deepEqual(L.parseFioTransactions({}), []);
});

test('tlačítka podle stavu', () => {
  assert.deepEqual(L.actionsForState('Podáno'), ['schvalit', 'vratit', 'zamitnout']);
  assert.deepEqual(L.actionsForState('Vráceno k doplnění'), ['schvalit', 'zamitnout']);
  assert.deepEqual(L.actionsForState('Schváleno'), ['proplaceno', 'ozfp']);
  assert.deepEqual(L.actionsForState('Proplaceno'), ['ozfp']);
  assert.deepEqual(L.actionsForState('Zaúčtováno'), ['ozfp']);
  assert.deepEqual(L.actionsForState('Zamítnuto'), []);
  // Když už je OZ/FP založené, tlačítko zmizí.
  assert.deepEqual(L.actionsForState('Schváleno', undefined, { ozfpZalozil: 'Slack: x (U1)' }), ['proplaceno']);
  assert.deepEqual(L.actionsForState('Proplaceno', undefined, { ozfpDne: '2026-12-11' }), []);
});

test('displayWho, whoAndWhen a stateInfoFromRequest', () => {
  assert.equal(L.displayWho('Slack: hospodar (U1)'), '@hospodar');
  assert.equal(L.displayWho('vedouci@example.invalid'), 'vedouci@example.invalid');
  assert.equal(L.whoAndWhen('Slack: hospodar (U1)', '2026-12-11'), '@hospodar, 11. 12. 2026');
  assert.equal(L.whoAndWhen('', ''), '');
  assert.equal(L.stateInfoFromRequest({ stav: 'Schváleno', schvalil: 'Slack: hospodar (U1)',
    schvalenoDne: new Date(2026, 11, 11) }), '@hospodar, 11. 12. 2026');
  assert.equal(L.stateInfoFromRequest({ stav: 'Proplaceno', proplacenoDne: '2026-12-12' }), '12. 12. 2026');
  assert.equal(L.stateInfoFromRequest({ stav: 'Zaúčtováno' }), '');
});

test('buildRequestBlocks', () => {
  const req = { id: '2026-0001', jmeno: 'Jana Testová', castka: 500, oddil: 'Skauti', vs: '20260001',
    ucet: '19-2000145399/0800' };
  const podano = L.buildRequestBlocks(req, 'Podáno', '');
  const actions = podano.blocks.find(b => b.type === 'actions');
  assert.deepEqual(actions.elements.map(e => e.action_id),
    ['proplaceni_schvalit', 'proplaceni_vratit', 'proplaceni_zamitnout']);
  assert.ok(actions.elements.every(e => e.value === '2026-0001'));
  assert.ok(actions.elements.find(e => e.action_id === 'proplaceni_zamitnout').confirm);
  assert.ok(!JSON.stringify(podano).includes('2000145399'));
  const proplaceno = L.buildRequestBlocks(req, 'Proplaceno', '@hospodar, 1. 12. 2026');
  assert.deepEqual(proplaceno.blocks.find(b => b.type === 'actions').elements.map(e => e.action_id),
    ['proplaceni_ozfp']);
  const hotovo = L.buildRequestBlocks(Object.assign({}, req,
    { ozfpZalozil: 'Slack: ucetni (U2)', ozfpDne: '2026-12-02' }), 'Proplaceno', '@hospodar, 1. 12. 2026');
  assert.equal(hotovo.blocks.find(b => b.type === 'actions'), undefined);
  assert.ok(JSON.stringify(hotovo.blocks).includes('@hospodar'));
  assert.match(JSON.stringify(hotovo.blocks), /OZ\/FP založeno \(@ucetni, 2\. 12\. 2026\)/);
});

test('parseSlackInteraction ověřuje token, workspace, kanál a schvalovatele', () => {
  const opts = { verificationToken: 'vt', teamId: 'T1', channelId: 'C1', approverIds: ['U1'] };
  const payload = (over = {}) => Object.assign({
    type: 'block_actions', token: 'vt', team: { id: 'T1' }, channel: { id: 'C1' },
    user: { id: 'U1', name: 'hospodar' }, message: { ts: '123.456' },
    response_url: 'https://hooks.slack.com/actions/x',
    actions: [{ action_id: 'proplaceni_schvalit', value: '2026-0001' }]
  }, over);
  const ok = L.parseSlackInteraction(payload(), opts);
  assert.equal(ok.ok, true);
  assert.equal(ok.actionKey, 'schvalit');
  assert.equal(ok.id, '2026-0001');
  assert.equal(ok.messageTs, '123.456');
  assert.equal(L.parseSlackInteraction(payload({ token: 'x' }), opts).ok, false);
  assert.equal(L.parseSlackInteraction(payload({ team: { id: 'T2' } }), opts).ok, false);
  assert.equal(L.parseSlackInteraction(payload({ channel: { id: 'C2' } }), opts).ok, false);
  assert.equal(L.parseSlackInteraction(payload({ type: 'view_submission' }), opts).ok, false);
  assert.equal(L.parseSlackInteraction(payload({ actions: [{ action_id: 'proplaceni_smazat', value: '2026-0001' }] }), opts).ok, false);
  assert.equal(L.parseSlackInteraction(payload({ actions: [{ action_id: 'proplaceni_schvalit', value: 'x' }] }), opts).ok, false);
  const cizi = L.parseSlackInteraction(payload({ user: { id: 'U9', name: 'nekdo' } }), opts);
  assert.equal(cizi.ok, false);
  assert.equal(cizi.userId, 'U9'); // aby šlo poslat ephemeral odpověď
  assert.equal(L.parseSlackInteraction(payload(), Object.assign({}, opts, { verificationToken: '' })).ok, false);
});

test('buildSpayd – QR platba', () => {
  assert.equal(L.buildSpayd({ ucet: '19-2000145399/0800', castka: 1161.58, vs: '20260183',
    id: '2026-0183', jmeno: 'Jana Testová*' }),
    'SPD*1.0*ACC:CZ6508000000192000145399*AM:1161.58*CC:CZK*X-VS:20260183*RN:JANA TESTOVA*MSG:PROPLACENI 2026-0183');
  assert.equal(L.buildSpayd({ ucet: '2000145398/0800', castka: 10, id: 'x' }), null); // špatný účet
  assert.equal(L.buildSpayd({ ucet: '19/0800', castka: NaN, id: 'x' }), null);
  assert.equal(L.buildSpayd({ ucet: '19/0800', castka: 0, id: 'x' }), null);
});

test('normalizeSlackIds toleruje uvozovky, @, mezery a neviditelné znaky', () => {
  assert.deepEqual(L.normalizeSlackIds('U01AB, "u02cd";@U03EF​  U04GH'),
    ['U01AB', 'U02CD', 'U03EF', 'U04GH']);
  assert.deepEqual(L.normalizeSlackIds(''), []);
  assert.deepEqual(L.normalizeSlackIds(undefined), []);
});

test('requestType: karta podle odpovědi, jinak proplacení (i prázdná u starších)', () => {
  assert.equal(L.requestType('Střediskovou kartou – jen odevzdávám doklad'), L.TYPY.KARTA);
  assert.equal(L.requestType('Vlastními penězi – žádám o proplacení'), L.TYPY.PROPLACENI);
  assert.equal(L.requestType(''), L.TYPY.PROPLACENI);
  assert.equal(L.requestType(undefined), L.TYPY.PROPLACENI);
});

test('cardLast4 a parseCards', () => {
  assert.equal(L.cardLast4('…1234 – Vlčata'), '1234');
  assert.equal(L.cardLast4('Karta 2026 …0042'), '0042');
  assert.equal(L.cardLast4(42), '0042'); // tabulka z "0042" udělá číslo
  assert.equal(L.cardLast4('12345'), '2345'); // poslední čtyřčíslí
  assert.equal(L.cardLast4('bez čísla'), '');
  assert.deepEqual(L.parseCards([['Označení', 'Poslední 4 číslice'], ['Vlčata', 1234], ['', ''], ['Hosp.', 42]]),
    [{ last4: '1234', oznaceni: 'Vlčata' }, { last4: '0042', oznaceni: 'Hosp.' }]);
  assert.deepEqual(L.parseCards([['1234', 'Vlčata'], ['5678', 'Skauti']]).map(k => k.last4), ['1234', '5678']);
  assert.deepEqual(L.parseCards([]), []);
});

test('tlačítka a varování podle typu žádosti', () => {
  const S = L.STAVY;
  assert.deepEqual(L.actionsForState(S.PODANO, L.TYPY.KARTA), ['prijmout', 'vratit']);
  assert.deepEqual(L.actionsForState(S.VRACENO, L.TYPY.KARTA), ['prijmout']);
  assert.deepEqual(L.actionsForState(S.PRIJATO, L.TYPY.KARTA), ['ozfp']);
  assert.deepEqual(L.actionsForState(S.PODANO), ['schvalit', 'vratit', 'zamitnout']);
  assert.deepEqual(L.actionsForState(S.SCHVALENO, L.TYPY.KARTA), ['ozfp']);
  const w = L.computeWarnings({ typ: L.TYPY.KARTA, castka: 10, karta: '…1234', karty: [{ last4: '1234' }],
    pocetSkenu: 1, ucet: '' });
  assert.deepEqual(w, []);
  assert.equal(L.attachmentName('2026-0001', 'A', 'Skauti', 500, 0, 'x.pdf', 'KARTA'),
    '2026-0001_a_skauti_KARTA_500Kc_01.pdf');
});

test('formatCzDate a coverSheetName pro účetní košilku', () => {
  const L = require('../apps-script/src/Lib.js');
  assert.equal(L.formatCzDate(new Date(2026, 11, 5)), '5. 12. 2026');
  assert.equal(L.formatCzDate('2026-12-05'), '5. 12. 2026');
  assert.equal(L.formatCzDate('12.12.2026 21:19:20'), '12. 12. 2026');
  assert.equal(L.formatCzDate(''), '');
  assert.equal(L.coverSheetName({ id: '2026-0005', jmeno: 'Test Test', oddil: 'Vodáci', castka: 1100 }),
    '2026-0005_test-test_vodaci_1100Kc_kosilka.pdf');
  assert.equal(L.findColumn(['Oddíl', 'Účel'], L.OTAZKY.oddil), 0);
  assert.equal(L.findColumn(['Oddíl', 'Účel'], L.OTAZKY.ucel), 1);
  const html = L.buildCoverSheetHtml({ id: '2026-0001', typ: L.TYPY.PROPLACENI, jmeno: 'A', castka: NaN,
    vs: '20260001', ucet: '19-2000145399/0800' }, {});
  assert.ok(!html.includes('2000145399'), 'číslo účtu na košilce není');
  assert.ok(!/Předkontace|>MD</.test(html), 'jednoduché účetnictví – bez předkontace');
});
