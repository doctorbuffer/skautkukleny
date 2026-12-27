# Skripty střediska Kukleny

Dvě samostatné agendy střediska v Google Apps Scriptu. Každá má vlastní tabulku,
formulář, skript a Slack aplikaci a svoji složku v tomto repozitáři.

| Agenda | K čemu je | Složka |
|---|---|---|
| **Proplácení dokladů** | Kdo za středisko něco zaplatil, požádá o proplacení. Schválení ve Slacku, QR platba, párování s Fio, účetní košilka. | [`proplaceni/`](proplaceni/README.md) |
| **Pronájmy klubovny** | Správce klubovny po pronájmu zadá odečet. Skript spočítá cenu a hospodář ve Slacku potvrdí vystavení a odeslání faktury. | [`pronajmy/`](pronajmy/README.md) |

## Co je v každé složce

| Cesta | Obsah |
|---|---|
| `README.md` | Co skript dělá, nastavení, nasazení a provoz |
| `apps-script/` | Kód skriptu, nahrává se odtud přes [clasp](https://github.com/google/clasp) |
| `docs/` | Návrh a rozhodnutí, u proplácení i texty e-mailů a zpráv |
| `tests/` | Testy v Node.js s napodobenými službami Google a Slacku |

## Testy

Testy obou agend najednou, z kořene repozitáře:

```bash
npm test
```

## Tajné hodnoty

Repozitář je veřejný. Tokeny a ID patří do Vlastností skriptu v Google Apps Scriptu,
soubor `.clasp.json` s ID skriptu je v `.gitignore`.
