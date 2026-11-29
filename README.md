# DataWipe

Lokale App, die deine Datenspur im Internet verkleinert: Sie findet in deinen Postfächern heraus, welche
Unternehmen deine Daten haben, und schickt ihnen DSGVO-Anfragen – erst **Auskunft (Art. 15)**, danach
**Löschung (Art. 17)**. Fristen, Antworten, Erinnerungen und Beschwerden werden nachverfolgt.

**Alles bleibt lokal.** Es gibt keinen Cloud-Dienst, kein Tracking und keine externen Skripte. DataWipe
verbindet sich nur mit deinem Mailserver und, wenn du auf „Web-Suche“ klickst, mit der öffentlichen Website
des jeweiligen Unternehmens, um die Datenschutz-Adresse zu finden. Dabei werden keine persönlichen Daten
übertragen.

## Starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 22.13.

```bash
npm install
```

```bash
npm start
```

Der Browser öffnet sich mit `http://127.0.0.1:4747`. Alternativ startest du die App per Doppelklick auf
`DataWipe.cmd`. Beenden mit Strg+C im Konsolenfenster.

**Ausprobieren ohne echtes Postfach:** `npm run demo` (Port 4748) startet mit erfundenen Beispieldaten. Im
Demo-Modus wird nichts versendet. Mit `npm run demo -- --reset` setzt du die Beispieldaten zurück. Mit
`--port=<Port>` und `--dir=<Ordner>` laufen mehrere Demo-Instanzen parallel.

## Ablauf

1. **Profil & Einstellungen:** Name eintragen, Anschrift optional, Bundesland für die zuständige Aufsichtsbehörde.
2. **Postfächer:** Konto hinzufügen, „Verbindung testen“, speichern und anschließend „Postfach scannen“.
   Der Scan liest nur Kopfzeilen (Absender, Datum, Betreff), keine Inhalte. Wiederholte Scans holen nur neue Mails.
3. **Unternehmen:** Absender werden nach Unternehmen gruppiert, private Freemail-Adressen ausgeblendet.
   Unternehmen auswählen, fehlende Kontakte über „Kontakte suchen“ ergänzen und dann „Auskunft anfordern“ klicken.
4. **Anfragen → Entwürfe:** Texte prüfen (DE/EN umschaltbar), auswählen und „Prüfen & senden“. Der Versand
   läuft über dein Postfach, die Kopie landet im Gesendet-Ordner. Ab dann läuft die Monatsfrist.
5. **„Auf Antworten prüfen“:** Antworten und Unzustellbar-Meldungen werden automatisch zugeordnet.
   Ist die Auskunft vollständig, markierst du sie als erhalten, dann wird **„Löschung beantragen“** freigegeben.
   Nach Fristablauf ist das auch ohne Antwort möglich.
6. **Frist überschritten:** „Erinnerung mit Nachfrist“ erstellen (Standard 14 Tage). Verstreicht auch diese,
   bereitet DataWipe eine **Beschwerde nach Art. 77 DSGVO** samt Link zur zuständigen Behörde vor.
7. **Export:** CSV (Excel) oder ein druckbarer Nachweis (Strg+P → „Als PDF speichern“) für deine Unterlagen.

### Mehrere Postfächer

Jedes Postfach gilt als **eigene Identität**. Links oben wählst du, welches Postfach du siehst.
Unternehmen, Anfragen, Fristen, Wächter und Export gelten dann nur für dieses Postfach.

- Schreibt ein Unternehmen an zwei deiner Adressen, bekommt es **zwei getrennte Anfragen**. Jede wird vom
  jeweiligen Postfach gesendet und nennt nur dessen Adresse. So kann das Unternehmen deine Adressen nicht
  miteinander verknüpfen.
- **Alle Postfächer** ist eine Zusatzansicht mit Summen. Jede Zeile zeigt, zu welchem Postfach sie gehört.
  Forderst du dort Auskunft an, legt DataWipe je Postfach mit Mails eine eigene Anfrage an.
- An **Datensammler** fragst du immer aus einem gewählten Postfach an, weil sie dir nie geschrieben haben.

Unternehmen, die nur ein **Webformular** akzeptieren (z. B. Google, Apple, Microsoft): Text kopieren, im
Formular einreichen und den Entwurf als „manuell gesendet“ markieren. Die Frist wird dann trotzdem überwacht.

### Datensammler (Auskunfteien & Adresshändler)

SCHUFA, Creditreform Boniversum, CRIF, Experian, AZ Direct, Deutsche Post Direkt & Co. haben oft Daten über
dich, ohne dir je geschrieben zu haben. Deshalb tauchen sie beim Postfach-Scan nicht auf. Unter
**Datensammler** wählst du sie direkt aus. Die Kontaktadresse ermittelt die Web-Suche.

- Datensammler kennen dich nicht per E-Mail. Deshalb fügt DataWipe **nur in Schreiben an sie** Geburtsdatum
  und frühere Anschriften ein (Profil → „Nur für Datensammler“).
- **Auskunfteien:** Korrekte Einträge darf eine Auskunftei meist behalten. Die Auskunft lohnt sich trotzdem,
  weil du nur so falsche oder veraltete Einträge findest.
- **Adresshändler:** Der Widerspruch gegen Werbung (Art. 21 Abs. 2) braucht keine Begründung, die Löschung ist
  gut durchsetzbar.

### Wächter nach der Löschung

Markierst du eine Löschung als bestätigt, überwacht DataWipe das Unternehmen. Schreibt es dir nach einer
Karenzzeit (Standard 7 Tage) trotzdem, zum Beispiel einen Newsletter, wird die Mail beim nächsten Scan oder
Antwort-Abgleich als **Verstoß** mit Datum und Betreff festgehalten. Antworten auf deine Anfrage zählen nicht.
Im Vorgang kannst du dann:

- **Widerspruch senden:** Das Schreiben listet die Mails auf und setzt eine Nachfrist. Der Vorgang wird
  wieder geöffnet.
- **Beschwerde vorbereiten:** Der Beschwerdetext für die Aufsichtsbehörde enthält die Mails als Belege.
- **Verstöße ignorieren:** Für erlaubte Mails, etwa eine Rechnung.

### Postfach aufräumen

Unter **Profil & Einstellungen → Postfach aufräumen** kannst du einstellen, dass DataWipe die zugeordneten
Antworten bei jedem „Auf Antworten prüfen“ in eigene Ordner deines Postfachs **verschiebt** (nichts wird
gelöscht):

```
DataWipe/
├── Auskünfte                 Antworten auf Auskunftsersuchen
├── Löschungen                Antworten auf Löschanträge und Widersprüche
├── Automatische Antworten    Eingangsbestätigungen, Tickets, Abwesenheitsnotizen
└── Unzustellbar              Rückläufer
```

- Der Name des Hauptordners ist frei wählbar. Fehlende Ordner legt DataWipe selbst an.
- Automatische Antworten werden auf Wunsch als gelesen markiert.
- Mit „Jetzt einsortieren“ räumst du auch Antworten auf, die schon vorher zugeordnet wurden.
- Newsletter und andere Mails bleiben, wo sie sind. Die DataWipe-Ordner werden beim Scan nicht als
  Absenderquelle gezählt.

### Kontakte aus Antworten lernen

Antwortet ein Unternehmen auf deine Anfrage, merkt sich DataWipe die Absenderadresse:

- Fehlt ein Kontakt oder ist er nur geraten oder aus der Liste, übernimmt DataWipe eine
  Datenschutz-Adresse (`privacy@`, `datenschutz@`, `dpo@` …) automatisch. Offene Entwürfe werden angepasst.
- Einen **manuell** eingetragenen Kontakt überschreibt DataWipe nie. Dann erscheint ein **Vorschlag** zum
  Übernehmen (Filter „Kontakt-Vorschlag aus Antwort“).
- `noreply@`-Adressen werden ignoriert.

## Postfach-Einstellungen

| Anbieter | IMAP | SMTP | Hinweis |
|---|---|---|---|
| GMX | imap.gmx.net:993 SSL | mail.gmx.net:587 STARTTLS | IMAP in den GMX-Einstellungen aktivieren |
| WEB.DE | imap.web.de:993 SSL | smtp.web.de:587 STARTTLS | IMAP in den WEB.DE-Einstellungen aktivieren |
| T-Online | secureimap.t-online.de:993 SSL | securesmtp.t-online.de:465 SSL | Separates „E-Mail-Passwort“ nötig |
| freenet, Posteo, mailbox.org, IONOS | Vorlagen in der App | | |

Andere Anbieter trägst du manuell ein. Hinweis: Gmail funktioniert nur mit App-Passwort, Outlook.com braucht
OAuth (nicht unterstützt) und Proton nur über die Proton Mail Bridge.

## Datenschutz & Sicherheit

- **Datenablage:** `%APPDATA%\DataWipe\datawipe.db` (SQLite). Ein anderer Ort lässt sich über die
  Umgebungsvariable `DATAWIPE_DATA_DIR` einstellen.
- **Passwörter** liegen unverschlüsselt in dieser Datei und sind nur durch dein Windows-Benutzerkonto geschützt
  (bewusste Entscheidung). Empfehlung: BitLocker aktivieren und, wo möglich, App-Passwörter verwenden.
- Der Server lauscht **nur auf 127.0.0.1**. Die API verlangt ein zufälliges Sitzungs-Token, prüft den
  Host-Header (Schutz gegen DNS-Rebinding) und setzt eine strikte Content-Security-Policy.
- Die Web-Suche ruft nur öffentliche Unternehmensseiten ab: ohne Cookies, ohne Referrer, ohne persönliche
  Daten, und private/lokale IP-Adressen sind gesperrt. Abschaltbar unter Einstellungen.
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

## Lizenz

[MIT](LICENSE). Du darfst DataWipe frei nutzen, verändern und weitergeben, solange der Lizenzhinweis
erhalten bleibt. Die Software wird ohne Gewähr bereitgestellt.
