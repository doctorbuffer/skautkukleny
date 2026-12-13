/**
 * Čisté funkce bez závislosti na Google službách.
 * Běží v Apps Scriptu (globální scope) i v Node.js (testy v /tests).
 */

/** Statusy žádosti v pořadí workflow. */
var STAVY = {
  PODANO: 'Podáno',
  SCHVALENO: 'Schváleno',
  VRACENO: 'Vráceno k doplnění',
  ZAMITNUTO: 'Zamítnuto',
  PROPLACENO: 'Proplaceno',
  ZAUCTOVANO: 'Zaúčtováno',
  /** Jen doklady placené střediskovou kartou: hospodář zkontroloval doklad. */
  PRIJATO: 'Doklad přijat'
};

/**
 * Typ žádosti podle otázky „Způsob úhrady“.
 * PROPLACENI: žadatel platil z vlastního, středisko mu peníze vrátí.
 * KARTA: platil střediskovou kartou, jen odevzdává doklad – nic se neproplácí.
 */
var TYPY = {
  PROPLACENI: 'Proplacení',
  KARTA: 'Karta'
};

/** Sloupce, které skript přidává za odpovědi formuláře. */
var SPRAVNI_SLOUPCE = [
  'ID',
  'Stav',
  'Schválil',
  'Schváleno dne',
  'Proplaceno dne',
  'VS',
  'Fio ID pohybu',
  'Slack ts',
  'Poznámka hospodáře',
  'Košilka',
  'OZ/FP založil',
  'OZ/FP založeno dne'
];

/**
 * Otázky formuláře. Hledají se podle názvu (bez ohledu na velikost písmen,
 * diakritiku a mezery na okrajích), ne podle pořadí. Více aliasů = tolerance
 * ke starším názvům otázek.
 */
var OTAZKY = {
  casovaZnacka: ['Časová značka', 'Timestamp'],
  email: ['E-mailová adresa', 'Email Address'],
  jmeno: ['Jméno a Příjmení', 'Jméno a příjmení'],
  ucet: ['Číslo účtu'],
  doklady: ['Doklady'],
  /** Poznámka žadatele (jen na košilku, nekontroluje se součet). */
  popis: ['Poznámka', 'Popis'],
  castka: ['Částka', 'Celková částka', 'Celkem žádám o proplacení'],
  skeny: ['Doklady (čitelný sken/fotka)'],
  oddil: ['Oddíl', 'Oddíl (případně napiš "středisko")'],
  /** Na co byl výdaj (volný text). Dřív se „Účel“ jmenovala otázka s oddílem. */
  ucel: ['Účel'],
  zpusobUhrady: ['Způsob úhrady', 'Jak jsi platil(a)?'],
  karta: ['Která karta', 'Karta']
};

/** Sloupce listu „Karty“ (seznam střediskových karet). */
var KARTY_SLOUPCE = {
  cislo: ['Poslední 4 číslice', 'Číslo karty', 'Karta'],
  oznaceni: ['Označení', 'Popis', 'Držitel']
};

/**
 * Typ žádosti z odpovědi na „Způsob úhrady“. Odpověď obsahující „kart“
 * (např. „Střediskovou kartou – jen odevzdávám doklad“) = KARTA, cokoli jiného
 * včetně prázdné odpovědi (starší žádosti) = PROPLACENI.
 */
function requestType(zpusobUhrady) {
  return /kart/.test(normalizeHeader(zpusobUhrady)) ? TYPY.KARTA : TYPY.PROPLACENI;
}

/**
 * Poslední čtyřčíslí karty z textu („…1234 – Vlčata“ -> "1234",
 * číslo 123 z tabulky -> "0123"). Vrací '' když v textu není.
 */
function cardLast4(value) {
  if (typeof value === 'number') return String(value).padStart(4, '0').slice(-4);
  var all = String(value == null ? '' : value).match(/\d{4}(?!\d)/g);
  return all ? all[all.length - 1] : '';
}

/**
 * Rozebere hodnoty listu „Karty“ (první řádek = záhlaví) na [{last4, oznaceni}].
 * Bez známého záhlaví bere čísla z prvního sloupce a označení z druhého.
 * Řádky bez čtyřčíslí přeskočí.
 */
function parseCards(values) {
  if (!values || !values.length) return [];
  var header = values[0].map(function (h) { return h == null ? '' : String(h); });
  var cCol = findColumn(header, KARTY_SLOUPCE.cislo);
  var oCol = findColumn(header, KARTY_SLOUPCE.oznaceni);
  var rows = values.slice(1);
  if (cCol === -1) {
    cCol = 0;
    if (oCol === -1) oCol = 1;
    if (cardLast4(values[0][0])) rows = values; // záhlaví chybí, první řádek je karta
  }
  var out = [];
  rows.forEach(function (r) {
    var last4 = cardLast4(r[cCol]);
    if (!last4) return;
    out.push({ last4: last4, oznaceni: oCol === -1 ? '' : String(r[oCol] == null ? '' : r[oCol]).trim() });
  });
  return out;
}

function stripDiacritics(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function normalizeHeader(s) {
  return stripDiacritics(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Najde index sloupce podle aliasů. Aliasy se zkouší v pořadí, takže
 * první alias má přednost. Vrací -1, když sloupec chybí.
 */
function findColumn(headers, aliases) {
  var norm = headers.map(normalizeHeader);
  for (var a = 0; a < aliases.length; a++) {
    var idx = norm.indexOf(normalizeHeader(aliases[a]));
    if (idx !== -1) return idx;
  }
  return -1;
}

/** Vrátí první neprázdnou hodnotu z e.namedValues pro dané aliasy. */
function namedValue(namedValues, aliases) {
  var keys = Object.keys(namedValues || {});
  for (var a = 0; a < aliases.length; a++) {
    var want = normalizeHeader(aliases[a]);
    for (var k = 0; k < keys.length; k++) {
      if (normalizeHeader(keys[k]) === want) {
        var v = namedValues[keys[k]];
        v = Array.isArray(v) ? v.join(', ') : v;
        if (v != null && String(v).trim() !== '') return String(v).trim();
      }
    }
  }
  return '';
}

/**
 * Převede částku zadanou člověkem na číslo.
 * "1 161,58 Kč" -> 1161.58, "1161.58" -> 1161.58, "3 933,76" -> 3933.76,
 * "1.234,50" -> 1234.5. Vrací NaN, když to nejde.
 */
function parseAmount(input) {
  if (typeof input === 'number') return input;
  var s = String(input == null ? '' : input)
    .replace(/kč|czk|,-|\.-/gi, '')
    .replace(/[\s ]/g, '');
  if (s === '') return NaN;
  var lastComma = s.lastIndexOf(',');
  var lastDot = s.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    // Oddělovač desetin je ten poslední, druhý jsou tisíce.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma !== -1) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Math.round(parseFloat(s) * 100) / 100;
}

function formatCzk(n) {
  var fixed = (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, '');
  var parts = fixed.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join(',') + ' Kč';
}

function mod11Ok(digits, weights) {
  var padded = digits.padStart(weights.length, '0');
  var sum = 0;
  for (var i = 0; i < weights.length; i++) sum += Number(padded[i]) * weights[i];
  return sum % 11 === 0;
}

/**
 * Ověří české číslo účtu "předčíslí-číslo/kód banky" (předčíslí volitelné)
 * včetně kontroly modulo 11 dle vyhlášky ČNB č. 169/2011 Sb.
 */
function validateCzAccount(input) {
  var s = String(input == null ? '' : input).replace(/\s/g, '');
  var m = /^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/.exec(s);
  if (!m) return { ok: false, reason: 'Formát má být [předčíslí-]číslo/kód banky' };
  var prefix = m[1] || '';
  var number = m[2];
  var bank = m[3];
  if (prefix && !mod11Ok(prefix, [10, 5, 8, 4, 2, 1])) {
    return { ok: false, reason: 'Předčíslí neprošlo kontrolou modulo 11' };
  }
  if (!mod11Ok(number, [6, 3, 7, 9, 10, 5, 8, 4, 2, 1])) {
    return { ok: false, reason: 'Číslo účtu neprošlo kontrolou modulo 11' };
  }
  if (/^0+$/.test(number)) return { ok: false, reason: 'Číslo účtu nesmí být nulové' };
  return {
    ok: true,
    prefix: prefix,
    number: number,
    bank: bank,
    normalized: (prefix ? prefix + '-' : '') + number + '/' + bank
  };
}

/** Big-int modulo 97 nad řetězcem číslic (pro IBAN). */
function mod97(digits) {
  var r = 0;
  for (var i = 0; i < digits.length; i++) r = (r * 10 + Number(digits[i])) % 97;
  return r;
}

/** Převede platné české číslo účtu na IBAN (CZkk BBBB PPPPPP NNNNNNNNNN). */
function czAccountToIban(input) {
  var acc = validateCzAccount(input);
  if (!acc.ok) return null;
  var bban = acc.bank + acc.prefix.padStart(6, '0') + acc.number.padStart(10, '0');
  // "CZ" -> 12 35, kontrolní číslice 00.
  var check = 98 - mod97(bban + '123500');
  return 'CZ' + String(check).padStart(2, '0') + bban;
}

/** Text pro SPAYD: bez diakritiky, bez hvězdiček, velkými písmeny, zkrácený. */
function spaydText(s, max) {
  return stripDiacritics(s).replace(/\*/g, ' ').replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max);
}

/**
 * Řetězec QR Platby (formát SPAYD 1.0, standard ČBA) pro mobilní bankovnictví.
 * req: {ucet, castka, vs, id, jmeno}. Vrací null, když chybí platný účet
 * nebo částka – QR by pak vedl na špatnou platbu.
 */
function buildSpayd(req) {
  var iban = czAccountToIban(req.ucet);
  if (!iban || isNaN(req.castka) || req.castka <= 0) return null;
  var parts = ['SPD', '1.0', 'ACC:' + iban, 'AM:' + req.castka.toFixed(2), 'CC:CZK'];
  if (req.vs && /^\d{1,10}$/.test(req.vs)) parts.push('X-VS:' + req.vs);
  if (req.jmeno) parts.push('RN:' + spaydText(req.jmeno, 35));
  parts.push('MSG:' + spaydText('Proplaceni ' + req.id, 60));
  return parts.join('*');
}

/** ID žádosti ve tvaru RRRR-NNNN. */
function formatRequestId(year, seq) {
  return year + '-' + String(seq).padStart(4, '0');
}

/** Další pořadové číslo v daném roce podle existujících ID. */
function nextSequence(existingIds, year) {
  var max = 0;
  var prefix = year + '-';
  existingIds.forEach(function (id) {
    id = String(id || '');
    if (id.indexOf(prefix) === 0) {
      var n = parseInt(id.slice(prefix.length), 10);
      if (n > max) max = n;
    }
  });
  return max + 1;
}

/** Variabilní symbol z ID: "2026-0183" -> "20260183". */
function idToVs(id) {
  return String(id).replace(/\D/g, '');
}

/** Vytáhne Drive ID souborů z hodnoty uploadu ve formuláři. */
function extractDriveIds(value) {
  var ids = [];
  var re = /[?&]id=([A-Za-z0-9_-]{10,})/g;
  var m;
  while ((m = re.exec(String(value || ''))) !== null) ids.push(m[1]);
  return ids;
}

function slug(s) {
  return stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * Název přílohy: 2026-0183_jana-novakova_vlcata_1161,58Kc_01.jpg,
 * u platby kartou (znacka = 'KARTA'): 2026-0190_jana-novakova_vlcata_KARTA_500Kc_01.jpg
 */
function attachmentName(id, jmeno, oddil, amount, index, originalName, znacka) {
  var ext = '';
  var m = /\.([A-Za-z0-9]{1,5})$/.exec(String(originalName || ''));
  if (m) ext = '.' + m[1].toLowerCase();
  var castka = isNaN(amount) ? '' : '_' + String(amount).replace('.', ',') + 'Kc';
  var osoba = slug(jmeno).slice(0, 40).replace(/-+$/, '');
  return id + '_' + (osoba ? osoba + '_' : '') + (slug(oddil) || 'nezarazeno') +
    (znacka ? '_' + znacka : '') + castka + '_' +
    String(index + 1).padStart(2, '0') + ext;
}

/** Escapování pro Slack mrkdwn. */
function slackEscape(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Kontroly žádosti. Výsledky se ukazují jen jako varování ve Slack zprávě,
 * žádost se přijme vždy.
 * req: {typ, castka, doklady, ucet, pocetSkenu, karta, karty}
 * karty = seznam z listu „Karty“ ([{last4}]); null/prázdný = karta se neověřuje.
 * Kartu formulář nevyžaduje (otázka „Která karta“ je nepovinná / vypuštěná),
 * ověřuje se jen vyplněná.
 */
function computeWarnings(req) {
  var karta = req.typ === TYPY.KARTA;
  var out = [];
  if (isNaN(req.castka)) out.push('Částku nejde přečíst jako číslo.');
  var soucet = sumAmountsInText(req.doklady);
  if (soucet !== null && !isNaN(req.castka) && Math.abs(soucet - req.castka) > 1) {
    out.push('Součet položek v popisu (' + formatCzk(soucet) +
      ') nesedí s částkou (' + formatCzk(req.castka) + ').');
  }
  if (karta) {
    var last4 = cardLast4(req.karta);
    if (last4 && req.karty && req.karty.length &&
      !req.karty.some(function (k) { return k.last4 === last4; })) {
      out.push('Karta …' + last4 + ' není v listu Karty.');
    }
    if (!req.pocetSkenu) out.push('Chybí sken dokladu – u platby kartou je to jediný podklad pro účetnictví.');
  } else {
    if (!validateCzAccount(req.ucet).ok) out.push('Číslo účtu neprošlo kontrolou – ověř v tabulce.');
    if (!req.pocetSkenu) out.push('Žádost nemá přiložený doklad.');
  }
  return out;
}

/**
 * Texty Slack zprávy: `main` = souhrnný řádek, `details` = doklady, přílohy,
 * varování a odkaz. Záměrně BEZ osobních údajů: žádné číslo účtu, e-mail,
 * datum narození ani adresa.
 */
function buildSlackMessages(req) {
  var castka = isNaN(req.castka) ? '(neplatná částka)' : formatCzk(req.castka);
  var main = req.typ === TYPY.KARTA
    ? '💳 *' + slackEscape(req.id) + '* · ' + slackEscape(req.jmeno) +
      ' odevzdává doklad k platbě kartou' + (req.karta ? ' ' + slackEscape(req.karta) : '') +
      ' · *' + castka + '*'
    : '🧾 *' + slackEscape(req.id) + '* · ' + slackEscape(req.jmeno) +
      ' žádá o proplacení *' + castka + '*';
  main = main + ' · ' + slackEscape(req.oddil || 'oddíl neuveden') +
    (req.ucel ? ' · ' + slackEscape(req.ucel) : '');
  var lines = [];
  if (req.doklady) {
    var doklady = String(req.doklady);
    // Sekce Block Kit unese max. 3000 znaků.
    if (doklady.length > 2400) doklady = doklady.slice(0, 2400) + '… (zkráceno, celé v tabulce)';
    lines.push('*Doklady:*\n' + slackEscape(doklady));
  }
  lines.push('*Počet příloh:* ' + (req.pocetSkenu || 0) +
    (req.rowUrl ? ' · <' + req.rowUrl + '|Otevřít žádost v tabulce>' : ''));
  if (req.varovani && req.varovani.length) {
    lines.push('⚠️ ' + req.varovani.map(slackEscape).join('\n⚠️ '));
  }
  return { main: main, details: lines.join('\n') };
}

/**
 * Tlačítka ve Slack zprávě. `from` = ve kterých stavech se tlačítko ukazuje
 * (a ve kterých je akce povolená – kontroluje se i při kliknutí).
 * `typ` = jen pro daný typ žádosti; bez `typ` pro oba.
 * Akce bez `stav` stav nemění: jen zapíše, kdo a kdy úkon udělal (`hotovo`
 * = podle čeho se pozná, že už je udělaný; pak se tlačítko neukazuje).
 */
var SLACK_AKCE = {
  schvalit: {
    label: 'Schválit', stav: STAVY.SCHVALENO, from: [STAVY.PODANO, STAVY.VRACENO], style: 'primary',
    typ: TYPY.PROPLACENI
  },
  prijmout: {
    label: 'Doklad v pořádku', stav: STAVY.PRIJATO, from: [STAVY.PODANO, STAVY.VRACENO], style: 'primary',
    typ: TYPY.KARTA
  },
  vratit: { label: 'Vrátit k doplnění', stav: STAVY.VRACENO, from: [STAVY.PODANO] },
  zamitnout: {
    label: 'Zamítnout', stav: STAVY.ZAMITNUTO, from: [STAVY.PODANO, STAVY.VRACENO], style: 'danger',
    confirm: 'Opravdu zamítnout žádost? Žadatel dostane e-mail.', typ: TYPY.PROPLACENI
  },
  proplaceno: {
    label: 'Označit jako proplacené', stav: STAVY.PROPLACENO, from: [STAVY.SCHVALENO],
    confirm: 'Platba byla odeslána? Pokud jsi platil(a) s VS žádosti, označí se to samo po spárování s Fio.',
    typ: TYPY.PROPLACENI
  },
  /** Ruční úkon v ESO: založit ostatní závazek (OZ) nebo fakturu přijatou (FP). */
  ozfp: {
    label: 'OZ/FP založeno',
    from: [STAVY.SCHVALENO, STAVY.PROPLACENO, STAVY.ZAUCTOVANO, STAVY.PRIJATO],
    hotovo: function (req) { return !!(req && (req.ozfpZalozil || req.ozfpDne)); }
  }
};
var SLACK_ACTION_PREFIX = 'proplaceni_';

/** Je akce povolená pro daný typ žádosti? Prázdný typ = PROPLACENI. */
function actionAllowedForType(key, typ) {
  var a = SLACK_AKCE[key];
  return !!a && (!a.typ || a.typ === (typ || TYPY.PROPLACENI));
}

/** Tlačítka pro daný stav a typ; req (volitelně) skryje už udělané úkony. */
function actionsForState(stav, typ, req) {
  return Object.keys(SLACK_AKCE).filter(function (k) {
    var a = SLACK_AKCE[k];
    return a.from.indexOf(stav) !== -1 && actionAllowedForType(k, typ) && !(a.hotovo && a.hotovo(req));
  });
}

/** Kdo klikl, pro zobrazení: "Slack: jana (U1)" -> "@jana", e-mail beze změny. */
function displayWho(value) {
  var s = String(value == null ? '' : value).trim();
  var m = /^Slack:\s*([^\s(]+)/.exec(s);
  return m ? '@' + m[1] : s;
}

/** "kdo, datum" do Slack zprávy. Prázdné části vynechá. */
function whoAndWhen(kdo, datum) {
  return [displayWho(kdo), formatCzDate(datum)].filter(function (x) { return x; }).join(', ');
}

/**
 * Text „kdo, kdy“ k aktuálnímu stavu podle tabulky – pro překreslení zprávy,
 * když se stav nemění (např. po založení OZ/FP).
 */
function stateInfoFromRequest(req) {
  if (req.stav === STAVY.SCHVALENO || req.stav === STAVY.PRIJATO) {
    return whoAndWhen(req.schvalil, req.schvalenoDne);
  }
  if (req.stav === STAVY.PROPLACENO) return whoAndWhen('', req.proplacenoDne);
  return '';
}

/**
 * Hlavní Slack zpráva jako Block Kit: text žádosti, řádek se stavem
 * a tlačítka povolená v daném stavu. Bez osobních údajů.
 * stavInfo: volitelný text "kdo, kdy" k aktuálnímu stavu.
 */
function buildRequestBlocks(req, stav, stavInfo) {
  var msgs = buildSlackMessages(req);
  var text = msgs.main;
  var blocks = [
    { type: 'section', text: { type: 'mrkdwn', text: text } },
    { type: 'section', text: { type: 'mrkdwn', text: msgs.details } },
    {
      type: 'context',
      elements: [{
        type: 'mrkdwn',
        text: 'Stav: *' + slackEscape(stav || STAVY.PODANO) + '*' +
          (stavInfo ? ' · ' + slackEscape(stavInfo) : '') +
          (req.vs ? ' · VS ' + slackEscape(req.vs) : '') +
          (SLACK_AKCE.ozfp.hotovo(req)
            ? ' · 🧾 OZ/FP založeno' + (whoAndWhen(req.ozfpZalozil, req.ozfpDne)
              ? ' (' + slackEscape(whoAndWhen(req.ozfpZalozil, req.ozfpDne)) + ')' : '')
            : '')
      }]
    }
  ];
  var akce = actionsForState(stav || STAVY.PODANO, req.typ, req);
  if (akce.length) {
    blocks.push({
      type: 'actions',
      block_id: 'proplaceni_akce',
      elements: akce.map(function (k) {
        var a = SLACK_AKCE[k];
        var btn = {
          type: 'button',
          action_id: SLACK_ACTION_PREFIX + k,
          text: { type: 'plain_text', text: a.label },
          value: String(req.id)
        };
        if (a.style) btn.style = a.style;
        if (a.confirm) {
          btn.confirm = {
            title: { type: 'plain_text', text: a.label },
            text: { type: 'plain_text', text: a.confirm },
            confirm: { type: 'plain_text', text: 'Ano' },
            deny: { type: 'plain_text', text: 'Zpět' }
          };
        }
        return btn;
      })
    });
  }
  return { text: text + ' – ' + (stav || STAVY.PODANO), blocks: blocks };
}

/**
 * Seznam Slack ID z nastavení: oddělovače čárka, středník i mezera; odstraní
 * uvozovky, @, neviditelné znaky apod. "U01AB, 'u02cd'" -> ["U01AB", "U02CD"].
 */
function normalizeSlackIds(value) {
  return String(value == null ? '' : value).split(/[,;\s]+/)
    .map(function (s) { return s.toUpperCase().replace(/[^A-Z0-9]/g, ''); })
    .filter(function (s) { return s.length > 0; });
}

/**
 * Ověří a rozebere kliknutí na tlačítko (payload typu block_actions).
 * Apps Script v doPost nevidí HTTP hlavičky, takže nejde ověřit podpis
 * X-Slack-Signature. Místo toho kontrolujeme: verification token aplikace,
 * workspace, kanál a to, že kliká schvalovatel.
 * opts: {verificationToken, teamId, channelId, approverIds: []}
 */
function parseSlackInteraction(payload, opts) {
  var fail = function (reason) { return { ok: false, reason: reason }; };
  if (!payload || payload.type !== 'block_actions') return fail('Nepodporovaný typ požadavku.');
  if (!opts.verificationToken || payload.token !== opts.verificationToken) {
    return fail('Neplatný verification token.');
  }
  if (opts.teamId && (!payload.team || payload.team.id !== opts.teamId)) return fail('Jiný workspace.');
  if (opts.channelId && (!payload.channel || payload.channel.id !== opts.channelId)) {
    return fail('Jiný kanál.');
  }
  var action = (payload.actions || [])[0];
  if (!action || String(action.action_id).indexOf(SLACK_ACTION_PREFIX) !== 0) {
    return fail('Neznámá akce.');
  }
  var key = String(action.action_id).slice(SLACK_ACTION_PREFIX.length);
  if (!SLACK_AKCE[key]) return fail('Neznámá akce.');
  var user = payload.user || {};
  var base = {
    actionKey: key,
    id: String(action.value || ''),
    userId: user.id || '',
    userName: user.name || user.username || user.id || '',
    messageTs: payload.message ? payload.message.ts : (payload.container || {}).message_ts,
    responseUrl: payload.response_url || ''
  };
  if (!/^\d{4}-\d{4}$/.test(base.id)) return fail('Chybí ID žádosti.');
  if ((opts.approverIds || []).indexOf(base.userId) === -1) {
    base.ok = false;
    base.reason = 'Žádosti může schvalovat jen vedoucí střediska, hospodář nebo pověřená osoba.';
    return base;
  }
  base.ok = true;
  return base;
}

/**
 * Zkontroluje, zda součet částek v textu dokladů odpovídá celkové částce.
 * Bere čísla, za kterými následuje "Kč" / ",-" nebo která stojí na konci řádku.
 * Vrací null, když v textu žádné částky nejsou (nelze ověřit).
 */
function sumAmountsInText(text) {
  var lines = String(text || '').split(/\n/);
  var re = /(\d[\d\s ]*(?:[.,]\d{1,2})?)\s*(?:kč|czk|,-|\.-)/gi;
  var sum = 0;
  var found = false;
  lines.forEach(function (line) {
    var m;
    var lineFound = false;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      var v = parseAmount(m[1]);
      if (!isNaN(v)) { sum += v; found = true; lineFound = true; }
    }
    if (!lineFound) {
      var tail = /(?:^|[\s-–:])(\d{1,3}(?:[  ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*$/.exec(line);
      if (tail) {
        var t = parseAmount(tail[1]);
        if (!isNaN(t)) { sum += t; found = true; }
      }
    }
  });
  return found ? Math.round(sum * 100) / 100 : null;
}

/**
 * Převede odpověď Fio API (transactions.json) na jednoduché objekty.
 * Sloupce dle dokumentace Fio API Bankovnictví:
 * column0 datum, column1 objem, column2 protiúčet, column3 kód banky,
 * column5 VS, column7 uživatelská identifikace, column16 zpráva pro příjemce,
 * column22 ID pohybu.
 */
function parseFioTransactions(json) {
  var list = (((json || {}).accountStatement || {}).transactionList || {}).transaction || [];
  return list.map(function (t) {
    var v = function (col) { return t[col] ? t[col].value : null; };
    return {
      id: v('column22') != null ? String(v('column22')) : '',
      date: v('column0') ? String(v('column0')).slice(0, 10) : '',
      amount: Number(v('column1')),
      counterAccount: v('column2') ? String(v('column2')) : '',
      bankCode: v('column3') ? String(v('column3')) : '',
      vs: v('column5') ? String(v('column5')) : '',
      message: [v('column16'), v('column7')].filter(Boolean).join(' ')
    };
  });
}

/**
 * Spáruje odchozí platby s neproplacenými žádostmi.
 * Shoda = odchozí platba (záporná částka) se stejnou absolutní hodnotou
 * a s VS rovným VS žádosti (nebo s ID žádosti ve zprávě).
 * requests: [{row, id, vs, castka}]; vrací [{row, id, txId, date}]
 */
function matchPayments(requests, transactions) {
  var used = {};
  var out = [];
  requests.forEach(function (r) {
    for (var i = 0; i < transactions.length; i++) {
      var t = transactions[i];
      if (used[t.id] || !(t.amount < 0)) continue;
      if (Math.abs(Math.abs(t.amount) - r.castka) > 0.005) continue;
      var vsMatch = r.vs && t.vs && t.vs.replace(/^0+/, '') === String(r.vs).replace(/^0+/, '');
      var msgMatch = r.id && t.message && t.message.indexOf(r.id) !== -1;
      if (vsMatch || msgMatch) {
        used[t.id] = true;
        out.push({ row: r.row, id: r.id, txId: t.id, date: t.date });
        break;
      }
    }
  });
  return out;
}

/** Escapování pro HTML (dialog s QR, účetní košilka). */
function htmlEscape(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Datum pro lidi: „12. 12. 2026“. Bere Date, „2026-12-12“ i „12.12.2026 21:19:20“
 * (časová značka formuláře jako text). Neznámý formát vrátí beze změny.
 */
function formatCzDate(value) {
  if (value instanceof Date && !isNaN(value)) {
    return value.getDate() + '. ' + (value.getMonth() + 1) + '. ' + value.getFullYear();
  }
  var s = String(value == null ? '' : value).trim();
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return Number(m[3]) + '. ' + Number(m[2]) + '. ' + m[1];
  m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(s);
  if (m) return Number(m[1]) + '. ' + Number(m[2]) + '. ' + m[3];
  return s;
}

/** Název PDF košilky: 2026-0183_jana-novakova_vlcata_1161,58Kc_kosilka.pdf */
function coverSheetName(req) {
  return attachmentName(req.id, req.jmeno, req.oddil, req.castka, 0, '', '')
    .replace(/_01$/, '_kosilka.pdf');
}

/**
 * Účetní košilka (průvodka dokladu) jako HTML pro převod do PDF. Jen pro
 * proplacení, vzniká po schválení a je vyplněná celá: hospodář ji jen
 * podepíše, přiloží originál a předá k zaúčtování. Datum proplacení a ID
 * pohybu ve Fio ukáže, jen když už jsou známé (košilka vystavená znovu z menu).
 * Středisko vede jednoduché účetnictví, takže bez předkontace (MD / D).
 * Obsahuje náležitosti účetního dokladu podle § 11 zákona o účetnictví:
 * označení dokladu, obsah a účastníky účetního případu, částku, datum
 * vyhotovení a uskutečnění a místo pro podpisy osoby odpovědné za účetní
 * případ a za zaúčtování. Číslo účtu ani e-mail žadatele neobsahuje
 * (PDF jde do Slacku), platbu dohledá účetní podle VS.
 *
 * req: {id, jmeno, oddil, ucel, castka, popis, doklady, vs, podano,
 *       schvalil, schvalenoDne, proplacenoDne, fioId}
 * opts: {organizace, logoBase64, vystaveno (Date|text), prilohy: [názvy souborů]}
 */
function buildCoverSheetHtml(req, opts) {
  opts = opts || {};
  var e = htmlEscape;
  var castka = isNaN(req.castka) ? '' : formatCzk(req.castka);
  var row = function (label, value, cls) {
    return '<tr><th>' + e(label) + '</th><td' + (cls ? ' class="' + cls + '"' : '') + '>' +
      (value === '' || value == null ? '–' : value) + '</td></tr>';
  };
  var popis = [req.popis, req.doklady].filter(function (s) { return s && String(s).trim(); })
    .map(function (s) { return e(String(s).trim()).replace(/\n/g, '<br>'); }).join('<br>');
  var prilohy = (opts.prilohy || []).map(function (n) { return '<li>' + e(n) + '</li>'; }).join('');
  var uhrada = row('Způsob úhrady', 'Převodem na účet žadatele, variabilní symbol <b>' + e(req.vs) + '</b>') +
    (req.proplacenoDne ? row('Proplaceno dne', e(formatCzDate(req.proplacenoDne))) : '') +
    (req.fioId ? row('Platba ve Fio', 'ID pohybu ' + e(req.fioId)) : '');
  var schvaleno = req.schvalil
    ? e(req.schvalil) + (req.schvalenoDne ? ', ' + e(formatCzDate(req.schvalenoDne)) : '')
    : '';

  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:14mm}' +
    'body{font-family:Arial,Helvetica,sans-serif;color:#462f05;font-size:10.5pt;margin:0}' +
    'table{border-collapse:collapse;width:100%}' +
    '.head td{vertical-align:middle}' +
    '.org{font-size:9pt;line-height:1.35}' +
    'h1{font-size:19pt;margin:2px 0 0;color:#285707}' +
    '.idbox{border:2px solid #285707;text-align:center;padding:6px 10px;width:150px}' +
    '.idbox .lbl{font-size:8pt;text-transform:uppercase;letter-spacing:.06em}' +
    '.idbox .id{font-size:18pt;font-weight:bold;color:#285707}' +
    '.idbox .typ{font-size:8.5pt;margin-top:2px}' +
    'h2{font-size:10pt;text-transform:uppercase;letter-spacing:.06em;background:#feecc2;' +
    'padding:4px 8px;margin:16px 0 0}' +
    '.kv th{text-align:left;font-weight:normal;width:34%;padding:6px 8px;border-bottom:1px solid #e7dcc3;' +
    'vertical-align:top;color:#7a6440}' +
    '.kv td{padding:6px 8px;border-bottom:1px solid #e7dcc3;vertical-align:top}' +
    '.kv td.big{font-size:15pt;font-weight:bold}' +
    'ul{margin:6px 0 0 18px;padding:0}li{margin:2px 0;font-size:9.5pt}' +
    '.sign td{width:50%;vertical-align:top;padding:8px 8px 0}' +
    '.sign .role{font-weight:bold}.sign .pre{font-size:9pt;color:#7a6440;margin:2px 0}' +
    '.sign .line{border-bottom:1px solid #462f05;height:34px;margin-top:6px}' +
    '.sign .cap{font-size:8pt;color:#7a6440}' +
    '.foot{margin-top:18px;font-size:8pt;color:#7a6440;border-top:1px solid #e7dcc3;padding-top:6px}' +
    '</style></head><body>' +

    '<table class="head"><tr>' +
    (opts.logoBase64
      ? '<td style="width:62px"><img src="data:image/png;base64,' + opts.logoBase64 +
        '" style="width:54px;height:58px"></td>'
      : '') +
    '<td><div class="org">' + e(opts.organizace || '') + '</div><h1>Účetní košilka</h1>' +
    '<div class="org">průvodka účetního dokladu</div></td>' +
    '<td class="idbox"><div class="lbl">Číslo dokladu</div><div class="id">' + e(req.id) + '</div>' +
    '<div class="typ">Proplacení výdaje</div></td>' +
    '</tr></table>' +

    '<h2>Účetní případ</h2><table class="kv">' +
    row('Částka', e(castka), 'big') +
    row('Oddíl', e(req.oddil)) +
    row('Účel', e(req.ucel)) +
    row('Výdaj uhradil(a)', e(req.jmeno)) +
    row('Poznámka žadatele', popis) +
    row('Žádost podána', e(formatCzDate(req.podano))) +
    row('Schváleno', schvaleno) +
    '</table>' +

    '<h2>Úhrada</h2><table class="kv">' + uhrada + '</table>' +

    '<h2>Přílohy</h2><table class="kv">' +
    row('Doklady', (opts.prilohy || []).length
      ? (opts.prilohy.length + ' ' + (opts.prilohy.length === 1 ? 'soubor' : 'soubory') +
        ' v elektronické evidenci:<ul>' + prilohy + '</ul>')
      : 'bez elektronické přílohy') +
    row('Originál dokladu', 'připojit k této košilce') +
    '</table>' +

    '<h2>Podpisy</h2><table class="sign"><tr>' +
    '<td><div class="role">Odpovědný za účetní případ</div><div class="pre">hospodář</div>' +
    '<div class="line"></div><div class="cap">datum a podpis</div></td>' +
    '<td><div class="role">Odpovědný za zaúčtování</div><div class="pre">účetní</div>' +
    '<div class="line"></div><div class="cap">datum a podpis</div></td>' +
    '</tr></table>' +

    '<div class="foot">Vystaveno automaticky ' + e(formatCzDate(opts.vystaveno)) +
    ' ze žádosti ' + e(req.id) + ' ve formuláři Proplacení dokladů. ' +
    'Podepiš, připoj originál účtenky a odevzdej k zaúčtování.</div>' +
    '</body></html>';
}

if (typeof module !== 'undefined') {
  module.exports = {
    htmlEscape: htmlEscape, formatCzDate: formatCzDate,
    coverSheetName: coverSheetName, buildCoverSheetHtml: buildCoverSheetHtml,
    STAVY: STAVY, TYPY: TYPY, SPRAVNI_SLOUPCE: SPRAVNI_SLOUPCE, OTAZKY: OTAZKY,
    requestType: requestType, cardLast4: cardLast4, parseCards: parseCards,
    actionAllowedForType: actionAllowedForType,
    normalizeHeader: normalizeHeader, findColumn: findColumn, namedValue: namedValue,
    parseAmount: parseAmount, formatCzk: formatCzk,
    validateCzAccount: validateCzAccount, czAccountToIban: czAccountToIban, buildSpayd: buildSpayd,
    formatRequestId: formatRequestId, nextSequence: nextSequence, idToVs: idToVs,
    extractDriveIds: extractDriveIds, slug: slug, attachmentName: attachmentName,
    buildSlackMessages: buildSlackMessages, sumAmountsInText: sumAmountsInText,
    computeWarnings: computeWarnings,
    SLACK_AKCE: SLACK_AKCE, actionsForState: actionsForState,
    displayWho: displayWho, whoAndWhen: whoAndWhen, stateInfoFromRequest: stateInfoFromRequest,
    buildRequestBlocks: buildRequestBlocks, parseSlackInteraction: parseSlackInteraction,
    normalizeSlackIds: normalizeSlackIds,
    parseFioTransactions: parseFioTransactions, matchPayments: matchPayments
  };
}
