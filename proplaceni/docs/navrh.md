# Proplácení dokladů – posouzení současného řešení a návrh zlepšení

Verze 4 (13. 12. 2026): nové řešení je v ostrém provozu (část 5a).
Verze 3 (12. 12. 2026): doplněné doklady placené střediskovou kartou (část 4a).

**Podklady:**
- Apps Script „Slack notifikace“ – přečtený celý kód.
- Tabulka „Proplacení dokladů (Odpovědi)“ – záhlaví a vzorek řádků.
- Veřejné zdroje uvedené v části 6.

Samotný formulář ani složku se skeny jsem přes Google konektor neotevřel. Nastavení
formuláře proto odvozuji jen z dat v tabulce.

---

## 1. Jak to funguje dnes

```
Žadatel ──► Google Form ──► Sheet „Odpovědi formuláře 1“ ──► Apps Script onFormSubmit
                  │                                               │
                  └──► Drive (složka uploadů formuláře)           └──► Slack: zpráva + vlákno se
                                                                       všemi poli; Slack workflow
                                                                       přidá tlačítko (nahrazeno
                                                                       tlačítky bota, fáze 2)
```

- **Objem:** ~180 žádostí od dubna 2022, tj. ~40 ročně. Špičky jsou kolem podzimních výprav
  a tábora.
- **Role:**
  - schvaluje vedoucí střediska, hospodář nebo jiná pověřená osoba,
  - proplácí hospodář nebo jiná pověřená osoba,
  - proplacení se dnes potvrzuje tlačítkem ve Slack workflow.
- **Banka:** Fio, API je k dispozici.
- **Účetnictví:** Skeleton ESO.
- **Členění výdajů:** podle oddílu. *(Otázku „Akce / dotace“ jsme nakonec vypustili, formulář ani skript ji nepoužívají.)*

---

## 2. Nálezy

### 🔴 Kritické

| # | Nález | Doporučení |
|---|---|---|
| K1 | **Slack bot token je natvrdo v kódu skriptu** (a ve všech jeho uložených verzích). | Token **zrušit a vydat nový**, uložit do *Script Properties*. Smazat ho jen z kódu nestačí, zůstává v historii verzí. |
| K2 | **Do Slacku se posílají osobní údaje:** datum narození, bydliště, číslo účtu, e-mail. Vidí je celý kanál a zůstávají v historii. | Ve Slacku jen ID, jméno, částka, oddíl a popis. Údaje zůstanou jen v tabulce s omezeným přístupem. *(hotovo v novém skriptu)* |
| K3 | **Datum narození a trvalé bydliště se sbírají zbytečně** (viz rešerše v části 3). | Z formuláře vypustit. *(hotovo: nový formulář se na ně neptá, migrace je nepřenesla)* |

### 🟠 Důležité

| # | Nález |
|---|---|
| D1 | Žádný stav žádosti v tabulce. Tlačítko ve Slack workflow nic nezapíše do tabulky, takže tabulka neví, co je proplacené. |
| D2 | Doklady a částky jsou volný text. Celková částka se nekontroluje proti položkám, mísí se desetinná čárka a tečka. |
| D3 | Oddíl je ve třech sloupcích s volným textem a akce / dotace se neeviduje vůbec. Přehled výdajů po oddílech a dotacích proto nejde sestavit. |
| D4 | Testovací záznamy jsou v ostrých datech (oddíl „test“, částky 1 Kč). *(při migraci vynechány, viz 5a)* |
| D5 | Skript sahá na pole podle pořadí, takže přidaná otázka ve formuláři rozbije zprávy. |
| D6 | Chyby skriptu se jen logují a nikdo se o nich nedozví. |
| D7 | Číslo účtu se nijak neověřuje. |
| D8 | Popisy typu „Jídlo“ nebo „Potraviny“ jsou u dokladů hrazených z dotace podle metodiky Junáku nedostatečné. |

---

## 3. Rešerše: je potřeba datum narození a trvalé bydliště?

**Závěr: u registrovaných členů ne. Stačí jméno a příjmení, obě pole lze z formuláře vypustit.**

Opírám se o tyto zdroje:

- **Zákon č. 563/1991 Sb., o účetnictví, §11:**
  - účetní doklad musí obsahovat „obsah účetního případu a jeho účastníky“,
  - konkrétní identifikátory fyzické osoby (datum narození, adresu) zákon nepředepisuje.
- **Junák, metodický list *Doklady v účetnictví* (právní stav k 1. 1. 2016):**
  - „v žádném právním předpise není uvedeno, co se myslí identifikací“,
  - u fyzických osob to *z praxe* bývá jméno, adresa a datum narození nebo číslo OP,
  - dále: „Zde je třeba přiměřeně posoudit potřebu identifikace subjektu s ohledem na jeho účel“.
- **Tentýž metodický list, část o výdajovém pokladním dokladu:**
  - „V případě, že jde o osobu, u které dokáže výstavce určit i dodatečně kompletní
    identifikaci (bydliště, datum narození apod.), pak stačí uvést jméno a příjmení“.
  - U registrovaného člena to platí: jeho údaje vede středisko ve skautISu podle
    *Směrnice k evidenci údajů ve skautISu*.
- **Proplácí se převodem:**
  - příjemce je navíc doložen číslem účtu a bankovním výpisem,
  - formální výdajový pokladní doklad se u bezhotovostní platby nevystavuje. Metodický list
    *Pokladna a všechno kolem* upozorňuje, že zákon pojem „výdajový pokladní doklad“ vůbec nezná.
- **GDPR, minimalizace údajů:** údaje, které nejsou potřeba, se nemají sbírat.

**Výjimka – neregistrovaná osoba** (rodič, externista, který něco nakoupil):
- středisko jeho údaje dodatečně dohledat nemůže,
- pro tyto případy doporučuji ve formuláři **podmíněnou sekci**: „Nejsem registrovaný člen“
  → adresa bydliště.

**Výhrady:**
- metodické listy jsou podle právního stavu k 1. 1. 2016 a novější verzi jsem nenašel,
- MF připravuje nový zákon o účetnictví, jeho dopad jsem neověřoval,
- před vypuštěním polí je dobré **krátce to potvrdit s účetní / revizní komisí**.

---

## 4. Cílový stav

### Workflow

```
Podáno ──► Schváleno ──► Proplaceno ──► Zaúčtováno (v ESO)
   ├─────► Vráceno k doplnění
   └─────► Zamítnuto
```

| Přechod | Kdo / co |
|---|---|
| Podáno → Schváleno / Vráceno / Zamítnuto | vedoucí střediska, hospodář nebo pověřená osoba (`APPROVERS`) |
| Schváleno → Proplaceno | **automaticky** po nalezení platby ve Fio, případně ručně hospodář |
| Proplaceno → Zaúčtováno | hospodář po zaúčtování v ESO |

Každá změna stavu se objeví ve Slack vlákně žádosti a žadatel dostane e-mail.

Mimo stavy: kdo zpracovává doklad, musí v ESO **ručně založit OZ (ostatní závazek) nebo
FP (fakturu přijatou)**. Potvrdí to tlačítkem *OZ/FP založeno* ve Slack zprávě (u proplacení
i platby kartou, jakmile je žádost schválená / doklad přijatý). Do tabulky se zapíše kdo
a kdy; stav se nemění, protože úkon nezávisí na tom, jestli už je proplaceno.

### Formulář (ruční úpravy – skript je nedělá)

Odebrat:
- datum narození,
- trvalé bydliště,
- duplicitní otázky na oddíl.

Přidat nebo upravit:

| Otázka | Typ | Poznámka |
|---|---|---|
| `Oddíl` | rozbalovací seznam | Benjamínci, Vlčata, Světlušky, Skauti, Skautky, Roveři, Vodáci, Středisko… (ve formuláři v2 se dřív jmenoval „Účel“) |
| `Účel` | krátká odpověď, povinná | na co byl výdaj, např. „potraviny na výpravu“; ukazuje se ve Slacku, e-mailech, QR dialogu a na košilce |
| `Číslo účtu` | krátká odpověď s validací regulárním výrazem | `^(\d{1,6}-)?\d{2,10}\/\d{4}$`; modulo 11 navíc kontroluje skript |
| `Částka` | krátká odpověď, validace *Číslo* | dříve „Celkem žádám o proplacení“ |
| `Doklady` | odstavec | Nápověda: „Každý doklad na řádek: co konkrétně, částka. Nepište jen ‚Potraviny‘ – u dotací to nestačí.“ |
| `Nejsem registrovaný člen` | zaškrtávátko → sekce s adresou | jen pro výjimky |
| Čestné prohlášení | zaškrtávátko, povinné | „Doklady odpovídají skutečnosti a výdaj byl pro středisko.“ |

Skript hledá otázky podle názvu, takže názvy v prvním sloupci tabulky výše je potřeba
dodržet. Aliasy pro starší názvy jsou v `apps-script/src/Lib.js` (`OTAZKY`).

### 4a. Doklady placené střediskovou kartou

Formulář slouží i pro případ, kdy někdo zaplatil **střediskovou kartou** a jen odevzdává
doklad. Nic se mu neproplácí.

**Rozhodnutí (12/2026):**
- karet je 6, jejich poslední 4 číslice jsou v listu **Karty** v tabulce,
- výběr karty ve formuláři **není potřeba** (rozhodnutí po testu formuláře),
- formulář má být co nejkratší: nejvýš dvě stránky,
- u karetního dokladu stačí jednoduchá kontrola, nic se neschvaluje,
- karetní doklady chodí do stejného Slack kanálu,
- hotovost (pokladna, zálohy) se neřeší.

**Formulář (větvení, ručně):**

| Stránka | Otázky | Pokračovat |
|---|---|---|
| 1 | E-mail, jméno a příjmení, **`Způsob úhrady`** (výběr z možností, *Přejít na sekci podle odpovědi*): „Vlastními penězi – žádám o proplacení“ → stránka 2, „Střediskovou kartou – jen odevzdávám doklad“ → *Odeslat formulář*; dál `Oddíl` (dřív „Účel“), nový povinný text `Účel`, **`Částka`** (přejmenováno z „Celkem žádám o proplacení“, protože u karty nejde o proplacení), `Poznámka`, sken (povinný) | podle odpovědi |
| 2 – Proplacení | `Číslo účtu` | odeslat |

Doklad kartou se tak vyplní na jedné stránce, žádost o proplacení na dvou.

- Skript pozná kartu podle slova „kart“ v odpovědi na *Způsob úhrady*. Prázdná odpověď
  (starší žádosti) znamená proplacení.
- Otázka *Která karta* ve formuláři není. Skript ji dál umí přečíst (nepovinně) a vyplněné
  čtyřčíslí ověří proti listu *Karty*. List zatím slouží jen jako evidence karet a podklad
  pro budoucí párování s Fio.

**List *Karty*:** sloupce `Poslední 4 číslice` a `Označení`, jedna karta na řádek.
Celé číslo karty se nikam neukládá. Sloupec s číslicemi nastavit jako *Prostý text*,
jinak tabulka z `0042` udělá `42`. Skript si s tím poradí, ale v tabulce se to špatně čte.

**Workflow karty:**

```
Podáno ──► Doklad přijat ──► Zaúčtováno
   └─────► Vráceno k doplnění ──► Doklad přijat
```

| Co | Proplacení | Karta |
|---|---|---|
| VS, QR platba, párování s Fio | ano | ne |
| Slack zpráva | 🧾 … žádá o proplacení | 💳 … odevzdává doklad k platbě kartou |
| Tlačítka v *Podáno* | Schválit · Vrátit · Zamítnout | **Doklad v pořádku** · Vrátit k doplnění |
| Varování | částka, součet, účet, příloha | částka, součet, **chybí sken** |
| E-maily o stavu | Schváleno, Vráceno, Zamítnuto, Proplaceno | jen Vráceno (a Zamítnuto, pokud ho hospodář nastaví ručně) |
| Přílohy | `…_vlcata_500Kc_01.jpg` | `…_vlcata_KARTA_500Kc_01.jpg` |

Kdo doklad přijal, se zapisuje do sloupců `Schválil` / `Schváleno dne`.
*Zaúčtováno* nastavuje hospodář v tabulce stejně jako u proplacení.

**Okrajové případy:**
- *Část kartou, část z vlastních peněz:* dvě odeslání formuláře se stejným skenem.
- *Špatně zvolený typ:* hospodář žádost vrátí a žadatel ji pošle znovu. Typ se v tabulce
  nemění.

**Další krok (zatím neimplementováno) – párování karetních plateb s Fio:**
- spárovat doklad s karetní transakcí podle částky a data (±3 dny),
- jednou týdně poslat do Slacku karetní platby bez dokladu, které jsou starší než 7 dní,
- varovat, když žádost o proplacení odpovídá karetní platbě (riziko dvojího proplacení).

Předpoklad: karty jsou vydané k Fio účtu, ze kterého čte API. **Neověřeno:** jak Fio API
u karetní platby označí typ, kartu a datum nákupu. Ověřit na skutečné odpovědi. Platby
v cizí měně zůstanou k ručnímu spárování.

### Tabulka

- Za odpovědi formuláře se přidají správní sloupce: `ID`, `Stav`, `Schválil`, `Schváleno dne`,
  `Proplaceno dne`, `VS`, `Fio ID pohybu`, `Slack ts`, `Poznámka hospodáře`, `Košilka`,
  `OZ/FP založil`, `OZ/FP založeno dne`.
- Upravovat je smí jen `APPROVERS`.
- **Doporučeno ručně:**
  - list *Přehled* s kontingenční tabulkou (neproplaceno celkem, výdaje podle oddílu),
  - testovací řádky přesunout do listu *Archiv-test*.

### Proplácení přes Fio

- Každá žádost má **variabilní symbol odvozený z ID** (`2026-0183` → `20260183`).
- Hospodář při platbě zadá tento VS, nebo napíše ID do zprávy pro příjemce.
- Skript jednou za hodinu stáhne pohyby přes Fio API (token **jen pro čtení**) a spáruje je
  podle VS / ID a částky. Žádost pak přejde do stavu *Proplaceno*.
- ESO má vlastní napojení na Fio API, takže se platba se stejným VS objeví i v účetnictví.

### Napojení na Skeleton ESO

| Co | Zjištění |
|---|---|
| Fio API | ESO má automatické napojení na internetové bankovnictví přes Fio API (od verze 4.16) |
| Číselníky | ESO eviduje **střediska**, **akce** (s vlastním vyúčtováním a peněžním deníkem) a **dotace** |
| Import dokladů | Ve veřejné dokumentaci jsem **nenašel** import dokladů ze souboru ani API. Aplikace je za přihlášením. |

Doporučení:
- číselník oddílů ve formuláři **pojmenovat stejně jako v ESO**, aby šlo účtovat
  bez překládání,
- oddíly nejspíš odpovídají „střediskům“ v ESO – ověřit v aplikaci,
- ověřit v ESO (demo účet nebo dotaz na podporu Skeletonu), zda jde importovat doklady nebo
  přílohy:
  - **pokud ano:** přidat do skriptu export ve formátu ESO,
  - **pokud ne:** hospodář účtuje ručně z tabulky (filtr *Proplaceno*) a mění stav na *Zaúčtováno*.

---

## 5. Plán implementace

### Fáze 0 – bezpečnost (ihned, ~1 h, dělá Jakub)
1. Zrušit starý Slack token a vydat nový (postup v [`README.md`](../README.md)).
2. Ověřit sdílení tabulky a složky se skeny: žádné „kdokoli s odkazem“.
3. Rozhodnout, zda smazat starší Slack vlákna s osobními údaji.

### Fáze 1 – nový skript (**kód hotový v repozitáři**, nasazení ~2 h)

| Úkol | Stav |
|---|---|
| Konfigurace a token ve Script Properties | ✅ kód |
| Pole podle názvů otázek, ne pořadí | ✅ kód |
| ID žádosti + VS, stav *Podáno* | ✅ kód |
| Slack zprávy bez osobních údajů, kompatibilní se stávajícím workflow | ✅ kód |
| Kontroly: částka, součet položek, číslo účtu (mod 11), přílohy → varování ve vlákně | ✅ kód |
| Přejmenování příloh | ✅ kód |
| Potvrzovací e-mail žadateli | ✅ kód |
| Ruční změna stavu → Slack vlákno + e-mail žadateli | ✅ kód |
| Ochrana správních sloupců pro `APPROVERS` | ✅ kód |
| Párování plateb z Fio → *Proplaceno* | ✅ kód |
| Upozornění správce na chyby | ✅ kód |
| Testy (`npm test`) | ✅ 29 testů |
| Doklady placené kartou (část 4a): typ žádosti, stav *Doklad přijat*, list *Karty* | ✅ kód |
| Úprava formuláře podle části 4 a 4a | ✅ formulář v2 |
| Nasazení na kopii, test, pak ostrý provoz | ✅ 13. 12. 2026 (část 5a) |

### Fáze 2 – schvalování ve Slacku a pohodlí hospodáře
1. **Slack tlačítka *Schválit / Vrátit / Zamítnout / Označit jako proplacené*** – ✅ kód hotový.
   Nahrazují stávající workflow a stav zapisují rovnou do tabulky.
   - Technicky: Slack *Interactivity* → Apps Script Web App `doPost` (`apps-script/src/WebApp.js`).
   - Postup nastavení a omezení (ověření požadavků, 3s limit odezvy) jsou v [`README.md`](../README.md).
2. **QR platby pro hospodáře** – ✅ kód hotový. QR kód (SPAYD: účet, částka, VS, zpráva) se po
   schválení nahraje do Slack vlákna žádosti. Najdete ho i v tabulce v menu *Proplácení → QR platby*.
   QR se generuje lokálně. Obsahuje číslo účtu, proto má být kanál soukromý
   (případně `SLACK_POST_QR=false`). Platba s VS se pak sama spáruje přes Fio.
   - *Hromadné platby přes Fio API* zatím nedělat (rozhodnutí 12/2026). Kdyby se k nim
     došlo, nahrané příkazy musí podle dokumentace Fio stejně potvrdit oprávněná osoba.
3. **Účetní košilka** – ✅ kód hotový. Jen u proplacení, hned po schválení (tlačítko,
   tabulka) vznikne celá vyplněná PDF průvodka s náležitostmi účetního dokladu a místem pro
   podpisy; hospodář ji jen podepíše. Bez předkontace (MD / D) – středisko vede jednoduché
   účetnictví. U platby kartou se nevystavuje.
   Uloží se na Disk vedle skenů, odkaz do sloupce `Košilka`, PDF do Slack vlákna, volitelně
   e-mailem (`KOSILKA_EMAIL`). Podrobnosti v [`README.md`](../README.md).
4. **Tlačítko *OZ/FP založeno*** – ✅ kód hotový (12/2026). Potvrzení, že je v ESO ručně
   založený ostatní závazek nebo faktura přijatá. Zapíše kdo a kdy, stav nemění.
5. Číselník akcí / dotací v listu *Číselníky* a jeho synchronizace do formuláře
   (`FormApp`, skript upraví možnosti v rozbalovacím seznamu).
6. **Týdenní souhrn do Slacku** – ✅ kód hotový (12/2026). V pondělí ráno: neproplacené žádosti
   (čeká na schválení / na platbu / na žadatele, s částkami a stářím) a doklady bez založeného
   OZ/FP. Zaúčtované doklady se neuvádějí.

### Fáze 3 – podle výsledku ověření v ESO
- Export pro ESO, pokud ESO umí import.
- Vytěžení částek a položek ze skenů (OCR / AI) a předvyplnění.

### Testování
1. Udělat kopii formuláře i tabulky (kopie formuláře vytvoří vlastní tabulku), založit
   testovací Slack kanál a vyrobit testovací Fio token.
2. Vyzkoušet scénáře:
   - běžná žádost,
   - špatné číslo účtu,
   - nesedící součet,
   - žádost bez přílohy,
   - dvě žádosti odeslané současně,
   - změna stavu,
   - spárování platby,
   - doklad placený kartou: jedna stránka formuláře, tlačítko *Doklad v pořádku*, vrácení a přijetí.
3. Teprve potom nasadit na ostrou tabulku a smazat starý trigger.
   *Nakonec se do ostrého provozu převedla přímo testovací sada (formulář, tabulka a skript v2),
   viz část 5a.*

### 5a. Přechod do ostrého provozu (13. 12. 2026)

**Rozhodnutí:** místo nasazení nového skriptu na původní tabulku se ostrým řešením stala
testovací sada v2 (formulář, tabulka a skript „Proplácení - test“). Do ní se převedla data
z původní tabulky. Změnila se jen konfigurace (ostrý Slack kanál, schvalovatelé, Fio token).

| Co | Teď |
|---|---|
| Formulář | bývalý formulář v2, bez „v2“ v názvu |
| Tabulka | „Proplacení dokladů (Odpovědi)“ (bývalá v2), list *Odpovědi formuláře 1* se nesmí přejmenovat |
| Původní tabulka | přejmenovaná na „Proplacení dokladů (Odpovědi) OBSOLETE“, jen k nahlédnutí |
| Skript | projekt vázaný na novou tabulku, verze 9, URL pro Slack *Interactivity* beze změny |
| Slack | ostrý kanál, bot do něj musí být pozvaný (jinak `not_in_channel`) |

**Migrace dat z původní tabulky** (původní tabulka se jen četla, vložení udělal Jakub ručně):
- převedeno **165 žádostí z let 2022–2026**, 12 testovacích řádků vynecháno;
- všechny ve stavu *Zaúčtováno*, způsob úhrady *Vlastními penězi – žádám o proplacení*;
- ID a VS přidělené po letech v pořadí podání (2022: 36, 2023: 37, 2024: 35, 2025: 17,
  2026: 40, poslední `2026-0040`);
- oddíl z původního sloupce „Účel“: nejasné texty → *Středisko* (text zůstal v *Účel*),
  „1. dívčí oddíl Lišek“ → *Skautky*, „10. oddíl“ → *Skauti*, „Včelky“ → *Světlušky*;
- původní text dokladů je ve sloupci *Poznámka*;
- datum narození a bydliště se nepřenášely (K3);
- `Slack ts` a `Košilka` jsou prázdné, staré žádosti proto nemají tlačítka ani vlákno.

**Ověřovací žádosti:** `2026-0041` (bot ještě nebyl v kanálu, zpráva nevznikla) a `2026-0042`
(zpráva v ostrém kanálu v pořádku), obě *Zamítnuto*. V tabulce zůstávají; první ostrá
žádost má `2026-0043`.

**Ještě zbývá / ověřit:**
- zrušit starý Slack token z původního skriptu (K1), pokud se to ještě nestalo;
- omezit přístup k tabulce *OBSOLETE* (obsahuje data narození a adresy), později zvážit
  smazání těchto sloupců;
- rozhodnout o starých Slack vláknech s osobními údaji (K2);
- párování plateb kartou s Fio, až bude ověřený formát karetních transakcí (část 4a).

---

## 6. Zdroje

- [Junák – Metodický list *Doklady v účetnictví*](https://krizovatka.skaut.cz/files/f63e5b63-ad9c-43e8-a920-fa7ad6dac79b) (právní stav k 1. 1. 2016)
- [Junák – Metodický list *Pokladna a všechno kolem*](https://krizovatka.skaut.cz/files/7d443a87-ccac-43a6-884d-d91df6aadb9f) (právní stav k 1. 1. 2016)
- [Junák – Směrnice k evidenci údajů ve skautISu](https://krizovatka.skaut.cz/files/a9f586cd-7cd4-4e30-a839-dad65d8f52e8)
- [Zákon o účetnictví, §11](https://www.pracepropravniky.cz/zakony/zakon-o-ucetnictvi-uplne-zneni/paragraf-11/)
- [Skeleton ESO 4.16 – napojení na Fio API](https://eso.skeleton.cz/skeleton-eso-4-16), [ESO 5.04](https://eso.skeleton.cz/skeleton-eso-5-04), [ESO – úvod](https://eso.skeleton.cz)
- [Fio – API Bankovnictví (PDF)](https://www.fio.cz/docs/cz/API_Bankovnictvi.pdf)

**Neověřeno:**
- Fio API: čísla sloupců a adresu API jsem ověřil v dokumentaci (verze 16. 10. 2025).
  Skutečnou odpověď ještě ověřit při prvním běhu s testovacím tokenem. Bez dodatečné
  autorizace vrací Fio data jen za posledních 90 dní, proto skript páruje 60 dní zpět.
- Funkce ESO za přihlášením (import dokladů, přílohy, význam „středisek“).
