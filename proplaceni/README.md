# Proplácení dokladů

Skript je vázaný na tabulku „Proplacení dokladů (Odpovědi)“ a od 13. 12. 2026 běží
v ostrém provozu (přechod a migrace dat: [`docs/navrh.md`](docs/navrh.md), část 5a).
Dělá tohle:

- **Po odeslání formuláře:**
  - přidělí žádosti ID `RRRR-NNNN` a variabilní symbol, nastaví stav *Podáno*,
  - zkontroluje částku, součet položek, číslo účtu (modulo 11) a přílohy,
  - přejmenuje přílohy na `ID_jmeno-prijmeni_oddil_castkaKc_NN.ext`,
  - pošle do Slacku jednu zprávu se souhrnem, doklady, varováními a tlačítky, **bez osobních údajů**,
  - pošle žadateli potvrzovací e-mail.
- **Po kliknutí na tlačítko ve Slacku nebo ruční změně sloupce Stav:**
  - doplní, kdo a kdy žádost schválil, případně datum proplacení,
  - napíše do Slack vlákna a pošle žadateli e-mail,
  - po schválení nahraje do vlákna **QR platbu** (vypnout: `SLACK_POST_QR=false`).
  - po schválení proplacení vystaví **účetní košilku** (PDF na Disk, do vlákna, volitelně e-mailem).
- **Tlačítko *OZ/FP založeno*** (proplacení i karta, od schválení / přijetí dokladu): kdo
  zpracovává doklad, jím potvrdí, že v ESO ručně založil ostatní závazek (OZ) nebo fakturu
  přijatou (FP). Zapíše se do sloupců `OZ/FP založil` a `OZ/FP založeno dne`, stav se nemění.
- **Doklady placené střediskovou kartou** (odpověď „…kartou…“ na otázku *Způsob úhrady*):
  bez VS, QR a párování s Fio. Ve Slacku mají tlačítko **Doklad v pořádku**. Formulář se
  na konkrétní kartu neptá; list **Karty** (sloupce `Poslední 4 číslice`, `Označení`) je
  evidence karet. Podrobnosti jsou v [`docs/navrh.md`](docs/navrh.md), část 4a.
- **Menu *Proplácení → QR platby*:** dialog se všemi schválenými žádostmi. Každá má QR kód
  (formát QR Platba / SPAYD) s účtem, částkou, VS a zprávou. Hospodář ho naskenuje
  v mobilním bankovnictví. Dialog smí otevřít jen `APPROVERS`.
- **Jednou za hodinu (když je nastavený `FIO_TOKEN`):** spáruje odchozí platby z Fio
  se schválenými žádostmi podle VS nebo ID ve zprávě a částky a nastaví stav *Proplaceno*.
  Když párování selže (např. neplatný token), přijde upozornění na `ADMIN_EMAIL`, nejvýš
  jednou za 6 hodin. Ručně: *Proplácení → Spárovat platby z Fio* (ukáže, kolik spárovalo).
- **V pondělí mezi 8 a 9 h:** týdenní souhrn do Slacku (`SLACK_CHANNEL_ID`, případně
  `SOUHRN_CHANNEL_ID`). Obsahuje neproplacené žádosti (*Schváleno* = čeká na platbu, *Podáno*,
  *Vráceno k doplnění*) s částkami a stářím a doklady bez založeného OZ/FP (*Schváleno*,
  *Proplaceno*, *Doklad přijat*). Zaúčtované doklady v souhrnu nejsou. Vypíná se `SOUHRN=false`,
  ručně se pošle přes *Proplácení → Poslat týdenní souhrn do Slacku*.

## Struktura

Cesty jsou uvnitř složky `apps-script/`, testy jsou v `proplaceni/tests/`.

| Soubor | Obsah |
|---|---|
| `src/Lib.js` | Čisté funkce (parsování, validace, zprávy, párování). Testované v `proplaceni/tests/`. |
| `src/Config.js` | Načtení konfigurace ze Script Properties. |
| `src/Main.js` | Menu, `onFormSubmit`, `onStatusEdit`, e-maily, triggery. |
| `src/Sheet.js` | Správní sloupce, validace stavů, ochrana rozsahu, doplnění ID. |
| `src/Slack.js` | `chat.postMessage`, `chat.update`, odpovědi na kliknutí. |
| `src/WebApp.js` | `doPost` – zpracování Slack tlačítek. |
| `src/Fio.js` | Stažení pohybů z Fio API a párování. |
| `src/Souhrn.js` | Týdenní souhrn do Slacku (neproplacené žádosti, chybějící OZ/FP). |
| `src/Qr.js` | Dialog s QR platbami pro hospodáře. |
| `src/Kosilka.js` | Účetní košilka (PDF): vytvoření, uložení na Disk, Slack, e-mail. Šablona je `buildCoverSheetHtml` v `Lib.js`. |
| `src/Logo.js` | Logo střediska (malé PNG v base64) pro hlavičku košilky. |
| `src/vendor/qrcode.js` | Knihovna [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 (MIT), beze změn. |

## Nastavení (jednorázově)

> Postup předpokládá, že skript nejdřív vyzkoušíte na **kopii** formuláře a tabulky
> a s testovacím Slack kanálem.
>
> Po změně `SLACK_CHANNEL_ID` pozvěte bota do nového kanálu (`/invite @<aplikace>`),
> jinak Slack vrátí `not_in_channel` a žádost zůstane bez zprávy.

1. **Vyměnit Slack token.** Starý token je v kódu původního skriptu, proto ho zneplatněte:
   v [api.slack.com/apps](https://api.slack.com/apps) zvolte aplikaci, otevřete *OAuth & Permissions*,
   token zrušte (*Revoke*) a aplikaci přeinstalujte. Bot potřebuje scopes `chat:write`
   a `files:write` (ten je pro QR obrázek a PDF košilky ve vlákně).
2. **Nahrát kód** přes [clasp](https://github.com/google/clasp):
   ```bash
   npm install -g @google/clasp
   ```
   ```bash
   clasp login
   ```
   ```bash
   cd proplaceni/apps-script && cp .clasp.json.example .clasp.json
   ```
   Do `.clasp.json` doplňte `scriptId`, který najdete v editoru Apps Scriptu pod
   *Nastavení projektu* → *ID*. Pak kód nahrajte:
   ```bash
   clasp push
   ```
   `clasp push` přepíše soubory projektu. Původní soubor `Kód.gs` tím zmizí, ale jeho
   trigger zůstane, proto ho smažte (krok 4).
3. **Vlastnosti skriptu** (*Nastavení projektu* → *Vlastnosti skriptu*):

   | Klíč | Hodnota |
   |---|---|
   | `SLACK_BOT_TOKEN` | nový `xoxb-…` token |
   | `SLACK_CHANNEL_ID` | ID kanálu (`C…`) |
   | `ADMIN_EMAIL` | kam posílat upozornění na chyby |
   | `APPROVERS` | e-maily vedoucího střediska, hospodáře a dalších pověřených osob, oddělené čárkou |
   | `FIO_TOKEN` | Fio API token **jen pro čtení** (volitelné) |

   Volitelné klíče jsou popsané v `src/Config.js`.
4. **Triggery:** v editoru *Spouštěče* smažte starý trigger `onFormSubmit`. Pak v tabulce
   spusťte *Proplácení → Instalovat triggery*.
5. Založte list **Karty** se sloupci `Poslední 4 číslice` (formát *Prostý text*) a `Označení`.
   Jiný název listu nastavíte vlastností `CARDS_SHEET_NAME`.
6. V tabulce spusťte *Proplácení → Nastavit tabulku*. Přidá správní sloupce, rozbalovací
   seznam stavů a ochranu správních sloupců. Potom spusťte *Doplnit ID starším žádostem*.

### Fio token

V internetovém bankovnictví Fio otevřete *Nastavení* → *API* → *Přidat nový token*.
Zvolte účet, ze kterého se proplácí, a oprávnění **pouze sledovat účet**. Token jen pro
čtení nejde zneužít k odeslání platby. Fio povoluje jeden dotaz na token za 30 s,
skript se ptá jednou za hodinu.

Token patří do vlastnosti `FIO_TOKEN` (přesně tento název). Hodinový trigger vznikne jen tehdy,
když je token nastavený **při** spuštění *Proplácení → Instalovat triggery*. Po přidání nebo
změně tokenu proto triggery nainstalujte znovu. Funkčnost ověříte ručním *Spárovat platby z Fio*.

### Slack aplikace a tlačítka

Tlačítka nahrazují dosavadní Slack workflow. Každá žádost má ve Slacku jednu zprávu bota.
Tlačítka v ní odpovídají aktuálnímu stavu:

| Stav | Tlačítka |
|---|---|
| Podáno | **Schválit** · Vrátit k doplnění · Zamítnout |
| Podáno – platba kartou | **Doklad v pořádku** · Vrátit k doplnění |
| Vráceno k doplnění – platba kartou | **Doklad v pořádku** |
| Vráceno k doplnění | **Schválit** · Zamítnout |
| Schváleno | Označit jako proplacené (pokud se platba nespáruje z Fio sama) · OZ/FP založeno |
| Proplaceno, Zaúčtováno, Doklad přijat | OZ/FP založeno (dokud není zapsané) |
| Zamítnuto | žádná |

Kliknutí:
- zapíše stav do tabulky, u schválení i kdo a kdy,
- překreslí zprávu a napíše změnu do vlákna,
- pošle žadateli e-mail.

*OZ/FP založeno* je výjimka: stav nemění a e-mail neposílá. Zapíše kdo a kdy do sloupců
`OZ/FP založil` a `OZ/FP založeno dne`, tlačítko ze zprávy zmizí a do vlákna přibude
„🧾 OZ/FP založeno v ESO“. Druhé kliknutí (ze staré zprávy) zápis nepřepíše. Po nasazení
spusťte *Proplácení → Nastavit tabulku*, aby se ochrana rozšířila i na nové sloupce.

Kliknout smí jen Slack účty v `SLACK_APPROVER_IDS`, ostatní dostanou hlášku viditelnou jen
pro ně. Změna stavu přímo v tabulce funguje dál a zprávu ve Slacku také překreslí.

Nastavení:
1. **Nasadit webovou aplikaci:** v editoru Apps Scriptu zvolte *Nasadit* → *Nové nasazení*
   → *Webová aplikace*. Spouštět jako *Já*, přístup *Kdokoli*. Zkopírujte URL končící `/exec`.
   - Po každé změně kódu je potřeba *Spravovat nasazení* → upravit → *Nová verze*,
     jinak web běží se starým kódem. URL zůstane stejná.
2. **Slack aplikace** ([api.slack.com/apps](https://api.slack.com/apps)):
   - *Interactivity & Shortcuts* → zapnout, do *Request URL* vložit URL z kroku 1.
   - *OAuth & Permissions*: scopes `chat:write` a `files:write`. Po přidání scope aplikaci
     přeinstalujte (*Reinstall to Workspace*) a zkontrolujte, že se token nezměnil. Pokud se
     změnil, uložte nový do `SLACK_BOT_TOKEN`. Bota pozvěte do kanálu (`/invite`).
   - *Basic Information* → *App Credentials* → **Verification Token**: uložit do
     `SLACK_VERIFICATION_TOKEN`.
3. **Vlastnosti skriptu:**
   - `SLACK_TEAM_ID`: ID workspace (`T…`), je vidět v URL Slacku v prohlížeči,
   - `SLACK_APPROVER_IDS`: Slack ID schvalovatelů (`U…`) oddělená čárkou. ID najdete
     v profilu člověka: ⋮ → *Kopírovat ID člena*.
4. **Vypnout staré Slack workflow** s tlačítkem, aby se žádosti nezdvojovaly.

**Omezení:**
- **Podpis požadavků:** Apps Script nevidí HTTP hlavičky, takže nejde ověřit podpis
  požadavků od Slacku (`X-Slack-Signature`). Skript proto kontroluje:
  - verification token,
  - workspace,
  - kanál,
  - Slack ID schvalovatele,
  - povolený přechod stavu.

  Verification token Slack označuje za zastaralý, ale dál ho posílá. Kdyby ho jednou
  přestal posílat, je řešením malý mezikrok (např. Cloudflare Worker), který podpis ověří
  a požadavek předá skriptu.
- **Odezva:** Slack čeká na odpověď 3 s. Při prvním spuštění po delší pauze to Apps Script
  nemusí stihnout a Slack u tlačítka ukáže varování. Akce se přesto provede, zpráva se
  překreslí během pár sekund. **Ověřit na testovacím kanálu před ostrým provozem.**
- **Starší žádosti** poslal původní skript, takže tlačítka mít nebudou. Jejich stav se
  nastavuje v tabulce.

### QR platby

- **Kde se QR generuje:** přímo ve skriptu. Číslo účtu se neposílá žádné cizí QR službě.
- **Kde ho hospodář najde:**
  - ve Slack vlákně žádosti hned po schválení (obrázek s komentářem: ID, částka, VS, příjemce),
  - kdykoli v tabulce v menu *Proplácení → QR platby*.
- **Pozor:** QR obsahuje číslo účtu žadatele a kdokoli v kanálu ho může naskenovat.
  Kanál má proto být **soukromý** a jen pro schvalovatele a hospodáře. Pokud to nejde,
  nastavte `SLACK_POST_QR=false`. Ve vlákně pak bude jen odkaz na dialog v tabulce.
- **Kdo smí otevřít dialog v tabulce:** jen e-maily v `APPROVERS`, na velikosti písmen nezáleží.
  Pokud vás skript neuzná, hláška ukáže, jaký e-mail vidí. Když nevidí žádný, bývá to tím,
  že jste v prohlížeči přihlášeni k více Google účtům.
- **Když QR chybí:** číslo účtu neprošlo kontrolou nebo chybí částka. Dialog to vypíše
  a hospodář údaje opraví v tabulce.

### Účetní košilka

- **Kdy vznikne:** jen u proplacení (u platby kartou ne), hned po schválení – tlačítkem
  ve Slacku nebo změnou stavu v tabulce. Je vyplněná celá a hospodář ji jen podepíše.
  Ručně, třeba pro starší žádost nebo po opravě údajů: vyber řádek ve stavu Schváleno,
  Proplaceno nebo Zaúčtováno a *Proplácení → Účetní košilka (vybraný řádek)*.
  Nová košilka nahradí starou (ta jde do koše na Disku).
- **Co obsahuje:** číslo dokladu, organizaci, částku, oddíl, účel, kdo výdaj uhradil,
  poznámku žadatele, datum podání, kdo a kdy schválil, úhradu (převodem s VS; datum
  proplacení a ID pohybu ve Fio jen u košilky vystavené znovu po proplacení), seznam příloh a místo pro podpisy hospodáře a účetní
  (náležitosti účetního dokladu podle § 11 zákona o účetnictví). Předkontace (MD / D)
  na ní není, středisko vede jednoduché účetnictví.
  Číslo účtu ani e-mail žadatele na ní nejsou.
- **Kam jde:**
  - PDF na Disk vedle skenů (složka nahraných souborů formuláře), nebo do `KOSILKA_FOLDER_ID`,
  - odkaz do sloupce `Košilka`,
  - PDF do Slack vlákna žádosti,
  - e-mailem s přílohou na `KOSILKA_EMAIL` (např. účetní), když je vyplněný.
- **Nastavení:** `KOSILKA=false` ji vypne, `ORGANIZACE` změní název v hlavičce.
- **Postup:** hospodář košilku vytiskne, podepíše, připne k ní originál účtenky a odevzdá k zaúčtování.

## Testy

```bash
npm test
```

- `tests/lib.test.js` testuje čisté funkce.
- `tests/sim.test.js` simuluje celý tok s napodobenými Google, Slack a Fio službami:
  formulář → tlačítka → Fio.

Chování skutečných služeb (oprávnění, odezva Slacku, formát odpovědi Fio) je potřeba ověřit
na kopii tabulky (viz [`docs/navrh.md`](docs/navrh.md), sekce Testování).
