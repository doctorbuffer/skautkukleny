/**
 * Čistá logika pronájmů klubovny bez Google služeb. Testuje se v Node.js
 * (pronajmy/tests/lib.test.js), v Apps Scriptu jsou funkce globální.
 */

var LIST_PRONAJMY = 'Pronájmy';
var LIST_CENIK = 'Ceník';
var BEZ_REZERVACE = 'Bez rezervace';
var SLACK_AKCE_FAKTURA = 'pronajmy_faktura_vystavena';
var SLACK_AKCE_ODESLANA = 'pronajmy_faktura_odeslana';

/**
 * Tlačítka ve zprávě, která zapisují do tabulky. Jsou na sobě nezávislá.
 * sloupecKdo je nepovinný: u odeslání se zapisuje jen datum.
 */
var FAKTURA_AKCE = {};
FAKTURA_AKCE[SLACK_AKCE_FAKTURA] = {
  tlacitko: 'Faktura vystavena', stav: 'vystavená',
  sloupecKdo: 'Faktura vystavil', sloupecDne: 'Faktura vystavena dne'
};
FAKTURA_AKCE[SLACK_AKCE_ODESLANA] = {
  tlacitko: 'Faktura odeslána', stav: 'odeslaná',
  sloupecKdo: '', sloupecDne: 'Faktura odeslána dne'
};

/** Výběr rezervací ve formuláři: odjezd za posledních 60 dní až příštích 7 dní. */
var OKNO_DNI_ZPET = 60;
var OKNO_DNI_DOPREDU = 7;
var MAX_DELKA_POBYTU = 14;
var SCHVALENE_STAVY = ['complete', 'complete_'];

/** Otázky formuláře správce. Názvy jsou zároveň záhlaví sloupců v listu Pronájmy. */
var OTAZKY = {
  rezervace: 'Rezervace',
  vt1Zacatek: 'Elektroměr VT1 – začátek',
  vt1Konec: 'Elektroměr VT1 – konec',
  nt2Zacatek: 'Elektroměr NT2 – začátek',
  nt2Konec: 'Elektroměr NT2 – konec',
  osobonoci: 'Počet osobonocí',
  prijezd: 'Skutečný příjezd',
  odjezd: 'Skutečný odjezd',
  poznamka: 'Poznámka'
};

/** Sloupce, které vpravo od odpovědí doplňuje skript. */
var SPRAVNI_SLOUPCE = [
  'Request #', 'Akce', 'Kontaktní osoba', 'E-mail nájemce', 'Fakturační údaje',
  'Příjezd', 'Odjezd', 'Spotřeba VT1 (kWh)', 'Spotřeba NT2 (kWh)',
  'Sazba VT1', 'Sazba NT2', 'Sazba osobonoc', 'Cena (Kč)', 'Upozornění',
  'Slack ts', 'Chyba', 'Faktura vystavil', 'Faktura vystavena dne', 'Faktura odeslána dne'
];

/** Sloupce rezervační tabulky (Rezervace (odpovědi)). Hledá se přesná shoda, pak začátek. */
var REZERVACE_SLOUPCE = {
  requestId: ['Request #'],
  stav: ['Overall Status'],
  prijezd: ['Příjezd'],
  odjezd: ['Odjezd'],
  nazev: ['Název'],
  jmeno: ['Jméno'],
  email: ['Email Address', 'E-mailová adresa'],
  fakturace: ['Fakturační údaje']
};

function stripDiacritics(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function normalizeHeader(s) {
  return stripDiacritics(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Index sloupce podle aliasů: nejdřív přesná shoda (bez diakritiky a velikosti
 * písmen), pak záhlaví, které aliasem začíná. Vrací -1, když sloupec chybí.
 */
function findColumn(headers, aliases) {
  var norm = headers.map(normalizeHeader);
  var a;
  for (a = 0; a < aliases.length; a++) {
    var idx = norm.indexOf(normalizeHeader(aliases[a]));
    if (idx !== -1) return idx;
  }
  for (a = 0; a < aliases.length; a++) {
    var want = normalizeHeader(aliases[a]);
    for (var i = 0; i < norm.length; i++) {
      if (want && norm[i].indexOf(want) === 0) return i;
    }
  }
  return -1;
}

/** "1 234,5" / "1234.5" / 12 -> číslo; prázdné nebo nesmysl -> NaN. */
function parseNumber(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).replace(/[\s ]/g, '').replace(',', '.');
  if (s === '' || !/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/** 1234.5 -> "1 234,50 Kč", 1234 -> "1 234 Kč". */
function formatCzk(n) {
  var fixed = round2(n).toFixed(2).replace(/\.00$/, '');
  var parts = fixed.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join(',') + ' Kč';
}

/** 12.5 -> "12,5" */
function formatNumber(n) {
  return String(round2(n)).replace('.', ',');
}

/**
 * Převede hodnotu buňky na datum (bez času). Zvládá Date, "17. 4. 2026",
 * "4/17/2026" (americký formát z Google Forms) a "2026-04-17". Jinak null.
 */
function toDate(v) {
  if (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    return new Date(v.getFullYear(), v.getMonth(), v.getDate());
  }
  var s = String(v == null ? '' : v).trim();
  var m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(s);
  if (m) return validDate(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return validDate(+m[3], +m[1], +m[2]);
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  return null;
}

function validDate(y, mo, d) {
  var dt = new Date(y, mo - 1, d);
  return dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : null;
}

function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Počet dní mezi dvěma daty (b − a), odolné vůči letnímu času. */
function daysBetween(a, b) {
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
    Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
}

function sameDay(a, b) {
  return !!a && !!b && daysBetween(a, b) === 0;
}

function formatCzDate(d) {
  return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear();
}

function formatIsoDate(d) {
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/** Termín: "17.–19. 4. 2026", "30. 4. – 2. 5. 2026", "30. 12. 2026 – 2. 1. 2027". */
function formatTerm(od, doDne) {
  if (!od && !doDne) return 'neznámý termín';
  if (!od || !doDne) return formatCzDate(od || doDne);
  if (sameDay(od, doDne)) return formatCzDate(od);
  if (od.getFullYear() !== doDne.getFullYear()) return formatCzDate(od) + ' – ' + formatCzDate(doDne);
  if (od.getMonth() === doDne.getMonth()) {
    return od.getDate() + '.–' + formatCzDate(doDne);
  }
  return od.getDate() + '. ' + (od.getMonth() + 1) + '. – ' + formatCzDate(doDne);
}

function isApproved(stav) {
  return SCHVALENE_STAVY.indexOf(String(stav == null ? '' : stav).trim().toLowerCase()) !== -1;
}

function oneLine(s, max) {
  var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return max && t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/**
 * Rozebere hodnoty rezervační tabulky (první řádek jsou záhlaví).
 * Vyhodí chybu, když chybí sloupec nutný pro párování.
 */
function parseReservations(values) {
  if (!values || !values.length) return [];
  var headers = values[0];
  var col = {};
  Object.keys(REZERVACE_SLOUPCE).forEach(function (k) {
    col[k] = findColumn(headers, REZERVACE_SLOUPCE[k]);
  });
  ['requestId', 'stav', 'prijezd', 'odjezd'].forEach(function (k) {
    if (col[k] === -1) {
      throw new Error('V rezervační tabulce chybí sloupec „' + REZERVACE_SLOUPCE[k][0] + '“.');
    }
  });
  var get = function (row, k) { return col[k] === -1 ? '' : row[col[k]]; };
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var id = String(get(row, 'requestId') == null ? '' : get(row, 'requestId')).trim();
    if (!id) continue;
    out.push({
      requestId: id,
      stav: String(get(row, 'stav') || '').trim(),
      schvalena: isApproved(get(row, 'stav')),
      prijezd: toDate(get(row, 'prijezd')),
      odjezd: toDate(get(row, 'odjezd')),
      nazev: oneLine(get(row, 'nazev')),
      jmeno: oneLine(get(row, 'jmeno')),
      email: oneLine(get(row, 'email')),
      fakturace: String(get(row, 'fakturace') || '').trim()
    });
  }
  return out;
}

function findReservation(reservations, requestId) {
  for (var i = 0; i < reservations.length; i++) {
    if (reservations[i].requestId === String(requestId)) return reservations[i];
  }
  return null;
}

/** Text volby ve formuláři: "#123 · Název · 17.–19. 4. 2026". */
function reservationLabel(r) {
  return '#' + r.requestId + ' · ' + (oneLine(r.nazev, 60) || oneLine(r.jmeno, 60) || 'bez názvu') +
    ' · ' + formatTerm(r.prijezd, r.odjezd);
}

/**
 * Volby pro otázku Rezervace: schválené rezervace s odjezdem v okně kolem dneška,
 * které ještě nemají záznam v listu Pronájmy. Nejnovější nahoře, na konci
 * „Bez rezervace“.
 */
function reservationChoices(reservations, today, usedIds) {
  var od = addDays(today, -OKNO_DNI_ZPET);
  var doDne = addDays(today, OKNO_DNI_DOPREDU);
  var used = {};
  (usedIds || []).forEach(function (id) { used[String(id)] = true; });
  var seen = {};
  var vyber = reservations.filter(function (r) {
    if (!r.schvalena || !r.odjezd || used[r.requestId] || seen[r.requestId]) return false;
    if (daysBetween(od, r.odjezd) < 0 || daysBetween(r.odjezd, doDne) < 0) return false;
    seen[r.requestId] = true;
    return true;
  });
  vyber.sort(function (a, b) {
    return (b.prijezd || b.odjezd).getTime() - (a.prijezd || a.odjezd).getTime();
  });
  return vyber.map(reservationLabel).concat([BEZ_REZERVACE]);
}

/** Z vybrané volby zjistí číslo rezervace. kind: reservation | none | unknown. */
function parseChoice(label) {
  var s = String(label == null ? '' : label).trim();
  if (s === BEZ_REZERVACE) return { kind: 'none' };
  var m = /^#([^\s·]+)\s*·/.exec(s);
  if (m) return { kind: 'reservation', requestId: m[1] };
  return { kind: 'unknown', label: s };
}

/** List Ceník: Platí od | VT1 Kč/kWh | NT2 Kč/kWh | Osobonoc Kč. */
function parseRates(values) {
  var out = [];
  for (var r = 1; r < (values || []).length; r++) {
    var row = values[r];
    var od = toDate(row[0]);
    var vt1 = parseNumber(row[1]);
    var nt2 = parseNumber(row[2]);
    var osobonoc = parseNumber(row[3]);
    if (!od || isNaN(vt1) || isNaN(nt2) || isNaN(osobonoc)) continue;
    out.push({ od: od, vt1: vt1, nt2: nt2, osobonoc: osobonoc });
  }
  return out;
}

/** Sazby platné k danému datu (nejpozdější „Platí od“ ≤ datum), jinak null. */
function pickRate(rates, date) {
  var best = null;
  (rates || []).forEach(function (r) {
    if (date && daysBetween(r.od, date) >= 0 && (!best || r.od.getTime() > best.od.getTime())) best = r;
  });
  return best;
}

/**
 * Sestaví záznam pronájmu z odpovědi správce, rezervace a ceníku.
 * input: {answers, reservations, rates, otherRows: [{row, requestId}]}
 * answers: {rezervace, vt1Zacatek, vt1Konec, nt2Zacatek, nt2Konec, osobonoci,
 *           prijezd, odjezd, poznamka} (surové hodnoty buněk)
 * Cena je null, když ji nejde spočítat. Upozornění nezastaví odeslání zprávy.
 */
function buildRecord(input) {
  var a = input.answers;
  var warnings = [];
  var choice = parseChoice(a.rezervace);
  var rez = null;

  if (choice.kind === 'none') {
    warnings.push('Pronájem bez rezervace: fakturační údaje doplň ručně do tabulky.');
  } else if (choice.kind === 'unknown') {
    warnings.push('Neznámá volba rezervace „' + oneLine(choice.label, 80) + '“.');
  } else {
    rez = findReservation(input.reservations || [], choice.requestId);
    if (!rez) {
      warnings.push('Rezervaci #' + choice.requestId + ' jsem v rezervační tabulce nenašel.');
    } else {
      if (!rez.schvalena) {
        warnings.push('Rezervace #' + rez.requestId + ' není schválená (stav „' + (rez.stav || 'prázdný') + '“).');
      }
      if (!rez.fakturace) warnings.push('Rezervace #' + rez.requestId + ' nemá fakturační údaje.');
    }
    (input.otherRows || []).forEach(function (o) {
      if (String(o.requestId) === choice.requestId) {
        warnings.push('K rezervaci #' + choice.requestId + ' už je záznam na řádku ' + o.row +
          '. Hlídej, ať nevzniknou dvě faktury.');
      }
    });
  }

  var skutPrijezd = toDate(a.prijezd);
  var skutOdjezd = toDate(a.odjezd);
  var prijezd = skutPrijezd || (rez && rez.prijezd) || null;
  var odjezd = skutOdjezd || (rez && rez.odjezd) || null;
  if (rez && (skutPrijezd || skutOdjezd) &&
      (!sameDay(prijezd, rez.prijezd) || !sameDay(odjezd, rez.odjezd))) {
    warnings.push('Skutečný termín se liší od rezervace (' + formatTerm(rez.prijezd, rez.odjezd) + ').');
  }
  if (!prijezd || !odjezd) {
    warnings.push('Chybí termín pronájmu: vyplň skutečný příjezd a odjezd.');
  } else if (daysBetween(prijezd, odjezd) < 0) {
    warnings.push('Odjezd je před příjezdem.');
  } else if (daysBetween(prijezd, odjezd) > MAX_DELKA_POBYTU) {
    warnings.push('Pronájem trvá ' + daysBetween(prijezd, odjezd) + ' dní, zkontroluj termín.');
  }

  var n = {
    vt1Zacatek: parseNumber(a.vt1Zacatek), vt1Konec: parseNumber(a.vt1Konec),
    nt2Zacatek: parseNumber(a.nt2Zacatek), nt2Konec: parseNumber(a.nt2Konec),
    osobonoci: parseNumber(a.osobonoci)
  };
  var cislaOk = Object.keys(n).every(function (k) { return !isNaN(n[k]); });
  var spotrebaVt1 = cislaOk ? round2(n.vt1Konec - n.vt1Zacatek) : null;
  var spotrebaNt2 = cislaOk ? round2(n.nt2Konec - n.nt2Zacatek) : null;
  if (!cislaOk) {
    warnings.push('Chybí nebo je neplatný stav elektroměru či počet osobonocí.');
  } else {
    if (spotrebaVt1 < 0) warnings.push('Elektroměr VT1: konec je menší než začátek.');
    if (spotrebaNt2 < 0) warnings.push('Elektroměr NT2: konec je menší než začátek.');
    if (n.osobonoci < 0) warnings.push('Počet osobonocí je záporný.');
  }

  var sazby = pickRate(input.rates, prijezd);
  if (prijezd && !sazby) warnings.push('V ceníku chybí sazby platné k ' + formatCzDate(prijezd) + '.');

  var cena = null;
  if (cislaOk && sazby) {
    cena = round2(spotrebaVt1 * sazby.vt1 + spotrebaNt2 * sazby.nt2 + n.osobonoci * sazby.osobonoc);
    if (cena <= 0) warnings.push('Cena vychází nulová nebo záporná.');
  }

  return {
    requestId: choice.kind === 'reservation' ? choice.requestId : '',
    akce: rez ? (rez.nazev || rez.jmeno) : (choice.kind === 'none' ? BEZ_REZERVACE : ''),
    jmeno: rez ? rez.jmeno : '',
    email: rez ? rez.email : '',
    fakturace: rez ? rez.fakturace : '',
    prijezd: prijezd,
    odjezd: odjezd,
    spotrebaVt1: spotrebaVt1,
    spotrebaNt2: spotrebaNt2,
    osobonoci: cislaOk ? n.osobonoci : null,
    sazby: sazby,
    cena: cena,
    poznamka: String(a.poznamka || '').trim(),
    warnings: warnings
  };
}

/** Hodnoty správních sloupců pro zápis do řádku (klíč = název sloupce). */
function recordToColumns(rec) {
  var s = rec.sazby;
  return {
    'Request #': rec.requestId,
    'Akce': rec.akce,
    'Kontaktní osoba': rec.jmeno,
    'E-mail nájemce': rec.email,
    'Fakturační údaje': rec.fakturace,
    'Příjezd': rec.prijezd || '',
    'Odjezd': rec.odjezd || '',
    'Spotřeba VT1 (kWh)': rec.spotrebaVt1 == null ? '' : rec.spotrebaVt1,
    'Spotřeba NT2 (kWh)': rec.spotrebaNt2 == null ? '' : rec.spotrebaNt2,
    'Sazba VT1': s ? s.vt1 : '',
    'Sazba NT2': s ? s.nt2 : '',
    'Sazba osobonoc': s ? s.osobonoc : '',
    'Cena (Kč)': rec.cena == null ? '' : rec.cena,
    'Upozornění': rec.warnings.join('\n')
  };
}

function slackEscape(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Zpráva do Slacku: akce, termín, částka, rozpis, upozornění, odkaz na řádek
 * a tlačítka. Adresa, IČO a kontakty do Slacku nejdou, zůstávají v tabulce.
 */
function buildSlackMessage(rec, rowUrl, mention) {
  var akce = slackEscape(rec.akce || 'neznámá akce') + (rec.requestId ? ' (#' + slackEscape(rec.requestId) + ')' : '');
  var castka = rec.cena == null ? 'nejde spočítat, viz upozornění' : formatCzk(rec.cena);
  var termin = formatTerm(rec.prijezd, rec.odjezd);
  var lines = [
    (mention ? mention + ' ' : '') + '*💸 Pronájem klubovny k fakturaci*',
    '*Akce:* ' + akce,
    '*Termín:* ' + termin,
    '*Částka:* ' + castka
  ];
  if (rec.poznamka) lines.push('*Poznámka správce:* ' + slackEscape(oneLine(rec.poznamka, 300)));
  var blocks = [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }];

  if (rec.cena != null && rec.sazby) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text:
      'VT1 ' + formatNumber(rec.spotrebaVt1) + ' kWh × ' + formatNumber(rec.sazby.vt1) + ' Kč' +
      ' + NT2 ' + formatNumber(rec.spotrebaNt2) + ' kWh × ' + formatNumber(rec.sazby.nt2) + ' Kč' +
      ' + ' + formatNumber(rec.osobonoci) + ' osobonocí × ' + formatNumber(rec.sazby.osobonoc) + ' Kč' }] });
  }
  if (rec.warnings.length) {
    blocks.push({ type: 'section', text: { type: 'mrkdwn',
      text: rec.warnings.map(function (w) { return '⚠️ ' + slackEscape(w); }).join('\n') } });
  }
  blocks.push({ type: 'actions', elements: [
    { type: 'button', text: { type: 'plain_text', text: 'Otevřít řádek v tabulce' }, url: rowUrl,
      action_id: 'pronajmy_odkaz' },
    { type: 'button', style: 'primary', text: { type: 'plain_text', text: FAKTURA_AKCE[SLACK_AKCE_FAKTURA].tlacitko },
      action_id: SLACK_AKCE_FAKTURA, value: rec.requestId || 'bez-rezervace' },
    { type: 'button', text: { type: 'plain_text', text: FAKTURA_AKCE[SLACK_AKCE_ODESLANA].tlacitko },
      action_id: SLACK_AKCE_ODESLANA, value: rec.requestId || 'bez-rezervace' }
  ] });
  return {
    text: 'Pronájem klubovny k fakturaci: ' + (rec.akce || 'neznámá akce') + ', ' + termin + ', ' + castka,
    blocks: blocks
  };
}

/** Bloky po kliknutí: použité tlačítko zmizí, přibude kdo a kdy. Ostatní zůstanou. */
function markInvoicedBlocks(blocks, actionId, kdo, dne) {
  var out = (blocks || []).map(function (b) {
    if (b.type !== 'actions') return b;
    var elements = (b.elements || []).filter(function (el) { return el.action_id !== actionId; });
    return elements.length ? { type: 'actions', elements: elements } : null;
  }).filter(Boolean);
  out.push({ type: 'context', elements: [{ type: 'mrkdwn',
    text: '✅ ' + FAKTURA_AKCE[actionId].tlacitko + ': ' + slackEscape(kdo) + ', ' + dne }] });
  return out;
}

function normalizeSlackIds(value) {
  return String(value == null ? '' : value).split(/[,;\s]+/)
    .map(function (s) { return s.toUpperCase().replace(/[^A-Z0-9]/g, ''); })
    .filter(function (s) { return s.length > 0; });
}

/**
 * Ověří kliknutí na tlačítko (block_actions). Apps Script v doPost nevidí
 * HTTP hlavičky, takže nejde ověřit podpis X-Slack-Signature. Kontroluje se
 * verification token aplikace, workspace, kanál a to, že kliká pověřená osoba.
 * opts: {verificationToken, teamId, channelId, invoicerIds: []}
 */
function parseSlackInteraction(payload, opts) {
  var fail = function (reason) { return { ok: false, reason: reason }; };
  if (!payload || payload.type !== 'block_actions') return fail('Nepodporovaný typ požadavku.');
  if (!opts.verificationToken || payload.token !== opts.verificationToken) {
    return fail('Neplatný verification token.');
  }
  if (opts.teamId && (!payload.team || payload.team.id !== opts.teamId)) return fail('Jiný workspace.');
  if (opts.channelId && (!payload.channel || payload.channel.id !== opts.channelId)) return fail('Jiný kanál.');
  var action = (payload.actions || [])[0];
  if (action && action.action_id === 'pronajmy_odkaz') {
    // Tlačítko s odkazem Slack také ohlásí, stačí potvrdit příjem.
    return { ok: false, ignore: true, reason: 'Odkaz' };
  }
  if (!action || !Object.prototype.hasOwnProperty.call(FAKTURA_AKCE, action.action_id)) return fail('Neznámá akce.');
  var user = payload.user || {};
  var message = payload.message || {};
  var base = {
    actionId: action.action_id,
    userId: user.id || '',
    userName: user.name || user.username || user.id || '',
    messageTs: message.ts || (payload.container || {}).message_ts || '',
    blocks: message.blocks || [],
    value: String(action.value || ''),
    responseUrl: payload.response_url || ''
  };
  if (!base.messageTs) return fail('Chybí zpráva, ke které tlačítko patří.');
  if ((opts.invoicerIds || []).indexOf(base.userId) === -1) {
    base.ok = false;
    base.reason = 'Vystavení a odeslání faktury může potvrdit jen hospodář nebo pověřená osoba.';
    return base;
  }
  base.ok = true;
  return base;
}

/**
 * Pondělní připomínka. items: [{akce, termin, cena, dni, url}], chyby: počet
 * řádků, ke kterým se nepodařilo poslat zprávu. Vrací null, když není co psát.
 */
function buildReminder(items, chyby, dni) {
  if (!items.length && !chyby) return null;
  var lines = [];
  if (items.length) {
    lines.push('*🧾 Pronájmy klubovny bez vystavené faktury (starší než ' + dni + ' dní): ' + items.length + '*');
    items.forEach(function (it) {
      lines.push('• <' + it.url + '|' + slackEscape(it.akce || 'neznámá akce') + '>, ' + it.termin + ', ' +
        (it.cena == null || it.cena === '' ? 'cena chybí' : formatCzk(it.cena)) + ', ' + it.dni + ' dní');
    });
  }
  if (chyby) {
    lines.push('⚠️ K ' + chyby + ' záznamům se nepodařilo poslat zprávu, podívej se do sloupce Chyba.');
  }
  return lines.join('\n');
}

if (typeof module !== 'undefined') {
  module.exports = {
    LIST_PRONAJMY: LIST_PRONAJMY, BEZ_REZERVACE: BEZ_REZERVACE, SLACK_AKCE_FAKTURA: SLACK_AKCE_FAKTURA,
    SLACK_AKCE_ODESLANA: SLACK_AKCE_ODESLANA,
    OTAZKY: OTAZKY, SPRAVNI_SLOUPCE: SPRAVNI_SLOUPCE,
    findColumn: findColumn, parseNumber: parseNumber, formatCzk: formatCzk, toDate: toDate,
    formatTerm: formatTerm, isApproved: isApproved, parseReservations: parseReservations,
    reservationLabel: reservationLabel, reservationChoices: reservationChoices, parseChoice: parseChoice,
    parseRates: parseRates, pickRate: pickRate, buildRecord: buildRecord, recordToColumns: recordToColumns,
    buildSlackMessage: buildSlackMessage, markInvoicedBlocks: markInvoicedBlocks,
    normalizeSlackIds: normalizeSlackIds, parseSlackInteraction: parseSlackInteraction,
    buildReminder: buildReminder, daysBetween: daysBetween, formatIsoDate: formatIsoDate
  };
}
