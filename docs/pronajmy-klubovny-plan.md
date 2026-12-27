# Pronájmy klubovny: plán nového řešení

Stav k 13. 12. 2026. Podrobné zdůvodnění, nálezy a varianty jsou v
[`pronajmy-klubovny-navrh.md`](pronajmy-klubovny-navrh.md).

## Rozhodnutí

| Téma | Rozhodnutí |
|---|---|
| Architektura | **Varianta A:** samostatný projekt, oddělený od proplácení |
| Formulář | Nový formulář pro **správce**, vyplňuje se po skončení pronájmu |
| Tabulka | Nová tabulka „Pronájmy klubovny“. Stará „Cena pronájmu“ zůstane jako archiv |
| Skript | Nový Apps Script ve stejném repozitáři, nasazovaný přes clasp |
| Slack | **Nová aplikace „Pronájmy klubovny“** s tlačítkem *Faktura vystavena*. UctoBot nejde použít, jeho Interactivity patří proplácení |
| Fakturační údaje | Z rezervační tabulky podle čísla rezervace (*Request #*) |
| Pravidla | 1 pronájem = 1 rezervace = 1 faktura. V klubovně je vždy jen jeden pronájem, elektřinu hradí celou nájemce. Ceník je stejný pro členy i nečleny |
| Schválená rezervace | Stav *Complete* nebo *Complete_* |
| Faktura | Vystavuje se ručně v ESO (hospodář nebo pověřená osoba). Platby páruje ESO, Fio se nepoužívá |
| Městský poplatek | Skript ho nepočítá, částka ve Slacku je bez něj. Hospodář ho k faktuře přidá ručně (rozhodnuto 27. 12. 2026) |
| Současný skript | Neopravuje se, po spuštění nového řešení se vypne |

## Výsledné flow

Kdo dělá který krok a kde to probíhá. Lidé dělají jen kroky 1, 3, 6 a 7, zbytek je
automatický.

| # | Kdo | Co | Kde |
|---|---|---|---|
| 1 | **Nájemce** | Požádá o rezervaci. Schválení probíhá jako dnes | Rezervační formulář → tabulka *Rezervace (odpovědi)* |
| 2 | Skript, každou noc | Nabídne schválené rezervace k výběru | čte *Rezervace (odpovědi)* → plní *Formulář správce* |
| 3 | **Správce** | Po pronájmu vybere rezervaci, opíše elektroměr, zadá osobonoci | *Formulář správce* |
| 4 | Skript, hned po odeslání | Dohledá organizaci a fakturační údaje, spočítá cenu, zkontroluje chyby | čte *Rezervace (odpovědi)* → zapíše do tabulky *Pronájmy klubovny* |
| 5 | Skript | Pošle zprávu s tlačítkem *Faktura vystavena* | Slack |
| 6 | **Hospodář** | Vystaví fakturu, údaje opíše z řádku tabulky | *Pronájmy klubovny* → ESO |
| 7 | **Hospodář** | Klikne *Faktura vystavena* | Slack |
| 8 | Skript | Zapíše kdo a kdy, zprávu označí jako vyřízenou | *Pronájmy klubovny* a Slack |
| 9 | ESO | Spáruje platbu od nájemce | ESO |
| – | Skript, každé pondělí | Připomene pronájmy bez faktury starší než 7 dní | Slack |

### Krok za krokem

1. **Nájemce** pošle žádost o rezervaci (stávající formulář, beze změny). Po schválení
   vznikne událost v kalendáři.
2. **Skript** každou noc doplní schválené rezervace (odjezd za posledních 60 dní až
   příštích 7 dní) do rozbalovacího seznamu *Rezervace* ve formuláři správce, ve tvaru
   `#123 · Název · 17.–19. 4.`.
3. **Správce** po pronájmu vyplní formulář:
   - *Rezervace* (výběr, povinné),
   - stavy elektroměru VT1 a NT2 na začátku a na konci,
   - počet osobonocí,
   - skutečný příjezd / odjezd (jen když se lišil od rezervace),
   - poznámku.
4. **Skript** hned po odeslání:
   - podle *Request #* dohledá organizaci a fakturační údaje a vezme termín z rezervace,
   - spočítá spotřebu a cenu podle ceníku platného k datu příjezdu,
   - všechno zapíše do řádku **jako hodnoty** (pozdější změna ceníku starou cenu nezmění),
   - zkontroluje data (konec před začátkem, klesající elektroměr, nekladná cena),
   - pošle zprávu do Slacku s tlačítkem *Faktura vystavena*.
5. **Hospodář** otevře odkaz na řádek, opíše fakturační údaje do ESO, vystaví fakturu
   a ve Slacku klikne *Faktura vystavena*. Kliknout smí jen pověřené osoby.
6. **Skript** zapíše do tabulky kdo a kdy a zprávu ve Slacku změní na
   „✅ Faktura vystavena – jméno, datum“.
7. **ESO** spáruje platbu od nájemce.
8. **V pondělí** připomínka do Slacku: pronájmy bez vystavené faktury starší než 7 dní.
   Záložně každou hodinu skript dožene zprávy, které se nepodařilo poslat.

### Co jde do Slacku a co ne

- **Do Slacku:** organizace, termín, částka, upozornění, odkaz na řádek.
- **Jen v tabulce:** fakturační adresa a IČO, protože u části rezervací jde o soukromé osoby.

## Součásti

| Součást | Obsah |
|---|---|
| Formulář správce | Rezervace, elektroměr VT1/NT2 začátek a konec, osobonoci, skutečný termín, poznámka |
| Tabulka, list odpovědí | Odpovědi formuláře a vpravo sloupce skriptu: Request #, Organizace, Fakturační údaje, Příjezd, Odjezd, Spotřeba VT1/NT2, Sazby, Cena, Slack ts, Faktura vystavil, Faktura vystavena dne |
| Tabulka, list Ceník | Platí od, VT1 Kč/kWh, NT2 Kč/kWh, osobonoc Kč (dnes 8 / 6 / 65) |
| Apps Script | Po odeslání formuláře, `doPost` pro tlačítka, noční obnova seznamu rezervací, hodinová záloha, pondělní připomínka |
| Vlastnosti skriptu | `SLACK_BOT_TOKEN`, `SLACK_VERIFICATION_TOKEN`, `SLACK_TEAM_ID`, `SLACK_CHANNEL_ID`, `SLACK_INVOICER_IDS`, `RESERVATIONS_SHEET_ID`, `ADMIN_EMAIL` |
| Slack aplikace | Bot s `chat:write` a Interactivity na `/exec` webové aplikace skriptu |

## Postup zavedení

| # | Krok | Kdo |
|---|---|---|
| 1 | Založit Slack aplikaci z manifestu (návrh, část 7) a nainstalovat do workspace | ty |
| 2 | Napsat skript a testy v repozitáři; `setup()` založí formulář, tabulku, ceník a triggery. **Hotovo:** [`apps-script/pronajmy-klubovny`](../apps-script/pronajmy-klubovny/README.md) | Claude |
| 3 | Nahrát skript (clasp), vyplnit Vlastnosti skriptu, spustit `setup()`, nasadit webovou aplikaci, URL dát do Slack aplikace | ty, s návodem |
| 4 | Test: testovací rezervace → formulář správce → zpráva → tlačítko | ty a Claude |
| 5 | Přechod: správci poslat nový formulář, starý formulář zavřít pro odpovědi, smazat triggery starého skriptu | ty |
| 6 | Zrušit webhook pronájmů v UctoBotu (*Incoming Webhooks*) | ty |

## Otevřené body

- **Zkontrolovat 17.–19. 4. 2026:** dvě schválené rezervace od různých organizátorů,
  ale jen jeden záznam pronájmu. Mohla chybět faktura.
- **Slack ID** hospodáře a pověřených osob, které smí klikat na *Faktura vystavena*.
- **Kanál:** stejný jako dnes, nebo nový?
- **Ceník:** od kdy platí sazby 8 / 6 / 65 Kč?
- **Vlastník** formuláře, tabulky a skriptu: osobní účet, nebo účet střediska?
  Při odchodu vlastníka přestanou triggery běžet.
