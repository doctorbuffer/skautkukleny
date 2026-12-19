# Pronájmy klubovny → Slack: posouzení a návrh zlepšení

Stav k 13. 12. 2026. Vychází z kódu projektu Apps Script „Nový pronájem“, z listů tabulky
„Cena pronájmu“ (*Odpovědi formuláře 1*, *calc*) a ze stránek *Spouštěče* a *Spuštění*.
Formulář jsem přímo neotvíral, jeho otázky odvozuji ze sloupců odpovědí.

## Jak to dnes funguje

1. Nájemce (nebo správce) vyplní formulář: příjezd, odjezd, stavy elektroměru VT1/NT2
   na začátku a na konci, počet osobonocí, poznámku.
2. Odpověď se zapíše do listu **Odpovědi formuláře 1** (první list tabulky).
3. List **calc** si data přebírá vzorci `ARRAYFORMULA('Odpovědi formuláře 1'!A2:A)` atd.
   (sloupce A–I, jiné pořadí než v odpovědích). Ve sloupcích J–N počítá spotřebu a cenu
   podle sazeb v řádku 1 (VT1 8 Kč/kWh, NT 6 Kč/kWh, osobonoc 65 Kč). Vzorce J–N jsou
   předvyplněné i do prázdných řádků.
4. Skript `respondToNewRow` vezme poslední řádek v calc. Pokud má cenu (N) a ve sloupci Z
   nemá `SENT`, pošle přes Slack webhook zprávu „je třeba vystavit fakturu“ a zapíše `SENT`.
5. Triggery: **Při odesílání formuláře** a **Při úpravě**, oba volají `respondToNewRow`.

## 1. Proč zpráva odejde až po ruční úpravě (ověřená příčina)

Hned na začátku skriptu je podmínka:

```js
if (ss.getActiveSheet().getName() !== "calc") return;
```

Trigger *Při odesílání formuláře* běží bez otevřeného okna. `getActiveSheet()` pak vrací
**první list** tabulky, tedy *Odpovědi formuláře 1*, ne *calc*. Skript proto hned skončí
a nic nepošle. Zprávu pak pošle až trigger *Při úpravě* ve chvíli, kdy někdo ručně
upraví něco v listu calc. Tehdy je aktivní list calc.

Důkaz ze *Spuštění* pro poslední pronájem (odpověď 6. 12. 2026 16:08:10):

| Čas | Trigger | Log | Výsledek |
|---|---|---|---|
| 16:08:11 | Při odesílání formuláře | žádný | skončil na podmínce, nic neposlal |
| 16:09:08 | Při úpravě | žádný | upravován jiný list |
| 16:09:09 | Při úpravě | „Processing last row identified: 29“ | odeslal, Z29 = SENT |

Trigger je tedy nastavený správně, chyba je v kódu.

**Minimální oprava:** smazat ten jeden řádek s `getActiveSheet()`. Skript stejně čte list
calc podle jména (`getSheetByName("calc")`).

## 2. Opravený skript (pokud zůstane současná tabulka)

> 13. 12. 2026: oprava zatím odložena, zvažuje se nová tabulka a nový skript (části 5 a 6).

[`apps-script/pronajmy-klubovny/legacy/Kod.gs`](../apps-script/pronajmy-klubovny/legacy/Kod.gs) vychází
z dnešního kódu, zpráva ve Slacku vypadá stejně. Změny:

- **Bez podmínky na aktivní list.** To je oprava chyby z části 1.
- **Webhook URL ve Vlastnostech skriptu** (`SLACK_WEBHOOK_URL`), ne v kódu. Viz část 3.
- **Posílá všechny čekající řádky**, ne jen poslední. Když dvě odpovědi přijdou těsně
  po sobě nebo Slack jednou neodpoví, nic se neztratí.
- **Záložní časový trigger jednou za hodinu.** Dožene, co se nepovedlo poslat.
- **Trigger *Při úpravě* už není potřeba.** `setup()` ho smaže a založí *Při odesílání
  formuláře* + hodinový.
- **`LockService`.** Dva souběžné běhy nepošlou stejný řádek dvakrát.
- **Chyba Slacku = běh „Selhalo“.** Google pak pošle vlastníkovi triggeru e-mail.
  Dnes `sendToSlack` chybu jen zaloguje a nikdo se o ní nedozví.
- **Upozornění ve zprávě** (⚠️), když je odjezd před příjezdem, pronájem delší než 14 dní,
  koncový stav elektroměru menší než počáteční nebo cena není kladná.
- **Řádky 3–13 se nikdy neposílají** (`FIRST_SEND_ROW: 14`). Jsou to testy z února
  a pronájem z 22. 2. z doby před skriptem a nemají `SENT`.
- Odkaz na kalendář je volitelný ve vlastnosti `CALENDAR_URL`, protože repozitář je veřejný.
- Funkce `respondToNewRow` zůstává jako vstupní bod, takže stávající trigger funguje
  i před spuštěním `setup()`.

Ověřeno simulací na modelu listu calc (řádky 3–13 bez SENT, 14–29 SENT, nový řádek 30):
odejde jedna zpráva, druhý běh už nic nepošle, staré řádky zůstanou netknuté.
Proti skutečné tabulce a Slacku to ověřené není.

### Nasazení (cca 10 minut)

1. Ve Slacku vygenerovat **nový webhook** pro stejný kanál (viz část 3) a starý zrušit.
2. Apps Script → ⚙️ *Nastavení projektu* → *Vlastnosti skriptu*:
   - `SLACK_WEBHOOK_URL` = nový webhook,
   - `CALENDAR_URL` = odkaz na kalendář, který je dnes v kódu (volitelné).
3. Nahradit obsah `Kód.gs` souborem z repozitáře a uložit.
4. Spustit ručně funkci `setup` a potvrdit oprávnění.
5. V *Spouštěčích* zkontrolovat: *Při odesílání formuláře* + *Časově řízený*, žádný *Při úpravě*.
6. Odeslat testovací odpověď s poznámkou „TEST“. Ověřit zprávu ve Slacku, `SENT` v Z
   a pak testovací řádek **nemazat**, viz riziko v části 4.

## 3. Bezpečnost: webhook natvrdo v kódu

`SLACK_WEBHOOK_URL` je v kódu jako konstanta. Kdo má webhook, může do kanálu posílat
zprávy (včetně `@channel`). Kód skriptu vázaného na tabulku vidí každý, kdo má
k tabulce přístup pro úpravy, a webhook zůstává v historii verzí projektu.
Doporučení: **webhook zrotovat** (krok 1 výše) a číst ho jen z Vlastností skriptu.
Totéž platí pro bot token v projektu „Slack notifikace“ (viz `docs/proplaceni-dokladu-navrh.md`, nález K1).

## 4. Nálezy v tabulce

### Opravit
- **Poznámka z formuláře se do calc vůbec nedostává.** `calc!I3` má vzorec
  `ARRAYFORMULA('Odpovědi formuláře 1'!I2:I)`, ale ukazuje `#REF!`. Pole se nemůže
  rozbalit, protože v I23–I28 je ručně dopsaný text („Rock for people“, „Soukromá akce“,
  „Podzimky“). Ve Slacku je proto u Poznámky „-“, nebo to, co někdo dopsal ručně.
  Oprava: ručně dopsané poznámky přesunout do sloupce *Poznámka* v listu *Odpovědi
  formuláře 1* (příslušné řádky) a buňky I4 a níž v calc vyprázdnit.
- **Stav SENT je v listu calc vedle vzorců.** Když někdo smaže nebo přesune řádek
  v *Odpovědích*, data v calc se posunou, ale sloupec Z ne. Pak se některý pronájem
  nepošle nebo se pošle znovu. Pravidlo: **řádky v odpovědích nemazat**, testy jen označit
  v poznámce. Robustnější varianta pro později: stav zapisovat do listu odpovědí
  (vlastní sloupec za odpověďmi).
- **Překlep v datech:** odpověď z 1. 11. 2026 má příjezd 27. 10. **2027**, odjezd
  10. 11. 2026. Cenu to neovlivní (počítá se z elektroměru a osobonocí), termín ve zprávě
  ale nesedí. Nový skript na to upozorní.

### Zlepšení pro fakturaci
- **Chybí, komu fakturovat.** Formulář se neptá na nájemce. Dnes to suplují poznámky.
  Doplnit povinnou otázku *Nájemce / organizace* (a případně IČ), poslat ji do Slacku.
- **Sazby v řádku 1 platí zpětně.** Změna sazby přepočítá cenu u všech starých pronájmů.
  Při změně ceníku buď vložit staré ceny jako hodnoty, nebo sazby převést na tabulku
  „platí od“.
- **Evidence fakturace v tabulce:** sloupce *Faktura č.* a *Zaplaceno* v calc vedle Z.
  Zpráva ve Slacku je upozornění, ne evidence.
- **Validace ve formuláři:** stavy elektroměru jako číslo s pravidlem *větší než 0*,
  data jako pole *Datum*. Kontrolu, že konec je větší než začátek, formulář neumí, to teď
  dělá skript.
- Formát částky ve zprávě: `23131 Kč` → `23 131 Kč`.

## 5. Nová tabulka a skript: samostatně, nebo v projektu proplácení?

Výchozí stav: formulář vyplňuje **správce** po skončení pronájmu, fakturu pak někdo
**ručně vystaví v ESO**, košilka není potřeba. Pronájmů je asi 17 za rok (2026).

### Varianta A: samostatný projekt (nová tabulka + vlastní Apps Script)

Výhody:
- **Nesahá na proplácení**, které je od 13. 12. 2026 v ostrém provozu. Chyba v pronájmech
  nemůže rozbít proplácení a naopak.
- Jednoduchý kód (pár set řádků), snadno ho převezme někdo jiný.
- Vlastní oprávnění: k tabulce pronájmů nemusí mít přístup lidé z proplácení a naopak.
- Může zůstat ve stejném repozitáři (`apps-script-pronajmy/` s vlastním `.clasp.json`),
  verzovaný a testovaný stejně.
- Do Slacku může posílat **přes stejnou Slack aplikaci** (stejný bot token ve Vlastnostech
  skriptu). Webhook není potřeba.

Nevýhody:
- **Tlačítka ve Slacku** (např. *Vyfakturováno*) nejdou snadno. Slack aplikace má jen
  jednu adresu pro Interactivity a tu už používá proplácení. Řešení: stav fakturace psát
  do tabulky (nebo reakcí ✅ ve Slacku), případně založit druhou Slack aplikaci.
- Pomocné funkce (Slack, formát částek, případně Fio) se zkopírují, ne sdílí.
- Další projekt, další triggery, další Vlastnosti skriptu na údržbu.

### Varianta B: rozšíření projektu proplácení

Výhody:
- Jedna Slack aplikace i s tlačítky (*Vyfakturováno*, *Zaplaceno*), jeden `doPost`.
- Hotové věci: Slack, upozornění na chyby, testy, nasazení přes clasp, pondělní souhrn
  (šel by rozšířit o nevyfakturované / nezaplacené pronájmy).
- Párování plateb z Fio existuje, ale jen pro **odchozí** platby. Pro faktury za pronájem
  by se muselo rozšířit na příchozí platby podle VS. To dává smysl jen tehdy, když VS
  faktury z ESO známe v tabulce a když párování nedělá už ESO.
- Jedno místo s tokeny.

Nevýhody:
- Skript proplácení je vázaný na tabulku proplácení. Formulář a tabulka pronájmů by byly
  „cizí“ (trigger přes `forForm(id)`, tabulka přes `openById`). Funguje to, ale je to
  méně přehledné.
- **Větší riziko:** změna pro pronájmy vyžaduje nasazení celého projektu proplácení.
- Kdo může upravovat tabulku proplácení, vidí i kód pronájmů (nevadí, tokeny v kódu nejsou).
- Projekt roste (už teď kolem 2 000 řádků) a míchá dvě různé agendy.

### Rozhodnutí (13. 12. 2026)

**Varianta A** se **samostatnou Slack aplikací**, aby zůstala tlačítka. Popis v části 7.

## 6. Doplnění fakturačních údajů z rezervací

Nájemci žádají o rezervaci formulářem do tabulky „Rezervace (odpovědi)“. Ta má sloupce
mimo jiné *Příjezd*, *Odjezd*, *Název*, *Typ akce*, *Jste členy Junáka?*,
*Fakturační údaje (název, adresa, IČO)* (jedno textové pole), *Request #*,
*Overall Status* a *Event Status* (rezervace se schvalují a zakládají v kalendáři).

Rozbor (jen souhrnná čísla, osobní údaje jsem nevypisoval):

- 284 rezervací od roku 2020, v roce 2026 48.
- **Od roku 2025 mají fakturační údaje vyplněné všechny rezervace (98 z 98)**, 62 z nich
  obsahuje IČO. Údaje tam tedy jsou.
- Porovnání se 17 pronájmy roku 2026 podle data příjezdu a odjezdu (schválené rezervace):
  - **15×** existuje právě jedna rezervace se stejnými daty. Párování je jednoznačné.
  - **17.–19. 4.:** dvě schválené rezervace od různých organizátorů na stejné dny,
    v pronájmech ale jen jeden záznam. **Stojí za kontrolu, jestli se fakturovaly obě.**
  - **27. 10.–10. 11.** (záznam „Podzimky“ s překlepem v roce): jeden záznam pokrývá
    tři rezervace tří různých organizátorů (28. 10.–1. 11., 6.–8. 11., 7.–8. 11.).
    Faktura ale má být pro každého zvlášť.

### Návrh

- **Ve formuláři správce nová povinná otázka *Rezervace*** (rozbalovací seznam).
  Možnosti doplňuje skript sám, každou noc a po schválení rezervace: schválené rezervace
  s odjezdem v posledních 60 dnech a příštích 7 dnech, ve tvaru
  `#123 · Název · 17.–19. 4.` Navíc možnost *Bez rezervace (vlastní akce střediska)*.
  Správce tak vybírá, nehledá a nepíše. Párování je jednoznačné i ve dvou sporných
  případech výše.
- **Jeden záznam = jedna rezervace = jedna faktura.** V klubovně je vždy jen jeden
  pronájem a elektřinu hradí celou nájemce, i když tam současně probíhá interní akce
  střediska. Elektroměr se tedy nikdy nedělí. Záznam, který pokrývá víc pronájmů (jako
  „Podzimky“), už nevznikne, protože každý záznam patří k jedné rezervaci.
- Skript podle *Request #* dohledá *Název* a *Fakturační údaje* a zapíše je do řádku
  pronájmu (hodnotou, ne vzorcem). Hospodář pak v ESO opisuje z jednoho místa.
- **Do Slacku jen název organizace, termín a částku** a odkaz na řádek. Fakturační údaje
  (u 37 % rezervací bez IČO jde zřejmě o soukromé osoby s adresou) zůstanou v tabulce.
- Datum příjezdu a odjezdu bere skript z rezervace. Formulář sám předvyplnit nedokáže,
  proto má jen nepovinné otázky *Skutečný příjezd / odjezd (jen když se lišil)*.
  Tím zmizí překlepy v datech.
- Ceník je stejný pro členy i nečleny. Otázka *Jste členy Junáka?* slouží jen ke
  schválení rezervace a do pronájmů se nepřenáší.
- Za schválené se berou rezervace se stavem *Complete* a *Complete_*.

### Odpovědi na otázky (13. 12. 2026)

1. V klubovně je vždy jen jeden pronájem, elektřinu hradí celou nájemce.
2. Cena pro členy a nečleny je stejná.
3. Schválené = *Complete* a *Complete_*.
4. Fakturu vystavuje v ESO hospodář nebo jím pověřená osoba. Vystavení potvrzuje
   ve Slacku. Platby páruje ESO, proto párování z Fio v pronájmech není potřeba.

## 7. Slack aplikace pro pronájmy

Ano, jde mít druhou Slack aplikaci. Každá aplikace má vlastní bota, token a adresu pro
kliknutí na tlačítka (Interactivity). Proplácení i pronájmy tak mají tlačítka nezávisle
na sobě.

**Současný webhook patří aplikaci UctoBot**, tedy té, kterou používá proplácení. Její
adresu pro tlačítka (Interactivity) už má skript proplácení, proto ji pronájmy použít
nemůžou. **Pronájmy dostanou novou aplikaci.** Webhook v UctoBotu se pak zruší
(*Incoming Webhooks* → smazat webhook). Bot token proplácení to neovlivní.
Na bezplatném Slacku je limit 10 aplikací a integrací na workspace. Instalaci může
vyžadovat schválení správcem workspace.

### Co bude aplikace umět

- Po odeslání formuláře správcem zpráva do kanálu: organizace, termín, částka,
  odkaz na řádek v tabulce (bez fakturační adresy a IČO).
- **Tlačítko *Faktura vystavena*** smí stisknout jen hospodář nebo pověřené osoby
  (seznam Slack ID ve Vlastnostech skriptu, stejně jako `SLACK_APPROVER_IDS`
  u proplácení). Zapíše do tabulky kdo a kdy, a zprávu ve Slacku přepíše na
  „✅ Faktura vystavena – jméno, datum“.
- Volitelně **pondělní připomínka** nevystavených faktur starších než 7 dní.
- Číslo faktury z ESO se nezadává, ESO je evidence faktur. Šlo by doplnit později
  přes dialog ve Slacku, ten ale musí Apps Script otevřít do 3 sekund, což není spolehlivé.

### Založení (z manifestu)

api.slack.com/apps → *Create New App* → *From a manifest* → workspace střediska:

```yaml
display_information:
  name: Pronájmy klubovny
  description: Podklady pro fakturaci pronájmů klubovny
features:
  bot_user:
    display_name: Pronájmy klubovny
    always_online: false
oauth_config:
  scopes:
    bot:
      - chat:write
settings:
  interactivity:
    is_enabled: true
    request_url: https://script.google.com/macros/s/<ID_NASAZENI>/exec
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
```

Pak:
1. *Install to Workspace*. *Bot User OAuth Token* (`xoxb-…`) dát do Vlastností skriptu
   pronájmů jako `SLACK_BOT_TOKEN`.
2. *Basic Information → Verification Token* uložit jako `SLACK_VERIFICATION_TOKEN`.
   Apps Script nevidí HTTP hlavičky, takže podpis Slacku ověřit nejde. Kontroluje se
   verification token, workspace, kanál a Slack ID, stejně jako u proplácení.
3. Skript nasadit jako webovou aplikaci (spouštět jako „Já“, přístup „Kdokoli“) a adresu
   `/exec` vložit do *Interactivity → Request URL* místo `<ID_NASAZENI>`.
4. Bota pozvat do kanálu: `/invite @Pronájmy klubovny`.
