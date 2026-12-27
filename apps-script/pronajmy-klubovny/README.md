# Apps Script – pronájmy klubovny

Samostatný projekt vázaný na novou tabulku „Pronájmy klubovny“. Nahrazuje starý
skript „Nový pronájem“ s webhookem v UctoBotu. Proč a jak je popsané v
[`docs/pronajmy-klubovny-plan.md`](../../docs/pronajmy-klubovny-plan.md) a
[`docs/pronajmy-klubovny-navrh.md`](../../docs/pronajmy-klubovny-navrh.md).

## Co dělá

| Kdy | Co |
|---|---|
| Každou noc (2–3 h) a po každém odeslání | Do otázky *Rezervace* ve formuláři správce dá schválené rezervace (*Complete*, *Complete_*) s odjezdem za posledních 60 dní až příštích 7 dní, které ještě nemají záznam. Poslední volba je *Bez rezervace*. |
| Po odeslání formuláře | Podle čísla rezervace dohledá akci, kontaktní osobu, e-mail a fakturační údaje. Spočítá spotřebu a cenu podle listu *Ceník* platného k datu příjezdu a zapíše všechno do řádku jako hodnoty. Pošle do Slacku zprávu s akcí, termínem, částkou, rozpisem, upozorněními, odkazem na řádek a tlačítky *Faktura vystavena* a *Faktura odeslána*. |
| Tlačítko *Faktura vystavena* | Smí jen `SLACK_INVOICER_IDS`. Zapíše *Faktura vystavil* a *Faktura vystavena dne*, z tlačítka udělá „✅ Faktura vystavena: @jméno, datum“. |
| Tlačítko *Faktura odeslána* | Smí jen `SLACK_INVOICER_IDS`. Zapíše datum do *Faktura odeslána dne*, z tlačítka udělá „✅ Faktura odeslána: @jméno, datum“. Na *Faktura vystavena* nezávisí a připomínku neovlivní. |
| Každou hodinu | Doposlání zpráv, které po odeslání formuláře neodešly (chyba je ve sloupci *Chyba*, e-mail na `ADMIN_EMAIL` jen při nové chybě). |
| Pondělí 8–9 h | Připomínka do Slacku: pronájmy bez vystavené faktury starší než 7 dní a záznamy bez odeslané zprávy. |

Upozornění, která zprávu nezastaví: rezervace nenalezená nebo neschválená, chybí fakturační
údaje, ke stejné rezervaci už je záznam, skutečný termín se liší od rezervace, odjezd před
příjezdem, pobyt delší než 14 dní, klesající elektroměr, chybí sazby v ceníku, nulová cena.

Do Slacku nejde fakturační adresa, IČO, jméno ani e-mail nájemce. Ty jsou jen v tabulce.

## Soubory

| Soubor | Obsah |
|---|---|
| `src/Lib.js` | Čistá logika: rezervace, výběr do formuláře, ceník, výpočet, upozornění, Slack zpráva, ověření kliknutí. Testy: `tests/pronajmy-lib.test.js` |
| `src/Main.js` | `setup()`, menu, triggery, zpracování odpovědi, doposlání, obnova výběru, připomínka |
| `src/Sheet.js` | Sloupce listu *Pronájmy*, čtení rezervací a ceníku |
| `src/Slack.js` | `chat.postMessage`, `chat.update`, ephemeral odpověď |
| `src/WebApp.js` | `doPost` pro tlačítka |
| `src/Config.js` | Vlastnosti skriptu |
| `legacy/Kod.gs` | Opravená verze starého skriptu, jen pro případ, že by stará tabulka zůstala. Nenahrává se. |

Celý tok simuluje `tests/pronajmy-sim.test.js` (`npm test` v kořeni repozitáře).

## Nasazení

Předpoklad: účet, pod kterým skript poběží (vlastník tabulky), má přístup ke čtení
tabulky *Rezervace (odpovědi)*. Triggery běží pod vlastníkem; když účet odejde, přestanou.

1. **Slack aplikace.** Založ ji z manifestu v návrhu, část 7, nainstaluj do workspace
   a pozvi bota do kanálu (`/invite @Pronájmy klubovny`). `request_url` zatím nech
   se zástupným textem, doplní se v kroku 6.
2. **Tabulka a projekt.** Vytvoř prázdnou tabulku „Pronájmy klubovny“ → *Rozšíření →
   Apps Script*. V *Nastavení projektu* zkopíruj ID skriptu.
3. **Nahrát kód** přes [clasp](https://github.com/google/clasp):

   ```bash
   cd apps-script/pronajmy-klubovny && cp .clasp.json.example .clasp.json
   ```

   Do `.clasp.json` doplň `scriptId` (soubor je v `.gitignore`), pak:

   ```bash
   clasp push
   ```

4. **Vlastnosti skriptu** (*Nastavení projektu → Vlastnosti skriptu*):

   | Vlastnost | Hodnota |
   |---|---|
   | `SLACK_BOT_TOKEN` | *OAuth & Permissions → Bot User OAuth Token* (`xoxb-…`) |
   | `SLACK_VERIFICATION_TOKEN` | *Basic Information → App Credentials → Verification Token* |
   | `SLACK_TEAM_ID` | ID workspace (`T…`) |
   | `SLACK_CHANNEL_ID` | ID kanálu (`C…`, v detailu kanálu dole) |
   | `SLACK_INVOICER_IDS` | Slack ID hospodáře a pověřených osob (`U…`), oddělená čárkou |
   | `RESERVATIONS_SHEET_ID` | ID tabulky *Rezervace (odpovědi)* z její adresy |
   | `ADMIN_EMAIL` | volitelné, kam posílat chyby |
   | `RESERVATIONS_SHEET_NAME` | volitelné, když rezervace nejsou na prvním listu |
   | `SLACK_MENTION` | volitelné, např. `<!channel>` na začátek zprávy |
   | `REMINDER` / `REMINDER_DAYS` | volitelné, `false` vypne připomínku; počet dní (výchozí 7) |

   Tokeny patří jen sem, nikdy do kódu ani do repozitáře.

5. **`setup()`.** V editoru vyber funkci `setup` → *Spustit* a povol oprávnění. Skript
   založí list *Ceník* (8 / 6 / 65 Kč), formulář správce s listem *Pronájmy*, naplní
   výběr rezervací a nainstaluje triggery. Adresu formuláře najdeš v protokolu
   spuštění. Na listu *Ceník* oprav datum *Platí od*.
6. **Webová aplikace.** *Nasadit → Nové nasazení → Webová aplikace*, spouštět jako „Já“,
   přístup „Kdokoli“. Adresu `/exec` vlož do Slack aplikace → *Interactivity & Shortcuts
   → Request URL*. Po každé změně kódu je potřeba nasazení aktualizovat (*Spravovat
   nasazení → upravit → Nová verze*), adresa zůstane stejná.
7. **Test.** Odešli formulář s volbou *Bez rezervace* a vyplněným skutečným termínem,
   zkontroluj zprávu a klikni na *Faktura vystavena* i *Faktura odeslána* (z účtu v `SLACK_INVOICER_IDS`
   i z jiného). Testovací řádek pak smaž z listu a zprávu ze Slacku.
8. **Přechod.** Pošli správci odkaz na nový formulář. Starý formulář přepni na
   *Nepřijímat odpovědi* a ve starém skriptu „Nový pronájem“ smaž oba triggery.
9. **Úklid.** V UctoBotu smaž webhook pronájmů (*Incoming Webhooks*).

## Provoz

- **Oprava záznamu:** oprav odpovědi formuláře v levé části řádku, vymaž *Slack ts*
  a starou zprávu ve Slacku. Pak zvol *Pronájmy → Doposlat chybějící zprávy do Slacku*,
  jinak nová zpráva odejde do hodiny. Skript při tom řádek přepočítá z odpovědí,
  rezervace a ceníku a **přepíše ruční úpravy** sloupců *Request #* až *Upozornění*,
  tedy i ceny a fakturačních údajů. Samotná úprava odpovědí nic nepřepočítá.
- **Chybějící fakturační údaje:** doplň je v rezervační tabulce a pošli zprávu znovu,
  nebo je zapiš přímo do řádku. Ruční zápis udělej až po případné opravě záznamu,
  jinak se přepíše.
- **Záznam ke špatné rezervaci:** smaž řádek (nebo jeho *Request #*), rezervace se
  po *Pronájmy → Obnovit seznam rezervací* vrátí do výběru.
- **Nové sazby:** přidej řádek do listu *Ceník* s datem *Platí od*. Starší záznamy se
  nemění, mají sazby zapsané jako hodnoty.
- **Faktura vystavená mimo Slack:** stačí ručně vyplnit *Faktura vystavena dne*,
  připomínka ji pak vynechá.
- **Sdílení tabulky:** obsahuje fakturační údaje, jména a e-maily nájemců. Sdílej ji
  jen s hospodářem a správcem.
- **Oprávnění skriptu:** čtení a zápis tabulek (kvůli čtení rezervační tabulky jde
  o všechny tabulky dostupné vlastníkovi), formuláře, triggery, volání Slacku a e-mail
  správci.
