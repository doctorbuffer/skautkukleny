# Pronájmy klubovny → Slack – posouzení a návrh zlepšení

Stav k 11. 12. 2026.

**Co jsem viděl a co ne:** Apps Script projekt pronájmů, tabulku odpovědí ani formulář jsem
neotevřel. Google konektor v Claude je přihlášený k pracovnímu účtu a k těmto souborům nemá
přístup, formulář vyžaduje přihlášení. Diagnóza níže proto vychází z popsaného příznaku
a z toho, jak se triggery Apps Scriptu chovají. Konkrétní kód zatím posoudit nemůžu.
Pro přesné posouzení stačí vložit kód (`Kód.gs`) a screenshot sekce *Triggery*
a *Spouštění* (Executions).

---

## 1. Proč se zpráva pošle až po ruční úpravě tabulky

Příznak „funguje jen, když v tabulce něco ručně upravím“ téměř vždy znamená, že skript
**běží na triggeru „Při úpravě“ (onEdit), ne na „Při odeslání formuláře“ (onFormSubmit)**.
Odpověď z formuláře zapsaná do tabulky **není úprava**. Edit triggery reagují jen na ruční
změny uživatele, ne na zápis z formuláře ani ze skriptu. Ruční úprava pak skript spustí
a ten pošle, co najde.

Možné příčiny podle pravděpodobnosti, a jak je ověřit:

| # | Příčina | Jak ověřit | Oprava |
|---|---|---|---|
| 1 | Nainstalovaný trigger je typu **„Při úpravě“**, nebo funkce jmenuje `onEdit`. | Apps Script → ⏰ *Triggery*: sloupec *Událost* | Trigger **„Z tabulky → Při odeslání formuláře“**. |
| 2 | Funkce se jmenuje `onFormSubmit`, ale **trigger k ní nikdo nenainstaloval**. Na rozdíl od `onEdit`/`onOpen` **není** `onFormSubmit` jednoduchý trigger, sám od sebe se nespustí. | V *Triggerech* žádný řádek s *Při odeslání formuláře* | Přidat trigger ručně nebo funkcí `setup()` (viz níže). |
| 3 | Skript je **vázaný na formulář**, ne na tabulku, a čte `e.values` / `e.range`. U formulářového triggeru tyto položky nejsou, je tam `e.response`. Skript na tom spadne. | *Spouštění*: běhy se stavem *Selhalo*, chyba typu `Cannot read properties of undefined (reading 'getSheet')` | Skript i trigger přesunout do tabulky (Rozšíření → Apps Script), nebo kód přepsat na `e.response`. |
| 4 | Trigger existuje, ale **selhává na oprávněních**: založil ho jiný účet, účet ztratil přístup, nebo skript po úpravě (např. přidání `UrlFetchApp`) potřebuje nové oprávnění. | *Spouštění*: chyby *Authorization is required…*, e-maily „Summary of failures for Google Apps Script“ | Trigger smazat a založit znovu pod účtem, který tabulku vlastní. Jednou spustit ručně a potvrdit oprávnění. |
| 5 | Formulář byl **znovu propojen** a zapisuje do nového listu („Odpovědi formuláře 2“). Skript čte starý list nebo pevně dané číslo řádku. Odkaz, který jsi poslal, míří na `gid=1398985425`, tedy ne na první list. To ukazuje, že listů je víc. | Formulář → Odpovědi → ⋮ → *Vybrat cíl odpovědí*. Porovnat s listem v kódu. | Sjednotit název listu v kódu (`CONFIG.SHEET_NAME`). |

**Rychlá kontrola (5 minut):** otevřít *Triggery* a *Spouštění*. Ve *Spouštění* je vidět, jestli
při odeslání formuláře skript vůbec běžel (příčiny 1, 2, 5), nebo běžel a spadl (příčiny 3, 4).

---

## 2. Navržené řešení triggeru

Připravil jsem skript [`apps-script/pronajmy-klubovny/Kod.gs`](../apps-script/pronajmy-klubovny/Kod.gs).
Je postavený tak, aby nezávisel na tom, který trigger ho spustí:

- **Stavový sloupec `Slack ts`:** po odeslání se do řádku zapíše ID zprávy ve Slacku.
  Odeslat se má každý řádek, který ho nemá. Nic se nepošle dvakrát a nic se neztratí.
- **Dva triggery:** *Při odeslání formuláře* (okamžitě) a **záložně každých 10 minut**.
  Když Slack nebo trigger jednou selže, další běh to dožene.
- **`LockService`:** dva souběžné běhy nepošlou stejný řádek dvakrát.
- **Mapování podle záhlaví sloupců, ne podle pořadí** (`formData[2]`). Přidání otázky do
  formuláře zprávu nerozbije.
- **Token v Script Properties**, ne v kódu.
- **E-mail při chybě** (nejvýš 1× za hodinu) místo tichého `Logger.log`.
- Odkaz ve vlákně vede **přímo na řádek** v tabulce.
- Žádné `Utilities.sleep(7000)`.

Nasazení:

1. Otevřít Apps Script **z tabulky** (Rozšíření → Apps Script) a vložit `Kod.gs`.
2. *Nastavení projektu → Vlastnosti skriptu*: `SLACK_BOT_TOKEN`, `SLACK_CHANNEL_ID`,
   volitelně `ALERT_EMAIL`.
3. Upravit `CONFIG`: název listu, šablonu hlavní zprávy podle skutečných záhlaví a seznam
   sloupců, které se do Slacku nemají posílat.
4. V *Triggerech* **smazat staré triggery** (hlavně *Při úpravě*), jinak vzniknou duplicity.
5. Spustit ručně `setup` a potvrdit oprávnění.
6. Odeslat testovací odpověď formuláře a zkontrolovat Slack i sloupec `Slack ts`.

> Pozor při prvním spuštění: všechny staré řádky mají sloupec `Slack ts` prázdný,
> takže by se poslaly všechny znovu. Před spuštěním `setup` vyplň u starých řádků
> do `Slack ts` třeba `staré`.

---

## 3. Další zlepšení (pro fakturaci)

Doporučení podle toho, k čemu proces slouží. Nevycházejí z dat tabulky, tu jsem neviděl.

### Důležité
- **Stav fakturace v tabulce, ne jen ve Slacku.** Přidat sloupce *Cena*, *Vyfakturováno
  (datum, č. faktury)*, *Zaplaceno*. Slack zpráva je upozornění, evidence má být v tabulce.
  Pak jde jedním filtrem zjistit, co ještě není vyfakturováno.
- **Výpočet ceny.** Pokud je ceník (za hodinu / den / typ nájemce), spočítat cenu vzorcem
  v tabulce (list *Ceník* + `XLOOKUP`) a poslat ji do Slacku. Fakturující nemusí počítat ručně.
- **Strukturovaná pole ve formuláři:** datum a čas jako pole *Datum* a *Čas*, ne volný text.
  Typ nájemce / účel jako výběr z možností. Fakturační údaje (IČ, adresa) jako samostatné otázky.
- **Osobní a fakturační údaje neposílat do Slacku** (`EXCLUDE_FROM_THREAD`). Stačí jméno,
  termín, cena a odkaz na řádek. Detaily zůstanou v tabulce s omezeným přístupem.
- **Vlastník skriptu a triggeru = účet střediska**, ne osobní účet. Při odchodu člověka
  jinak triggery přestanou běžet.

### Drobnosti
- Ve Slacku reakce ✅ / 🧾 jako „vyfakturováno“ je pohodlná, ale není to evidence. Případně
  ji lze později zpětně propsat do tabulky.
- Potvrzovací e-mail nájemci se shrnutím termínu (nastavení formuláře: *Odeslat kopii
  odpovědí*).
- Kontrola kolize termínů: skript může při odeslání upozornit, že klubovna je v daný den už
  zamluvená. Lepší je ale zapisovat pronájmy do sdíleného Google kalendáře.
- Testovací odpovědi mazat nebo označit, ať nekazí součty.

---

## 4. Související nález mimo pronájmy

V Apps Script projektu **„Slack notifikace“** (proplácení dokladů, poslední úprava
16. 11. 2025) je stále **natvrdo v kódu Slack bot token** (`xoxb-…`). Zjistil jsem to
při hledání skriptu pronájmů, viz nález K1 v `docs/proplaceni-dokladu-navrh.md`.
Pokud pronájmový skript vznikl kopií tohoto skriptu, obsahuje token taky.
Doporučení: token **zrotovat** ve Slack aplikaci (smazání z kódu nestačí, zůstává v historii
verzí) a v obou skriptech ho číst ze Script Properties.

---

## 5. Co potřebuju pro přesnější posouzení

1. Kód skriptu pronájmů (vložit do chatu nebo do repa).
2. Screenshot *Triggery* a posledních záznamů ve *Spouštění*.
3. Záhlaví sloupců tabulky (řádek 1). Stačí bez dat, nebo s anonymizovaným vzorkem.
4. Ceník pronájmu, pokud se má cena počítat automaticky.
