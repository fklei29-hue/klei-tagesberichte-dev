# KLEI Tagesberichte – Regeln für Claude Code

Interne Web-App (Berichte, Zeiten, Freigaben). Dieses Repo ist **öffentlich**: keine Kundennamen, Mitarbeiternamen, Preise, Passwörter, Schlüssel oder offenen Sicherheitsbefunde in Code, Commits, Kommentare oder Pull Requests.

## 1. Zuerst den Stand holen
Das Projektwissen liegt im **privaten** Repo `klei-notizen` (Obsidian-Tresor). Vor jeder Aufgabe lesen:
- `00 Stand.md` und `Claude/Claude Code Entwicklung.md` – immer
- `App/Entwicklungsworkflow.md`, `App/Offene Punkte.md` – vor Code
- `App/Datenmodell.md` und das neueste SQL unter `App/Lieferungen/` – vor SQL
- `Umzug/Entscheidungen.md` – bei „das war doch entschieden?“

Fehlt `klei-notizen` in der Sitzung: sagen und Florian bitten, es hinzuzufügen. Ohne Stand keinen Code liefern. Den gelesenen Stand in einem Satz nennen.

## 2. Aufbau
- `index.html` im Hauptordner = Vorlage für live. `test/index.html` = Entwicklungsstand. **Nie verwechseln.**
- Eine große HTML-Datei, Vanilla JS, kein Framework, kein Build. Ausnahme: Kalkulationsmodul (`kalk-data.js`, `kalk-engine.js`, `klei-app-kalkulation.js`; im Hauptordner bis zum naechsten Live-Gang noch `terrasuite-kalkulation.js`).
- Ein Push nach `main` aktualisiert die Vorschau (github.io, nur Musterdaten). Live geht nur über `klei-deploy`, und das macht **nur Florian**.

## 3. Arbeitsablauf
1. `git pull`, neuesten Commit und Zeilenzahl nennen.
2. Auf einem Zweig arbeiten, nur in `test/`. Den Hauptordner ändert Claude nur, wenn Florian es für diese Lieferung ausdrücklich sagt.
3. Nur bauen, was beauftragt ist. Ideen in einem Satz nennen, nicht einbauen.
4. Prüfen: Script-Blöcke herausziehen, `node --check`, Logik mit Node testen, Oberfläche im Browser mit Musterdaten durchklicken. Bei SQL auch den Fall „darf nicht“ testen.
5. Pull Request mit: was geändert wurde, SQL ja/nein, Einspielreihenfolge, Klickfolge zum Testen. Zusammenführen erst nach Florians Ja.
6. Tresor nachziehen (Abschnitt 6).

Florian ist kein Profi-Entwickler: Schritte nummeriert und konkret, Ergebnis zuerst, Deutsch.

## 4. Code-Regeln
- Keine Backticks/Template-Literals, nur `+`.
- Jeder Button `ontouchstart` **und** `onclick`, am besten über `tsAttr()` / `tsTap()` / `tsKlick()`.
- UI-Texte mit ASCII-Umlauten (ae/oe/ue/ss) oder `\u00xx`.
- Alles aus der Datenbank vor der Ausgabe maskieren: `_dfEsc()` / `escH()`, Links über `urlSicher()`, Kennungen in Tipp-Handlern über `idSicher()`.
- Supabase-Abfragen über viele Zeilen in 1000er-Blöcken (`.range()`); jede Antwort auf `error` prüfen. Kein stiller `catch`.
- Bestehenden Stil übernehmen (deutsche Namen, CSS-Variablen). Keine neuen Bibliotheken oder CDN-Quellen ohne Rückfrage.
- Mitarbeiternummern vierstellig anzeigen, Projektnummern in der ausführlichen Form.

## 5. SQL-Regeln
- Neue Tabelle: **RLS einschalten, `anon` alle Rechte entziehen, Policies je Rolle** nach dem Muster des vorhandenen Rechte-SQL im Tresor. Nie `using (true)`.
- Neue Funktion in `public`: Ausführrecht erst `public` und `anon` entziehen, dann gezielt vergeben.
- Neue Spalte in `berichte` immer auch in `berichte_test`.
- Vor destruktivem SQL eine Sicherungstabelle anlegen.
- SQL gehört in den Tresor, nicht in dieses Repo. Reihenfolge: Entwicklungsdatenbank → Vorschau → Server.
- Immer dazusagen, welcher Knopf im Supabase-Dialog richtig ist („Run without RLS“ / „Run and enable RLS“) und ob eine Warnung zu destruktiven Operationen erwartet ist.

## 6. Tresor nachziehen
Nach jeder Lieferung in `klei-notizen`: `00 Stand.md` (Kopfzeile, „Zwei Stände“), Notiz unter `App/Lieferungen/vNN …/`, Entscheidungen in `Umzug/Entscheidungen.md`. Direkt vorher `git pull --rebase`, nur betroffene Zeilen ändern, sofort pushen: Andere Chats und Obsidian schreiben parallel.

## 7. Festlegungen, die nicht aufgeweicht werden
- Keine externen KI-Dienste, keine Web-Speech-API.
- Kein eigener GAEB-Parser.
- Keine Offline-/Service-Worker-Arbeiten im Pilotbetrieb.
- Keine Auswertung je Person.
- Neue Felder im Vorarbeiter-Formular: zusätzliche Tipps nennen, standardmäßig leer.
- Stabilität vor Funktion. Widerspricht eine Aufgabe diesen Regeln: benennen, zwei bis drei Wege zeigen, auf Florian warten.
