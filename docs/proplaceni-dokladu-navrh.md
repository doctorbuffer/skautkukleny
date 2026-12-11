# Proplácení dokladů – posouzení současného řešení a návrh zlepšení

Stav k 11. 12. 2026. Podklady: Apps Script „Slack notifikace“ (přečten celý kód), tabulka
„Proplacení dokladů (Odpovědi)“ (záhlaví a vzorek řádků). Formulář samotný ani složku se skeny
jsem přes Google konektor neotevřel (formulář jsem nenašel, složka vrací „not found“), takže
jeho nastavení (povinná pole, validace, limity souborů) odvozuji jen z dat v tabulce.

---

## 1. Jak to funguje dnes

```
Žadatel ──► Google Form ──► Sheet „Odpovědi formuláře 1“ ──► Apps Script onFormSubmit
                  │                                               │
                  └──► Drive (složka uploadů formuláře)           └──► Slack kanál: zpráva + vlákno
                                                                        se všemi poli formuláře
```

- **Objem:** ~180 žádostí od dubna 2022, tj. zhruba 40 ročně, se špičkami kolem podzimních
  výprav a tábora. Jednotlivé částky od desítek Kč po ~19 000 Kč.
- **Pole formuláře (záhlaví tabulky):** časová značka, e-mail, jméno, datum narození, trvalé
  bydliště, číslo účtu, doklady (volný text), celková částka, upload skenů, a ve třech
  sloupcích oddíl / účel.
- **Skript:** při odeslání pošle do Slacku zprávu „X chce proplatit N Kč na účet …“, počká 7 s
  a do vlákna vypíše **všechna vyplněná pole** včetně odkazu na tabulku.
- **Co v systému chybí:** stav žádosti (schváleno / zamítnuto / proplaceno / zaúčtováno),
  kdo a kdy schválil a proplatil. Sloupce M–R jsou prázdné, takže evidence proplacení
  pravděpodobně žije jen ve Slacku nebo v hlavě hospodáře.

---

## 2. Nálezy

### 🔴 Kritické – řešit hned

| # | Nález | Riziko |
|---|---|---|
| K1 | **Slack bot token (`xoxb-…`) je natvrdo v kódu skriptu.** | Kdokoli s přístupem ke skriptu (i k jeho historii verzí) může jménem bota psát a podle scopes i číst ve slacku střediska. Token je nutné **zrotovat** (reinstall Slack app / regenerate) a uložit do *Script Properties*. Pouhé smazání z kódu nestačí – zůstává ve verzích projektu. |
| K2 | **Do Slacku se posílají osobní údaje:** datum narození, trvalé bydliště, číslo účtu, e-mail. | Vidí je každý člen kanálu, zůstávají v historii Slacku, nejdou rozumně smazat. To je v rozporu s minimalizací údajů (GDPR) – a u nezletilých žadatelů (rádci, roveři) je to citlivější. |
| K3 | Datum narození a trvalé bydliště se sbírají **u každé žádosti** znovu. | Pokud je účetní nevyžaduje (ověřit – viz otázky), jde o zbytečně sbírané údaje. Pokud vyžaduje, stačí je mít v tabulce s omezeným přístupem, ne ve Slacku. |

### 🟠 Důležité

| # | Nález |
|---|---|
| D1 | **Žádný stavový workflow.** Nevidíte na jednom místě, co je neproplacené, kolik dlužíte a komu, ani kdo co schválil. |
| D2 | **Doklady a částky jsou volný text.** Položky se vypisují ručně („Jídlo 609,48\nJídlo 492,30…“), celková částka se nekontroluje proti součtu položek, desetinné čárky/tečky se mísí. |
| D3 | **Oddíl / účel je nekonzistentní:** tři sloupce pro totéž (pozůstatek změn formuláře), volný text typu „Tábor“, „Vzdělávací akce – zdravoťák“, „vůdcovský kurz“. Bez číselníku nejde sestavit přehled výdajů po oddílech / akcích / zdrojích financování (dotace!). |
| D4 | **Testovací záznamy v ostrých datech** (oddíl „test“, částky 1 Kč, „adfasdf“). Kazí součty a reporty. |
| D5 | **Skript je křehký:** sahá na pole podle pořadí (`formData[2]`, `[5]`, `[7]`) – přidání otázky do formuláře rozbije zprávu. Hlavičky bere z řádku 1, který se nekryje s počtem sloupců. |
| D6 | **Chyby se jen logují.** Když Slack neodpoví nebo token expiruje, nikdo se to nedozví a žádost „zapadne“. |
| D7 | `Utilities.sleep(7000)` jako obezlička kvůli Slack workflow – každé odeslání drží skript 7 s a skrývá skutečný problém (pořadí zpráv / trigger workflow). |
| D8 | **Číslo účtu bez validace** – překlep se zjistí až v bance. |

### 🟡 Drobnosti

- Skeny mají názvy dle žadatele, ne dle žádosti; dohledání dokladu k řádku jde jen přes odkaz.
- Žadatel nedostane potvrzení se shrnutím ani info, že bylo proplaceno.
- Odkaz ve Slacku vede na tabulku, ne na konkrétní řádek.
- Nejasná retence: jak dlouho se uchovávají skeny a osobní údaje (účetní doklady 5–10 let, osobní údaje jen po nezbytnou dobu).

---

## 3. Návrh cílového stavu

### Workflow žádosti

```
Podáno ──► Schváleno (vedoucí oddílu / hospodář) ──► Proplaceno (hospodář) ──► Zaúčtováno
   └──────► Zamítnuto / Vráceno k doplnění
```

### Komponenty

1. **Formulář (upravený)**
   - Pryč datum narození a bydliště (nebo jen jednou – viz „Registr žadatelů“ níže).
   - Oddíl jako **výběr z číselníku**, účel/akce jako výběr + volitelný text, nově *zdroj
     financování* (provoz / dotace / akce) – pokud to hospodář potřebuje.
   - Číslo účtu s **validací regexem** (`^(\d{0,6}-)?\d{2,10}/\d{4}$`).
   - Částka jako číslo s validací.
   - Zaškrtávací potvrzení „doklady jsou na jméno střediska / odpovídají skutečnosti“.

2. **Tabulka**
   - List **Žádosti** (odpovědi formuláře, nemění se ručně) + nové sloupce: `ID`, `Stav`,
     `Schválil`, `Datum schválení`, `Proplaceno dne`, `Poznámka hospodáře`, `Slack ts`.
   - List **Číselníky** (oddíly, akce, zdroje financování).
   - List **Přehled** – kontingenční tabulka: neproplaceno celkem, výdaje po oddílech / akcích / měsících.
   - Ochrana rozsahů: osobní údaje vidí jen hospodář a vedoucí střediska.

3. **Apps Script (přepsaný)**
   - Token v `PropertiesService` (Script Properties), ne v kódu.
   - Pole podle **názvů otázek** (`e.namedValues`), ne podle indexů.
   - Slack zpráva **bez osobních údajů**: kdo, kolik, oddíl, účel, počet dokladů, odkaz na
     konkrétní řádek. Číslo účtu nikdy do Slacku.
   - Při odeslání vygeneruje `ID` (např. `2026-0183`), přejmenuje skeny na
     `2026-0183_vlcata_1161Kc_01.jpg` a přesune je do podsložky roku.
   - **Potvrzovací e-mail žadateli** se shrnutím a ID.
   - Upozornění na chybu (e-mail správci / zpráva do kanálu), když volání Slacku selže.
   - Změna stavu v tabulce (rozbalovací seznam) → `onEdit` trigger → odpověď do vlákna ve
     Slacku („✅ proplaceno 12. 12.“) a e-mail žadateli.

4. **Pro hospodáře: QR platba**
   - Ke každé schválené žádosti skript vygeneruje **QR kód pro platbu (formát SPAYD)** s
     účtem, částkou a zprávou `Proplaceni 2026-0183`. Hospodář jen naskenuje v bankovní
     aplikaci – odpadá přepisování čísel účtů. QR se zobrazí v tabulce nebo v soukromé
     zprávě hospodáři, **ne ve veřejném kanálu**.

5. **Volitelně (fáze 3)**
   - **Slack tlačítka** „Schválit / Zamítnout / Proplaceno“ přímo ve zprávě (Slack
     interactivity → Apps Script Web App `doPost`). Pohodlné, ale vyžaduje veřejný endpoint
     a ověřování podpisu požadavků.
   - **Párování s bankou** (např. přes API banky, má-li ho středisková banka) – automatické
     označení „proplaceno“, když odejde platba se zprávou obsahující ID.
   - **Vytěžení dokladů** (OCR / AI) – návrh položek a částek ze skenu, kontrola součtu.
   - Export pro pokladní knihu / účetnictví (skautIS Hospodaření) – CSV ve tvaru, jaký
     hospodář importuje nebo přepisuje.
   - Kód skriptu verzovat v tomto repozitáři přes `clasp`.

---

## 4. Plán implementace

### Fáze 0 – bezpečnost (hned, ~1 hodina)
1. Zrotovat Slack bot token (Slack app → *OAuth & Permissions* → reinstall / revoke).
2. Uložit nový token do *Project Settings → Script Properties* (`SLACK_BOT_TOKEN`,
   `SLACK_CHANNEL_ID`), v kódu číst přes `PropertiesService.getScriptProperties()`.
3. Ze Slack zprávy odstranit datum narození, bydliště, číslo účtu a e-mail.
4. Zkontrolovat sdílení skriptu, tabulky a složky se skeny (kdo má přístup, není „kdokoli s odkazem“).
5. Zvážit, zda smazat starší zprávy ve vlákně s osobními údaji (dle možností Slack plánu).

### Fáze 1 – rychlá zlepšení (1–2 večery)
1. Formulář: číselník oddílů, validace účtu a částky, odstranění nepotřebných osobních údajů.
2. Tabulka: sloupce `ID`, `Stav` (rozbalovací seznam), `Schválil`, `Proplaceno dne`; podmíněné
   formátování; list Přehled.
3. Vyčistit testovací řádky (přesunout do listu „Archiv-test“, ne mazat).
4. Skript: přepsat na `namedValues`, ID žádosti, odkaz na řádek, odstranění `sleep(7000)`,
   upozornění na chyby.
5. Verzovat skript v repozitáři (`clasp`), token jen v Script Properties.

### Fáze 2 – workflow a pohodlí (2–4 večery)
1. `onEdit` → změna stavu se propíše do Slack vlákna + e-mail žadateli.
2. Potvrzovací e-mail po podání.
3. Přejmenování a třídění skenů na Drive.
4. QR platba pro hospodáře.
5. Měsíční souhrn do Slacku: „neproplaceno X žádostí za Y Kč“.

### Fáze 3 – volitelné (dle zájmu)
Slack tlačítka, párování s bankou, vytěžení dokladů, export pro účetnictví.

### Testování
- Kopie formuláře + tabulky + testovací Slack kanál; ostrý formulář přepnout až po ověření.
- Testovací data jen v kopii – v ostré tabulce už žádné „test“ řádky.

---

## 5. Otevřené otázky

1. **Kdo schvaluje a kdo proplácí?** (vedoucí oddílu → hospodář? jen hospodář?) Určuje stavy a oprávnění.
2. **Proč se sbírá datum narození a trvalé bydliště?** Vyžaduje to účetní / pravidla střediska
   (např. pro výdajový doklad), nebo je to pozůstatek? Pokud nejsou potřeba, vypustíme je.
3. **Jak se dnes eviduje „proplaceno“?** Slack reakce, Slack workflow (skript zmiňuje workflow,
   které se nespouštělo), jiná tabulka, skautIS?
4. **Jakou banku středisko používá** a má API? (pro QR stačí jakákoli česká banka, pro
   automatické párování je potřeba API)
5. **Účetnictví:** vede se ve skautIS Hospodaření, externí účetní, jiný systém? V jakém tvaru
   potřebuje podklady?
6. **Potřebujete dělit výdaje podle zdroje financování** (dotace, provoz, akce) pro vyúčtování dotací?
7. **Má kód skriptu žít v tomto repozitáři** (`clasp`) a má k Apps Scriptu přístup víc lidí?
