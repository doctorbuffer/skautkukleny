# Přehled textů – proplácení dokladů

Všechny texty, které skript posílá nebo zobrazuje (stav kódu v `main`, commit `8b01a1a`).

- **Proměnné** jsou ve složených závorkách, např. `{ID}` = `2026-0183`.
- **Formátování ve Slacku:** `*tučně*`.
- **U každého textu** je uvedeno, kdy se zobrazí a kde je v kódu.
- **Úpravy textů** stačí napsat přímo do tohoto souboru nebo mi je poslat a zapracuji je do kódu.

---

## 1. E-maily žadateli

Odesílá je účet vlastníka skriptu přes `MailApp`. Vypnout je jde vlastností
`SEND_CONFIRMATION_EMAIL=false`.

### E1 – Potvrzení přijetí žádosti
*Kdy:* hned po odeslání formuláře. *Kód:* `Main.js` → `sendConfirmationEmail`.

> **Předmět:** Žádost o proplacení {ID} přijata
>
> Ahoj,
>
> přijali jsme tvou žádost o proplacení.
>
> Číslo žádosti: {ID}
> Částka: {částka, např. 1 161,58 Kč}
> Oddíl: {oddíl}
> Účel: {účel} ← *jen když je vyplněný*
> Počet příloh: {počet}
>
> Až bude žádost schválena a proplacena, dáme ti vědět e-mailem. Platba přijde s variabilním symbolem {VS}.
>
> Účetní tým

### E1k – Potvrzení přijetí dokladu (platba kartou)
*Kdy:* hned po odeslání formuláře s odpovědí „…kartou…“. *Kód:* `Main.js` → `sendConfirmationEmail`.

> **Předmět:** Doklad {ID} k platbě kartou přijat
>
> Ahoj,
>
> díky, dostali jsme doklad k platbě střediskovou kartou. Nic se ti proplácet nebude.
>
> Číslo dokladu: {ID}
> Karta: {karta} ← *řádek jen když je vyplněná (formulář se na kartu neptá)*
> Částka: {částka}
> Oddíl: {oddíl}
> Účel: {účel} ← *jen když je vyplněný*
> Počet příloh: {počet}
>
> Kdyby s dokladem něco nebylo v pořádku, ozveme se ti.
>
> Účetní tým

### E2 – Změna stavu
*Kdy:* při změně stavu na *Schváleno*, *Vráceno k doplnění*, *Zamítnuto* nebo *Proplaceno*.
Změnu může udělat tlačítko ve Slacku, ruční úprava v tabulce nebo spárování platby z Fio.
Při stavu *Zaúčtováno* e-mail nechodí. *Kód:* `Main.js` → `onStatusChanged`.

> **Předmět:** Žádost o proplacení {ID}: {stav}
>
> Ahoj,
>
> tvoje žádost o proplacení {ID} ({částka}) má nový stav: {stav}.
> {doplněk podle situace, viz níže}
>
> Účetní tým

Doplněk:

| Situace | Text |
|---|---|
| Ve sloupci *Poznámka hospodáře* je text | `Poznámka hospodáře: {poznámka}` |
| Vráceno nebo Zamítnuto a poznámka je prázdná | `Důvod ti sdělí {kdo změnil stav, např. @hospodar}.` |
| Vráceno (navíc) | `Prosím doplň žádost a pošli ji znovu.` |

**Platba kartou:** e-mail chodí jen při *Vráceno k doplnění* a *Zamítnuto*. Předmět je
`Doklad {ID} k platbě kartou: {stav}` a první věta zní „tvůj doklad k platbě střediskovou
kartou {ID} ({částka}) má nový stav: {stav}.“ Při vrácení je místo výzvy výše
`Prosím doplň ho a pošli znovu přes formulář.`

---

## 2. Slack – hlavní zpráva žádosti

Jedna zpráva v kanálu, překresluje se při každé změně stavu. *Kód:* `Lib.js` →
`buildSlackMessages`, `buildRequestBlocks`.

### S1 – Zpráva
> 🧾 *{ID}* · {jméno} žádá o proplacení *{částka}* · {oddíl nebo „oddíl neuveden“} · {účel, když je vyplněný}
>
> *Doklady:*
> {text dokladů z formuláře; nad 2 400 znaků se zkrátí a skončí „… (zkráceno, celé v tabulce)“}
> *Počet příloh:* {počet} · [Otevřít žádost v tabulce]
> ⚠️ {varování, každé na řádek, viz S3} ← *jen když nějaké jsou*
>
> Stav: *{stav}* · {kdo, datum} · VS {VS} · 🧾 OZ/FP založeno ({kdo}, {datum}) ← *„kdo, datum“ až po první změně stavu, OZ/FP až po kliknutí na tlačítko*

Platba kartou má jiný začátek:
> 💳 *{ID}* · {jméno} odevzdává doklad k platbě kartou {karta, jen když je vyplněná} · *{částka}* · {oddíl} · {účel}

Text notifikace (náhled v upozornění na mobilu):
`🧾 *{ID}* · {jméno} žádá o proplacení *{částka}* · {účel} – {stav}`

### S2 – Tlačítka

| Stav | Tlačítka |
|---|---|
| Podáno | **Schválit** (zelené) · Vrátit k doplnění · Zamítnout (červené) |
| Vráceno k doplnění | **Schválit** · Zamítnout |
| Schváleno | Označit jako proplacené · OZ/FP založeno |
| Proplaceno, Zaúčtováno, Doklad přijat | OZ/FP založeno |
| Zamítnuto | žádná |

*OZ/FP založeno* stav nemění. Po kliknutí zmizí; ukazuje se jen, dokud není OZ/FP zapsané.
| Podáno – platba kartou | **Doklad v pořádku** (zelené) · Vrátit k doplnění |
| Vráceno k doplnění – platba kartou | **Doklad v pořádku** |

Potvrzovací okna:

| Tlačítko | Nadpis | Text | Tlačítka okna |
|---|---|---|---|
| Zamítnout | Zamítnout | Opravdu zamítnout žádost? Žadatel dostane e-mail. | Ano / Zpět |
| Označit jako proplacené | Označit jako proplacené | Platba byla odeslána? Pokud jsi platil(a) s VS žádosti, označí se to samo po spárování s Fio. | Ano / Zpět |

### S3 – Varování (kontroly žádosti)
*Kód:* `Lib.js` → `computeWarnings`.

- Částku nejde přečíst jako číslo.
- Součet položek v popisu ({součet}) nesedí s částkou ({částka}).
- Číslo účtu neprošlo kontrolou – ověř v tabulce.
- Žádost nemá přiložený doklad.

U platby kartou se účet nekontroluje a místo poslední věty se ukáže:
- Karta …{čtyřčíslí} není v listu Karty. ← *jen když je karta vyplněná*
- Chybí sken dokladu – u platby kartou je to jediný podklad pro účetnictví.

---

## 3. Slack – vlákno žádosti

### V1 – Změna stavu
*Kód:* `Main.js` → `onStatusChanged`.

> {ikona} *{stav}* · {kdo}, {datum}

Ikony: 👍 Schváleno · ↩️ Vráceno k doplnění · ⛔ Zamítnuto · ✅ Proplaceno · 📒 Zaúčtováno · 👌 Doklad přijat.

`{kdo}` podle toho, jak se stav změnil:

| Zdroj změny | Hodnota |
|---|---|
| tlačítko ve Slacku | `@{slack jméno}` |
| ruční změna v tabulce | e-mail toho, kdo změnu udělal |
| spárování z Fio | `platba nalezena ve Fio` |

### V2 – QR platba (po schválení)
*Kód:* `Qr.js` → `postQrToSlack`. Obrázek QR + komentář:

> 💳 *QR platba* k žádosti {ID} · {částka} · VS {VS} · příjemce {jméno}
> Naskenuj v bankovní aplikaci. Po odeslání platby se žádost do hodiny sama označí jako proplacená.

### V3 – QR nejde vytvořit
> ⚠️ QR platbu nejde vytvořit – číslo účtu nebo částka neprošly kontrolou. [Oprav je v tabulce].

### V4 – Nahrání QR selhalo
> ⚠️ QR platbu se nepodařilo nahrát ({technická chyba, např. „Slack files.getUploadURLExternal selhal: … missing_scope“}). Najdeš ji v tabulce: *Proplácení → QR platby*.

### V5 – Připomínka místo QR (jen když `SLACK_POST_QR=false`)
Přidává se k V1 při schválení:
> 💳 K proplacení: v tabulce menu *Proplácení → QR platby* (platit s VS {VS})

### V6 – Účetní košilka (po schválení, jen proplacení)
*Kód:* `Kosilka.js` → `issueCoverSheet`. PDF + komentář:
> 📄 Účetní košilka {ID} – vytiskni, podepiš, přilož originál dokladu a odevzdej k zaúčtování. [Na Disku]

Když nahrání do Slacku selže:
> 📄 Účetní košilka {ID} je [na Disku] (nahrání do Slacku selhalo).

Když košilku nejde vytvořit:
> ⚠️ Účetní košilku se nepodařilo vytvořit. V tabulce ji vystavíš přes *Proplácení → Účetní košilka (vybraný řádek)*.

### V8 – OZ/FP založeno (tlačítko)
*Kód:* `Main.js` → `onOzfpCreated`. Žadateli se nepíše.
> 🧾 *OZ/FP založeno* v ESO · @{slack jméno}, {datum}

### V7 – E-mail s košilkou (jen když je vyplněné `KOSILKA_EMAIL`)
*Předmět:* Účetní košilka {ID} – {jméno}, {částka}
> V příloze je účetní košilka ke schválenému dokladu {ID}.
> Na Disku: {odkaz}
> Řádek v tabulce: {odkaz}

---

## 4. Slack – hlášky viditelné jen tomu, kdo klikl

*Kód:* `WebApp.js` → `doPost`.

| Situace | Text |
|---|---|
| Kliká někdo, kdo není schvalovatel | 🙅 Žádosti může schvalovat jen vedoucí střediska, hospodář nebo pověřená osoba. (tvoje Slack ID: {U…}) |
| Žádost není v tabulce | Žádost {ID} jsem v tabulce nenašel. |
| Tlačítko nepatří k typu žádosti (např. Schválit u karty) | Akci „{tlačítko}“ nejde u žádosti {ID} ({Proplacení/Karta}) provést. |
| Akce v aktuálním stavu nejde | Žádost {ID} už je ve stavu „{stav}“, akci „{tlačítko}“ nelze provést. |
| OZ/FP před schválením | Žádost {ID} je ve stavu „{stav}“. OZ/FP jde označit až u schválené žádosti. |
| OZ/FP už je zapsané | OZ/FP k žádosti {ID} už je založené ({kdo}, {datum}). |
| Po Vrátit / Zamítnout | Žadatel dostal e-mail o změně stavu. Napiš mu prosím důvod – do vlákna, nebo do sloupce „Poznámka hospodáře“ v tabulce. |
| Chyba skriptu | ⚠️ Akci se nepodařilo dokončit, správce dostal upozornění. |

---

## 5. Tabulka

### T1 – Menu *Proplácení*
Nastavit tabulku · Doplnit ID starším žádostem · QR platby (schválené žádosti) ·
Účetní košilka (vybraný řádek) · Spárovat platby z Fio · Instalovat triggery.

### T2 – Krátká oznámení vpravo dole
- Triggery nainstalovány.
- Tabulka nastavena.
- Doplněno ID: {počet}

### T3 – Dialog *QR platby – schválené žádosti ({počet})*
*Kód:* `Qr.js` → `buildQrDialogHtml`.

> Naskenuj QR v mobilním bankovnictví a zkontroluj údaje. Celkem k proplacení: **{součet}**. Platba s VS se do hodiny sama spáruje a žádost přejde do stavu Proplaceno.

Ke každé žádosti:
- QR kód,
- nadpis `{ID} · {částka}`,
- řádky Příjemce, Účet, VS, Oddíl, Účel (když je vyplněný), Schválil.

Další texty v dialogu:

| Situace | Text |
|---|---|
| Žádost nemá platný účet nebo částku | QR nelze vytvořit – zkontroluj číslo účtu a částku v tabulce. |
| Nic nečeká na proplacení | Žádné schválené žádosti nečekají na proplacení. 🎉 |

### T4 – Upozornění pro neschvalovatele
> QR platby může zobrazit jen schvalovatel (vlastnost APPROVERS).
>
> Skript vás vidí jako: {e-mail}. Doplňte tento e-mail do APPROVERS.
> *nebo, když e-mail nezjistí:* Skript nezjistil tvůj e-mail. Bývá to tím, že jsi v prohlížeči přihlášen(a) k více Google účtům – otevři tabulku v anonymním okně jen s jedním účtem.

### T5 – Hodnoty ve sloupcích
- **Stav:** Podáno, Schváleno, Vráceno k doplnění, Zamítnuto, Proplaceno, Zaúčtováno, Doklad přijat.
- **Schválil:** `Slack: {slack jméno} ({U…})` nebo e-mail.
- **OZ/FP založil:** `Slack: {slack jméno} ({U…})`; **OZ/FP založeno dne:** datum. Lze vyplnit i ručně.
- **Popis ochrany rozsahu:** Proplácení – správní sloupce.

### T6 – Názvy příloh na Drive
`{ID}_{jméno a příjmení}_{účel}_{částka}Kc_{pořadí}.{přípona}`. Jméno a účel jsou bez diakritiky, malými písmeny a s pomlčkami, jméno má max. 40 znaků. Příklad: `2026-0183_jana-novakova_vlcata_1161,58Kc_01.jpg`. U platby kartou je před částkou
`_KARTA`: `2026-0190_jana-novakova_vlcata_KARTA_500Kc_01.jpg`.

Účetní košilka má místo pořadí `_kosilka.pdf`: `2026-0183_jana-novakova_vlcata_1161,58Kc_kosilka.pdf`.

### T7 – Účetní košilka (PDF)
*Kód:* `Lib.js` → `buildCoverSheetHtml`. A4, barvy střediska, logo.

Jen pro proplacení, vzniká po schválení a je vyplněná celá.

- **Hlavička:** {ORGANIZACE} · **Účetní košilka** · průvodka účetního dokladu · rámeček *Číslo dokladu {ID}* a *Proplacení výdaje*.
- **Účetní případ:** Částka · Oddíl · Účel · Výdaj uhradil(a) · Poznámka žadatele · Žádost podána · Schváleno ({kdo}, {datum}).
- **Úhrada:** Převodem na účet žadatele, variabilní symbol {VS} · Proplaceno dne a Platba ve Fio: ID pohybu {id} *(jen u košilky vystavené znovu z menu po proplacení)*.
- **Přílohy:** {počet} soubory v elektronické evidenci (názvy souborů) · Originál dokladu: připojit k této košilce.
- **Podpisy:** Odpovědný za účetní případ (hospodář) · Odpovědný za zaúčtování (účetní), obojí datum a podpis.
- **Patička:** Vystaveno automaticky {datum} ze žádosti {ID} ve formuláři Proplacení dokladů. Podepiš, připoj originál účtenky a odevzdej k zaúčtování.

Hlášky z menu *Účetní košilka (vybraný řádek)*: „Košilka se vystavuje jen k proplacení, ne k platbě kartou.“ · „Košilka se vystavuje až po schválení (žádost {ID} je ve stavu „{stav}“).“ · „Na vybraném řádku není žádost s ID.“

---

## 6. Platba (obsah QR kódu)

Co uvidí hospodář v bankovní aplikaci po naskenování. *Kód:* `Lib.js` → `buildSpayd`.

| Pole | Hodnota |
|---|---|
| Účet | IBAN žadatele |
| Částka | {částka} CZK |
| Variabilní symbol | {VS} |
| Jméno příjemce | {JMÉNO VELKÝMI PÍSMENY BEZ DIAKRITIKY}, max. 35 znaků |
| Zpráva pro příjemce | PROPLACENI {ID} |

---

## 7. E-mail správci (chyby)

Chodí na `ADMIN_EMAIL`. *Kód:* `Main.js` → `notifyAdmin`.

> **Předmět:** [Proplácení] {popis}
> {popis}: {technický výpis chyby}

Popisy:
- Chyba při zpracování žádosti {ID nebo „řádek N“}
- Chyba při změně stavu na řádku {N}
- Chyba při zpracování Slack tlačítka ({ID}, {akce})

---

## Poznámky k revizi

Při sepisování jsem si všiml několika věcí. Jsou to jen návrhy:

1. ~~Tykání a vykání se mísí.~~ Hotovo: všechny texty tykají.
2. ~~Podpis „Hospodář střediska“.~~ Hotovo: e-maily podepisuje „Účetní tým“.
3. **„Důvod ti sdělí @hospodar“** obsahuje Slack přezdívku. Žadatel, který na Slacku
   není, nemusí vědět, o koho jde. Lepší je jméno, nebo text bez jména.
4. **„Prosím doplň žádost a pošli ji znovu“:** nové odeslání formuláře vytvoří novou žádost
   s novým ID a vrácená zůstane ve stavu *Vráceno*. Buď to tak nechat a v e-mailu to říct
   („pošli novou žádost“), nebo doplnit možnost upravit původní odpověď formuláře.
5. **Odesílatel e-mailů** je Google účet vlastníka skriptu. Žadatelé uvidí jako odesílatele
   jeho adresu a odpovědi půjdou na ni. Pokud to má být sdílená adresa střediska, musí skript
   vlastnit (nebo přes ni odesílat) ten účet.
