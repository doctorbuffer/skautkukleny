/**
 * Týdenní souhrn do Slacku (časový trigger v pondělí ráno, viz installTriggers):
 *  - žádosti o proplacení, které ještě nejsou proplacené
 *    (Schváleno → čeká na platbu, Podáno → čeká na schválení, Vráceno → čeká na žadatele),
 *  - doklady bez založeného OZ/FP v ESO (Schváleno, Proplaceno, Doklad přijat).
 * Zaúčtované doklady se v souhrnu neuvádějí: zaúčtování v ESO předpokládá, že OZ/FP už
 * existuje (a žádosti převedené z původní tabulky ho v tabulce zapsané nemají).
 * Ve Slacku jen ID, jméno, částka a oddíl, stejně jako u žádostí (K2).
 */

/** Časový trigger / menu → Poslat týdenní souhrn do Slacku. */
function weeklySummary(e) {
  var fromTrigger = !!(e && e.triggerUid);
  var cfg = getConfig();
  if (!cfg.weeklySummary && fromTrigger) return;
  try {
    var souhrn = buildWeeklySummary(readSummaryItems_(cfg), new Date());
    var target = cfg.summaryChannelId
      ? Object.assign({}, cfg, { slackChannelId: cfg.summaryChannelId })
      : cfg;
    slackPost(target, souhrn.text);
    if (!fromTrigger) {
      try {
        SpreadsheetApp.getActive().toast('Souhrn odeslán do Slacku (neproplaceno: ' + souhrn.neproplaceno +
          ', bez OZ/FP: ' + souhrn.bezOzfp + ').', 'Proplácení');
      } catch (err) { /* bez UI */ }
    }
  } catch (err) {
    if (fromTrigger) notifyAdmin(cfg, 'Týdenní souhrn do Slacku selhal', err);
    throw err;
  }
}

/** Načte všechny žádosti z tabulky naráz (jedno čtení listu) jako položky pro souhrn. */
function readSummaryItems_(cfg) {
  var sheet = getResponsesSheet(cfg);
  var cols = ensureAdminColumns(sheet);
  var headers = getHeaders(sheet);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var data = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var col = function (aliases) { return findColumn(headers, aliases); };
  var jmenoI = col(OTAZKY.jmeno);
  var castkaI = col(OTAZKY.castka);
  var oddilI = col(OTAZKY.oddil);
  var zpusobI = col(OTAZKY.zpusobUhrady);
  var podanoI = col(OTAZKY.casovaZnacka);
  var baseUrl = sheet.getParent().getUrl() + '#gid=' + sheet.getSheetId() + '&range=A';
  var items = [];
  data.forEach(function (r, i) {
    var at = function (j) { return j === -1 ? '' : r[j]; };
    var admin = function (name) { return r[cols[name] - 1]; };
    var id = String(admin('ID') || '').trim();
    if (!id) return;
    items.push({
      id: id,
      typ: requestType(at(zpusobI)),
      stav: String(admin('Stav') || '').trim(),
      jmeno: String(at(jmenoI) || '').trim(),
      castka: parseAmount(at(castkaI)),
      oddil: String(at(oddilI) || '').trim(),
      podano: at(podanoI),
      schvalenoDne: admin('Schváleno dne'),
      proplacenoDne: admin('Proplaceno dne'),
      ozfp: !!(admin('OZ/FP založil') || admin('OZ/FP založeno dne')),
      url: baseUrl + (i + 2)
    });
  });
  return items;
}

/** Datum z buňky: Date, „2026-12-03“ nebo „3.12.2026 21:19:20“. Neznámé → null. */
function summaryDate_(value) {
  if (value instanceof Date && !isNaN(value)) return value;
  var s = String(value == null ? '' : value).trim();
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(s);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return null;
}

/** „dnes“, „1 den“, „3 dny“, „12 dní“. */
function summaryDays_(n) {
  if (n <= 0) return 'dnes';
  if (n === 1) return '1 den';
  if (n < 5) return n + ' dny';
  return n + ' dní';
}

/**
 * Text týdenního souhrnu (Slack mrkdwn).
 * items: [{id, typ, stav, jmeno, castka, oddil, podano, schvalenoDne, proplacenoDne, ozfp, url}]
 * dnes: Date. opts.maxPolozek: kolik řádků nejvýš v jedné skupině (výchozí 25).
 * Vrací {text, neproplaceno, bezOzfp}.
 */
function buildWeeklySummary(items, dnes, opts) {
  var max = (opts && opts.maxPolozek) || 25;
  var den = new Date(dnes.getFullYear(), dnes.getMonth(), dnes.getDate());

  /** „schváleno 3. 12. 2026 (10 dní)“ */
  var kdy = function (co, value) {
    var d = summaryDate_(value);
    if (!d) return '';
    var dny = Math.round((den - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    return co + ' ' + formatCzDate(d) + ' (' + summaryDays_(dny) + ')';
  };
  var radek = function (it, extra) {
    var casti = [
      it.url ? '<' + it.url + '|' + slackEscape(it.id) + '>' : slackEscape(it.id),
      slackEscape(it.jmeno || '-'),
      isNaN(it.castka) ? 'částka neuvedena' : formatCzk(it.castka),
      slackEscape(it.oddil || '-')
    ];
    if (extra) casti.push(extra);
    return '• ' + casti.join(' · ');
  };
  var seznam = function (list, extra) {
    var out = list.slice(0, max).map(function (it) { return radek(it, extra(it)); });
    if (list.length > max) out.push('• … a dalších ' + (list.length - max) + ' (viz tabulka)');
    return out;
  };
  var suma = function (list) {
    return list.reduce(function (s, it) { return s + (isNaN(it.castka) ? 0 : it.castka); }, 0);
  };
  var nejstarsiPrvni = function (datum) {
    return function (a, b) {
      var da = summaryDate_(a[datum]);
      var db = summaryDate_(b[datum]);
      return (da ? da.getTime() : Infinity) - (db ? db.getTime() : Infinity) || (a.id < b.id ? -1 : 1);
    };
  };

  var lines = ['📋 *Týdenní souhrn dokladů* · ' + formatCzDate(den)];

  // 1) Neproplacené žádosti o proplacení (doklady placené kartou se neproplácejí).
  var skupiny = [
    { stav: STAVY.SCHVALENO, nadpis: 'Schváleno, čeká na platbu', datum: 'schvalenoDne', co: 'schváleno' },
    { stav: STAVY.PODANO, nadpis: 'Čeká na schválení', datum: 'podano', co: 'podáno' },
    { stav: STAVY.VRACENO, nadpis: 'Vráceno k doplnění, čeká na žadatele', datum: 'podano', co: 'podáno' }
  ].map(function (g) {
    g.list = items.filter(function (it) {
      return it.typ === TYPY.PROPLACENI && it.stav === g.stav;
    }).sort(nejstarsiPrvni(g.datum));
    return g;
  });
  var neproplaceno = skupiny.reduce(function (s, g) { return s.concat(g.list); }, []);
  lines.push('');
  if (!neproplaceno.length) {
    lines.push('💸 *Neproplacené žádosti:* žádné ✅');
  } else {
    lines.push('💸 *Neproplacené žádosti: ' + neproplaceno.length + '* (celkem ' +
      formatCzk(suma(neproplaceno)) + ')');
    skupiny.forEach(function (g) {
      if (!g.list.length) return;
      lines.push('_' + g.nadpis + ': ' + g.list.length + ' (' + formatCzk(suma(g.list)) + ')_');
      lines = lines.concat(seznam(g.list, function (it) { return kdy(g.co, it[g.datum]); }));
    });
  }

  // 2) Doklady bez OZ/FP v ESO (proplacení i karta), jakmile jsou schválené / přijaté.
  var bezOzfp = items.filter(function (it) {
    return !it.ozfp && [STAVY.SCHVALENO, STAVY.PROPLACENO, STAVY.PRIJATO].indexOf(it.stav) !== -1;
  }).sort(nejstarsiPrvni('schvalenoDne'));
  lines.push('');
  if (!bezOzfp.length) {
    lines.push('🧾 *Bez založeného OZ/FP:* žádné ✅');
  } else {
    lines.push('🧾 *Bez založeného OZ/FP: ' + bezOzfp.length + '* (po založení v ESO klikněte ve zprávě ' +
      'žádosti na *OZ/FP založeno*)');
    lines = lines.concat(seznam(bezOzfp, function (it) {
      var karta = it.typ === TYPY.KARTA;
      return [karta ? 'karta' : (it.stav === STAVY.PROPLACENO ? 'proplaceno' : ''),
        kdy(karta ? 'přijato' : 'schváleno', it.schvalenoDne)].filter(String).join(', ');
    }));
  }

  return { text: lines.join('\n'), neproplaceno: neproplaceno.length, bezOzfp: bezOzfp.length };
}
