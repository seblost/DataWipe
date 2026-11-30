<p align="center">
  <img src="docs/banner.jpg" alt="DataWipe – Was nicht gespeichert ist, kann nicht geleakt werden." width="100%">
</p>

<p align="center">
  <a href="https://github.com/seblost/DataWipe/actions/workflows/test.yml"><img src="https://github.com/seblost/DataWipe/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Lizenz-MIT-4f7fff" alt="Lizenz: MIT"></a>
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A5%2022.13-339933?logo=nodedotjs&logoColor=white" alt="Node.js ≥ 22.13">
  <img src="https://img.shields.io/badge/Daten-100%20%25%20lokal-2ea44f" alt="Daten: 100 % lokal">
  <img src="https://img.shields.io/badge/DSGVO-Art.%2015%20%C2%B7%2017%20%C2%B7%2021%20%C2%B7%2077-1f3cc0" alt="DSGVO Art. 15, 17, 21, 77">
</p>

<p align="center">
  <b>Finde heraus, wer deine Daten hat, und lass sie löschen.</b><br>
  DataWipe setzt deine Rechte aus der DSGVO automatisiert durch: Auskunft, Löschung, Fristen, Erinnerungen, Beschwerden.
</p>

<p align="center">
  <a href="#warum-datawipe">Warum?</a> ·
  <a href="#so-funktionierts">So funktioniert’s</a> ·
  <a href="#schnellstart">Schnellstart</a> ·
  <a href="#datenschutz--sicherheit">Datenschutz</a> ·
  <a href="docs/ANLEITUNG.md">Anleitung</a> ·
  <a href="#in-english">English</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/uebersicht-dark.png">
  <img src="docs/screenshots/uebersicht-light.png" alt="Übersicht in DataWipe: gefundene Unternehmen, offene Vorgänge, überschrittene Fristen und ein Unternehmen, das trotz bestätigter Löschung weiter Mails schickt.">
</picture>

## Warum DataWipe?

**Hacking ist Mainstream geworden.** Ransomware wird als Abo-Modell vermietet, gestohlene Kundendatenbanken
landen auf Leak-Seiten oder werden für ein paar Euro weiterverkauft. Längst trifft es nicht mehr nur Konzerne,
sondern auch den Onlineshop, das Fitnessstudio und das Reisebüro um die Ecke. Wer im Netz einkauft, bucht oder
sich irgendwo anmeldet, hinterlässt seine Daten bei Dutzenden Unternehmen. Jedes davon ist ein mögliches Leck.

Manche sagen, irgendwann liegen unsere Daten ohnehin alle offen. Vielleicht. **Aber noch haben wir die Hoheit
über sie.** Und mit der DSGVO haben wir eine Keule in der Hand, die jedes Unternehmen respektieren muss, das
Daten von Menschen in der EU verarbeitet:

| | Dein Recht | Was es bewirkt |
|---|---|---|
| 🔍 | **Art. 15** – Auskunft | Das Unternehmen muss offenlegen, was es über dich speichert, woher es die Daten hat und an wen es sie weitergibt. |
| 🗑️ | **Art. 17** – Löschung | Du verlangst, dass deine Daten gelöscht werden, soweit keine Aufbewahrungspflicht dagegen spricht. |
| ✋ | **Art. 21** – Widerspruch | Werbung mit deinen Daten muss aufhören, ohne dass du das begründen musst. |
| ⚖️ | **Art. 77** – Beschwerde | Hält sich ein Unternehmen nicht daran, schaltest du die Datenschutz-Aufsichtsbehörde ein. |

Nur schwingt kaum jemand diese Keule. Wer seine Datenspur wirklich verkleinern will, muss herausfinden, wer
überhaupt Daten hat, die richtige Datenschutz-Adresse suchen, Briefe schreiben, Monatsfristen im Blick behalten,
nachhaken und notfalls Beschwerde einlegen. Für 50 oder 100 Unternehmen macht das niemand von Hand.

**DataWipe automatisiert genau das.** Die App liest dein Postfach, erkennt, welche Unternehmen dich kennen,
schreibt die DSGVO-Anfragen, überwacht die Fristen und bereitet Erinnerungen und Beschwerden vor. Und weil
ein Werkzeug gegen Datensammelei selbst keine Daten sammeln darf, läuft DataWipe **vollständig auf deinem
Rechner**: keine Cloud, kein Konto, kein Tracking.

> **Was nicht gespeichert ist, kann nicht geleakt werden.**

<sub>Zur aktuellen Bedrohungslage: <a href="https://www.bsi.bund.de/DE/Service-Navi/Publikationen/Lagebericht/lagebericht_node.html">BSI-Lagebericht zur IT-Sicherheit in Deutschland</a> · <a href="https://www.bitkom.org/Bitkom/Publikationen/Wirtschaftsschutz">Bitkom-Studie Wirtschaftsschutz</a></sub>

## So funktioniert’s

### 1. Finden: Wer hat deine Daten?

DataWipe scannt dein Postfach per IMAP. Gelesen werden nur die Kopfzeilen (Absender, Datum, Betreff), keine
Inhalte. Die Absender werden nach Unternehmen gruppiert, private Freemail-Adressen blendet DataWipe aus. So
siehst du auf einen Blick, welche Unternehmen deine Adresse kennen und wie oft sie dir schreiben.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/unternehmen-dark.png">
  <img src="docs/screenshots/unternehmen-light.png" alt="Unternehmensliste: Absender aus dem Postfach, gruppiert nach Unternehmen, mit Anzahl der Mails, Datenschutz-Kontakt und Status.">
</picture>

Auskunfteien und Adresshändler wie SCHUFA, CRIF oder AZ Direct haben oft Daten über dich, ohne dir je
geschrieben zu haben. Die wählst du unter **Datensammler** direkt aus.

<details>
<summary>Screenshot: Datensammler</summary>
<br>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/datensammler-dark.png">
  <img src="docs/screenshots/datensammler-light.png" alt="Datensammler: Auskunfteien und Adresshändler zum direkten Anschreiben, mit Hinweisen, was eine Löschung jeweils bringt.">
</picture>
</details>

### 2. Fragen: Auskunft nach Art. 15

Ein Klick, und für jedes ausgewählte Unternehmen liegt ein fertiges Auskunftsersuchen bereit, auf Deutsch oder
Englisch. Du prüfst jeden Entwurf, dann geht er über **dein eigenes Postfach** raus. Ab dann läuft die
Monatsfrist. Nichts wird ohne deine Freigabe versendet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/entwurf-dark.png">
  <img src="docs/screenshots/entwurf-light.png" alt="Entwurf eines Auskunftsersuchens nach Art. 15 DSGVO mit Empfänger, Betreff und vollständigem Brieftext.">
</picture>

### 3. Löschen: Antworten auswerten, Löschung durchsetzen

„Auf Antworten prüfen“ ordnet Antworten und Unzustellbar-Meldungen automatisch dem richtigen Vorgang zu.
Ist die Auskunft da, beantragst du die Löschung nach Art. 17. Lässt ein Unternehmen die Frist verstreichen,
erstellt DataWipe eine Erinnerung mit Nachfrist und danach die Beschwerde an die Aufsichtsbehörde.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/antwort-dark.png">
  <img src="docs/screenshots/antwort-light.png" alt="Vorgang mit Fortschrittsanzeige, gesendetem Auskunftsersuchen und automatisch zugeordneter Antwort des Unternehmens.">
</picture>

### 4. Wachen: Nachlegen, wenn sich jemand nicht daran hält

Auch nach einer bestätigten Löschung bleibt DataWipe wachsam. Schreibt dir das Unternehmen trotzdem wieder,
etwa mit einem Newsletter, hält DataWipe das als **Verstoß** mit Datum und Betreff fest. Mit einem Klick
entsteht ein Widerspruch mit Nachfrist oder die fertige Beschwerde an die zuständige Aufsichtsbehörde, die
Mails sind als Belege bereits eingefügt.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/waechter-dark.png">
  <img src="docs/screenshots/waechter-light.png" alt="Wächter: Ein Unternehmen schreibt trotz bestätigter Löschung weiter Newsletter. DataWipe listet die Mails als Verstöße auf.">
</picture>

<details>
<summary>Screenshot: Beschwerde an die Aufsichtsbehörde (Art. 77)</summary>
<br>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/beschwerde-dark.png">
  <img src="docs/screenshots/beschwerde-light.png" alt="Vorbereitete Beschwerde nach Art. 77 DSGVO mit zuständiger Behörde, Sachverhalt und den Mails als Belegen.">
</picture>
</details>

## Funktionen

| | |
|---|---|
| 📬 **Postfach-Scan** | IMAP, nur Kopfzeilen. Wiederholte Scans holen nur neue Mails. |
| 🏢 **Unternehmen erkennen** | Absender werden nach Unternehmen gruppiert, Freemail-Adressen ausgeblendet. Einträge lassen sich zusammenführen oder ignorieren. |
| 🔎 **Datenschutz-Kontakte finden** | Mitgelieferte Startliste, Web-Suche auf der Website des Unternehmens und Adressen, die DataWipe aus Antworten lernt. |
| ✉️ **Musterschreiben DE/EN** | Auskunft, Löschung, Erinnerung mit Nachfrist, Widerspruch und Beschwerde. Jeder Text bleibt editierbar. |
| ⏰ **Fristen & Erinnerungen** | Monatsfrist nach Art. 12 Abs. 3, Nachfrist (Standard 14 Tage), Übersicht über überfällige Vorgänge. |
| 🔁 **Antwort-Abgleich** | Antworten und Rückläufer werden automatisch zugeordnet und auf Wunsch in eigene Postfach-Ordner einsortiert. |
| 🔑 **Import aus dem Passwortmanager** | Findet Firmen, die dir nie schreiben: Konten aus Bitwarden oder anderen CSV-Exporten übernehmen. Passwörter werden dabei nie gelesen oder übertragen. |
| 🗂️ **Datensammler** | Auskunfteien und Adresshändler direkt anschreiben. Geburtsdatum und frühere Anschriften gehen nur an sie. |
| 👁️ **Wächter** | Erkennt Mails von Unternehmen, die deine Löschung bereits bestätigt haben. |
| ⚖️ **Schadensersatz prüfen** | Ordnet einen Vorfall in die Rechtsprechung zu Art. 82 DSGVO ein und schlägt einen Orientierungsbetrag vor. Dazu kommen Verjährungsfrist, Spam-Indiz, eine Auskunft zum Vorfall und ein Forderungsschreiben mit Frist. Keine Rechtsberatung. |
| 📛 **Datenschutzvorfälle** | Sammelt Meldungen nach Art. 34 DSGVO als Zeitleiste: automatisch im Postfach gefunden oder von Hand erfasst, mit den betroffenen Datenarten. Export als CSV und PDF. |
| 🪪 **Mehrere Identitäten** | Jedes Postfach bekommt getrennte Anfragen, damit Unternehmen deine Adressen nicht verknüpfen können. |
| 📄 **Nachweis & Export** | CSV für Excel und ein druckbarer Nachweis (PDF) für deine Unterlagen oder die Beschwerde. |

Alle Details stehen in der **[Anleitung](docs/ANLEITUNG.md)**.

## Schnellstart

Voraussetzung: [Node.js](https://nodejs.org) ab Version 22.13.

```bash
git clone https://github.com/seblost/DataWipe.git
```

```bash
cd DataWipe
```

```bash
npm install
```

```bash
npm start
```

Der Browser öffnet sich mit `http://127.0.0.1:4747`. Unter Windows startest du die App alternativ per
Doppelklick auf `DataWipe.cmd`. Beenden mit Strg+C im Konsolenfenster.

**Erst mal ausprobieren?** `npm run demo` startet DataWipe mit erfundenen Beispieldaten auf Port 4748. Im
Demo-Modus wird nichts versendet und kein Postfach kontaktiert. Alle Screenshots oben stammen aus dieser Demo.

## Datenschutz & Sicherheit

Ein Werkzeug, das deine Datenspur verkleinern soll, darf selbst keine neue anlegen.

- **Alles bleibt lokal.** DataWipe verbindet sich nur mit deinem Mailserver und, wenn du auf „Web-Suche“
  klickst, mit der öffentlichen Website des jeweiligen Unternehmens, um die Datenschutz-Adresse zu finden.
  Dabei werden keine persönlichen Daten übertragen.
- **Datenablage:** `%APPDATA%\DataWipe\datawipe.db` (SQLite), unter Linux und macOS `~/.datawipe`. Ein anderer
  Ort lässt sich über die Umgebungsvariable `DATAWIPE_DATA_DIR` einstellen.
- **Passwörter** liegen unverschlüsselt in dieser Datei und sind nur durch dein Benutzerkonto geschützt
  (bewusste Entscheidung). Empfehlung: Festplattenverschlüsselung (z. B. BitLocker) aktivieren und, wo möglich,
  App-Passwörter verwenden.
- Der Server lauscht **nur auf 127.0.0.1**. Die API verlangt ein zufälliges Sitzungs-Token, prüft den
  Host-Header (Schutz gegen DNS-Rebinding) und setzt eine strikte Content-Security-Policy.
- Die Web-Suche ruft nur öffentliche Unternehmensseiten ab: ohne Cookies, ohne Referrer, ohne persönliche
  Daten. Private und lokale IP-Adressen sind gesperrt. Die Web-Suche lässt sich in den Einstellungen abschalten.
- SMTP sendet nur verschlüsselt (SSL/TLS bzw. erzwungenes STARTTLS).
- „Alle lokalen Daten löschen“ entfernt alles aus DataWipe. Deine Mails beim Anbieter bleiben unberührt.

## Grenzen

- Die mitgelieferten Datenschutz-Adressen (`server/data/known-companies.json`) sind ungeprüfte Vorschläge
  und in der App als „Liste – bitte prüfen“ markiert. Vor dem Versand die Datenschutzerklärung oder die
  Web-Suche gegenprüfen.
- Ob eine Auskunft vollständig ist, entscheidest du. DataWipe erkennt Antworten, bewertet sie aber nicht.
- Unternehmen dürfen bei begründeten Zweifeln an deiner Identität zusätzliche Nachweise verlangen
  (Art. 12 Abs. 6 DSGVO).
- DataWipe ersetzt keine Rechtsberatung.

## Mitmachen

Jeder Beitrag macht DataWipe treffsicherer:

- **Datenschutz-Adressen ergänzen oder korrigieren** in [`server/data/known-companies.json`](server/data/known-companies.json).
  Bitte im Pull Request die Quelle verlinken, am besten die Datenschutzerklärung des Unternehmens.
- **Datensammler** ([`data-brokers.json`](server/data/data-brokers.json)) und **Aufsichtsbehörden**
  ([`authorities.json`](server/data/authorities.json)) aktuell halten.
- **Fehler melden und Ideen einbringen** über [Issues](https://github.com/seblost/DataWipe/issues).

## Entwicklung

```bash
npm test
```

```bash
npm run dev
```

Projektstruktur:

- `server/`: Express-API, IMAP-Scan (`scan.js`, `mail/imap.js`), Versand (`sender.js`, `mail/smtp.js`),
  Ablauf und Fristen (`cases.js`, `dates.js`), Antwort-Abgleich (`replies.js`), Musterschreiben (`templates.js`),
  Kontaktsuche (`contacts.js`)
- `public/`: Oberfläche (Vanilla JS, keine externen Abhängigkeiten)
- `test/`: Tests (`node:test`, SMTP-Versand gegen lokalen Testserver)
- `scripts/screenshots.mjs`: erzeugt Banner und Screenshots aus der Demo neu (braucht
  [Playwright](https://playwright.dev), wird nicht mitinstalliert)

## In English

<details>
<summary>DataWipe in a nutshell</summary>
<br>

DataWipe is a local app that shrinks your data footprint using the EU's General Data Protection Regulation
(GDPR). It scans the headers of your mailbox to find out which companies have your data, then sends them
access requests (Art. 15) and erasure requests (Art. 17) from your own mailbox. It tracks the one-month
deadlines, matches replies, prepares reminders and, if a company ignores you, drafts a complaint to the
data protection authority (Art. 77). After a confirmed erasure, it keeps watching and flags any company
that keeps emailing you anyway. It also collects data breach notifications (Art. 34) that companies sent
you into a timeline that shows which of your data was exposed and when.

Everything runs on your own computer: no cloud, no account, no tracking. The interface is in German. The
request letters are available in German and English.

```bash
npm install && npm run demo
```

</details>

## Lizenz

[MIT](LICENSE). Du darfst DataWipe frei nutzen, verändern und weitergeben, solange der Lizenzhinweis
erhalten bleibt. Die Software wird ohne Gewähr bereitgestellt.
