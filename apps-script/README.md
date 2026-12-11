# Apps Script – proplácení dokladů

Skript je vázaný na tabulku „Proplacení dokladů (Odpovědi)“. Dělá tohle:

- **Po odeslání formuláře:**
  - přidělí žádosti ID `RRRR-NNNN` a variabilní symbol, nastaví stav *Podáno*,
  - zkontroluje částku, součet položek, číslo účtu (modulo 11) a přílohy,
  - přejmenuje přílohy na `ID_oddil_castkaKc_NN.ext`,
  - pošle do Slacku zprávu a vlákno **bez osobních údajů**,
  - pošle žadateli potvrzovací e-mail.
- **Při ruční změně sloupce Stav:**
  - doplní, kdo a kdy žádost schválil, případně datum proplacení,
  - napíše do Slack vlákna a pošle žadateli e-mail.
- **Jednou za hodinu (když je nastavený `FIO_TOKEN`):** spáruje odchozí platby z Fio
  se schválenými žádostmi podle VS nebo ID ve zprávě a částky a nastaví stav *Proplaceno*.

## Struktura

| Soubor | Obsah |
|---|---|
| `src/Lib.js` | Čisté funkce (parsování, validace, zprávy, párování). Testované v `tests/`. |
| `src/Config.js` | Načtení konfigurace ze Script Properties. |
| `src/Main.js` | Menu, `onFormSubmit`, `onStatusEdit`, e-maily, triggery. |
| `src/Sheet.js` | Správní sloupce, validace stavů, ochrana rozsahu, doplnění ID. |
| `src/Slack.js` | `chat.postMessage`. |
| `src/Fio.js` | Stažení pohybů z Fio API a párování. |

## Nastavení (jednorázově)

> Postup předpokládá, že skript nejdřív vyzkoušíte na **kopii** formuláře a tabulky
> a s testovacím Slack kanálem.

1. **Vyměnit Slack token.** Starý token je v kódu původního skriptu, proto ho zneplatněte:
   v [api.slack.com/apps](https://api.slack.com/apps) zvolte aplikaci, otevřete *OAuth & Permissions*,
   token zrušte (*Revoke*) a aplikaci přeinstalujte. Bot potřebuje jen scope `chat:write`.
2. **Nahrát kód** přes [clasp](https://github.com/google/clasp):
   ```bash
   npm install -g @google/clasp
   ```
   ```bash
   clasp login
   ```
   ```bash
   cd apps-script && cp .clasp.json.example .clasp.json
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
5. V tabulce spusťte *Proplácení → Nastavit tabulku*. Přidá správní sloupce, rozbalovací
   seznam stavů a ochranu správních sloupců. Potom spusťte *Doplnit ID starším žádostem*.

### Fio token

V internetovém bankovnictví Fio otevřete *Nastavení* → *API* → *Přidat nový token*.
Zvolte účet, ze kterého se proplácí, a oprávnění **pouze sledovat účet**. Token jen pro
čtení nejde zneužít k odeslání platby. Fio povoluje jeden dotaz na token za 30 s,
skript se ptá jednou za hodinu.

### Slack workflow

Skript posílá zprávu stejně jako dřív: hlavní zprávu a za ni vlákno. Mezi nimi čeká 7 s
(`SLACK_THREAD_DELAY_MS`), aby se stihlo spustit stávající Slack workflow s tlačítkem.
Text hlavní zprávy se ale změnil. Pokud workflow filtruje zprávy podle textu
(např. „chce proplatit“), upravte filtr.

## Testy

```bash
npm test
```

Testy pokrývají `src/Lib.js`. Kód, který volá Google služby, se ověřuje ručně na kopii
tabulky (viz `docs/proplaceni-dokladu-navrh.md`, sekce Testování).
