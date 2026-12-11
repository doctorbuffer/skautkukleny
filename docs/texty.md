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
> Akce / dotace: {akce} ← *řádek jen když je vyplněná*
> Počet příloh: {počet}
>
> Až bude žádost schválena a proplacena, dáme ti vědět e-mailem. Platba přijde s variabilním symbolem {VS}.
>
> Hospodář střediska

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
> Hospodář střediska

Doplněk:

| Situace | Text |
|---|---|
| Ve sloupci *Poznámka hospodáře* je text | `Poznámka hospodáře: {poznámka}` |
| Vráceno nebo Zamítnuto a poznámka je prázdná | `Důvod ti sdělí {kdo změnil stav, např. @hospodar}.` |
| Vráceno (navíc) | `Prosím doplň žádost a pošli ji znovu.` |

---

## 2. Slack – hlavní zpráva žádosti

Jedna zpráva v kanálu, překresluje se při každé změně stavu. *Kód:* `Lib.js` →
`buildSlackMessages`, `buildRequestBlocks`.

### S1 – Zpráva
> 🧾 *{ID}* · {jméno} žádá o proplacení *{částka}* · {oddíl nebo „oddíl neuveden“} · {akce} ← *akce jen když je vyplněná*
>
> *Doklady:*
> {text dokladů z formuláře; nad 2 400 znaků se zkrátí a skončí „… (zkráceno, celé v tabulce)“}
> *Počet příloh:* {počet} · [Otevřít žádost v tabulce]
> ⚠️ {varování, každé na řádek, viz S3} ← *jen když nějaké jsou*
>
> Stav: *{stav}* · {kdo, datum} · VS {VS} ← *„kdo, datum“ až po první změně stavu*

Text notifikace (náhled v upozornění na mobilu):
`🧾 *{ID}* · {jméno} žádá o proplacení *{částka}* · {oddíl} · {akce} – {stav}`

### S2 – Tlačítka

| Stav | Tlačítka |
|---|---|
| Podáno | **Schválit** (zelené) · Vrátit k doplnění · Zamítnout (červené) |
| Vráceno k doplnění | **Schválit** · Zamítnout |
| Schváleno | Označit jako proplacené |
| Proplaceno, Zamítnuto, Zaúčtováno | žádná |

Potvrzovací okna:

| Tlačítko | Nadpis | Text | Tlačítka okna |
|---|---|---|---|
| Zamítnout | Zamítnout | Opravdu zamítnout žádost? Žadatel dostane e-mail. | Ano / Zpět |
| Označit jako proplacené | Označit jako proplacené | Platba byla odeslána? Pokud jste platili s VS žádosti, označí se to samo po spárování s Fio. | Ano / Zpět |

### S3 – Varování (kontroly žádosti)
*Kód:* `Lib.js` → `computeWarnings`.

- Celkovou částku nejde přečíst jako číslo.
- Součet položek v popisu ({součet}) nesedí s celkovou částkou ({částka}).
- Číslo účtu neprošlo kontrolou – ověřte v tabulce.
- Žádost nemá přiložený doklad.

---

## 3. Slack – vlákno žádosti

### V1 – Změna stavu
*Kód:* `Main.js` → `onStatusChanged`.

> {ikona} *{stav}* · {kdo}, {datum}

Ikony: 👍 Schváleno · ↩️ Vráceno k doplnění · ⛔ Zamítnuto · ✅ Proplaceno · 📒 Zaúčtováno.

`{kdo}` podle toho, jak se stav změnil:

| Zdroj změny | Hodnota |
|---|---|
| tlačítko ve Slacku | `@{slack jméno}` |
| ruční změna v tabulce | e-mail toho, kdo změnu udělal |
| spárování z Fio | `platba nalezena ve Fio` |

### V2 – QR platba (po schválení)
*Kód:* `Qr.js` → `postQrToSlack`. Obrázek QR + komentář:

> 💳 *QR platba* k žádosti {ID} · {částka} · VS {VS} · příjemce {jméno}
> Naskenujte v bankovní aplikaci. Po odeslání platby se žádost do hodiny sama označí jako proplacená.

### V3 – QR nejde vytvořit
> ⚠️ QR platbu nejde vytvořit – číslo účtu nebo částka neprošly kontrolou. [Opravte je v tabulce].

### V4 – Nahrání QR selhalo
> ⚠️ QR platbu se nepodařilo nahrát ({technická chyba, např. „Slack files.getUploadURLExternal selhal: … missing_scope“}). Najdete ji v tabulce: *Proplácení → QR platby*.

### V5 – Připomínka místo QR (jen když `SLACK_POST_QR=false`)
Přidává se k V1 při schválení:
> 💳 K proplacení: v tabulce menu *Proplácení → QR platby* (platit s VS {VS})

---

## 4. Slack – hlášky viditelné jen tomu, kdo klikl

*Kód:* `WebApp.js` → `doPost`.

| Situace | Text |
|---|---|
| Kliká někdo, kdo není schvalovatel | 🙅 Žádosti může schvalovat jen vedoucí střediska, hospodář nebo pověřená osoba. (tvoje Slack ID: {U…}) |
| Žádost není v tabulce | Žádost {ID} jsem v tabulce nenašel. |
| Akce v aktuálním stavu nejde | Žádost {ID} už je ve stavu „{stav}“, akci „{tlačítko}“ nelze provést. |
| Po Vrátit / Zamítnout | Žadatel dostal e-mail o změně stavu. Napiš mu prosím důvod – do vlákna, nebo do sloupce „Poznámka hospodáře“ v tabulce. |
| Chyba skriptu | ⚠️ Akci se nepodařilo dokončit, správce dostal upozornění. |

---

## 5. Tabulka

### T1 – Menu *Proplácení*
Nastavit tabulku · Doplnit ID starším žádostem · QR platby (schválené žádosti) ·
Spárovat platby z Fio · Instalovat triggery.

### T2 – Krátká oznámení vpravo dole
- Triggery nainstalovány.
- Tabulka nastavena.
- Doplněno ID: {počet}

### T3 – Dialog *QR platby – schválené žádosti ({počet})*
*Kód:* `Qr.js` → `buildQrDialogHtml`.

> Naskenujte QR v mobilním bankovnictví a zkontrolujte údaje. Celkem k proplacení: **{součet}**. Platba s VS se do hodiny sama spáruje a žádost přejde do stavu Proplaceno.

Ke každé žádosti:
- QR kód,
- nadpis `{ID} · {částka}`,
- řádky Příjemce, Účet, VS, Oddíl, Akce / dotace, Schválil.

Další texty v dialogu:

| Situace | Text |
|---|---|
| Žádost nemá platný účet nebo částku | QR nelze vytvořit – zkontrolujte číslo účtu a částku v tabulce. |
| Nic nečeká na proplacení | Žádné schválené žádosti nečekají na proplacení. 🎉 |

### T4 – Upozornění pro neschvalovatele
> QR platby může zobrazit jen schvalovatel (vlastnost APPROVERS).
>
> Skript vás vidí jako: {e-mail}. Doplňte tento e-mail do APPROVERS.
> *nebo, když e-mail nezjistí:* Skript nezjistil váš e-mail. Bývá to tím, že jste v prohlížeči přihlášeni k více Google účtům – otevřete tabulku v anonymním okně jen s jedním účtem.

### T5 – Hodnoty ve sloupcích
- **Stav:** Podáno, Schváleno, Vráceno k doplnění, Zamítnuto, Proplaceno, Zaúčtováno.
- **Schválil:** `Slack: {slack jméno} ({U…})` nebo e-mail.
- **Popis ochrany rozsahu:** Proplácení – správní sloupce.

### T6 – Názvy příloh na Drive
`{ID}_{jméno a příjmení}_{oddíl}_{částka}Kc_{pořadí}.{přípona}`. Jméno a oddíl jsou bez diakritiky, malými písmeny a s pomlčkami, jméno má max. 40 znaků. Příklad: `2026-0183_jana-novakova_vlcata_1161,58Kc_01.jpg`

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

1. **Tykání a vykání se mísí.**
   - E-maily žadatelům a hlášky po kliknutí tykají („Napiš mu prosím důvod“).
   - Slack vlákno a dialog v tabulce vykají („Naskenujte“, „Opravte je“, „Najdete“).
   - Doporučuji sjednotit, ve skautském prostředí nejspíš na tykání.
2. **Podpis „Hospodář střediska“** je pod všemi e-maily, i když žádost schválil vedoucí
   střediska nebo jiná pověřená osoba. Alternativa: „Hospodaření střediska Kukleny“ nebo jméno konkrétního člověka.
3. **„Důvod ti sdělí @hospodar“** obsahuje Slack přezdívku. Žadatel, který na Slacku
   není, nemusí vědět, o koho jde. Lepší je jméno, nebo text bez jména.
4. **„Prosím doplň žádost a pošli ji znovu“:** nové odeslání formuláře vytvoří novou žádost
   s novým ID a vrácená zůstane ve stavu *Vráceno*. Buď to tak nechat a v e-mailu to říct
   („pošli novou žádost“), nebo doplnit možnost upravit původní odpověď formuláře.
5. **Odesílatel e-mailů** je Google účet vlastníka skriptu. Žadatelé uvidí jako odesílatele
   jeho adresu a odpovědi půjdou na ni. Pokud to má být sdílená adresa střediska, musí skript
   vlastnit (nebo přes ni odesílat) ten účet.
