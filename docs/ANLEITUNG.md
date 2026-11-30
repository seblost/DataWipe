# DataWipe – Anleitung

Die ausführliche Bedienungsanleitung. Den Überblick und den Schnellstart findest du in der [README](../README.md).

- [Ablauf Schritt für Schritt](#ablauf-schritt-für-schritt)
- [Mehrere Postfächer](#mehrere-postfächer)
- [Unternehmen mit Webformular](#unternehmen-mit-webformular)
- [Datensammler (Auskunfteien & Adresshändler)](#datensammler-auskunfteien--adresshändler)
- [Wächter nach der Löschung](#wächter-nach-der-löschung)
- [Postfach aufräumen](#postfach-aufräumen)
- [Kontakte aus Antworten lernen](#kontakte-aus-antworten-lernen)
- [Postfach-Einstellungen](#postfach-einstellungen)
- [Demo-Modus](#demo-modus)

## Ablauf Schritt für Schritt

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

## Mehrere Postfächer

Jedes Postfach gilt als **eigene Identität**. Links oben wählst du, welches Postfach du siehst.
Unternehmen, Anfragen, Fristen, Wächter und Export gelten dann nur für dieses Postfach.

- Schreibt ein Unternehmen an zwei deiner Adressen, bekommt es **zwei getrennte Anfragen**. Jede wird vom
  jeweiligen Postfach gesendet und nennt nur dessen Adresse. So kann das Unternehmen deine Adressen nicht
  miteinander verknüpfen.
- **Alle Postfächer** ist eine Zusatzansicht mit Summen. Jede Zeile zeigt, zu welchem Postfach sie gehört.
  Forderst du dort Auskunft an, legt DataWipe je Postfach mit Mails eine eigene Anfrage an.
- An **Datensammler** fragst du immer aus einem gewählten Postfach an, weil sie dir nie geschrieben haben.

## Unternehmen fehlt in der Liste

Hat dir ein Unternehmen geschrieben, steht aber nicht in der Liste? Unter **Unternehmen → „＋ Unternehmen
hinzufügen“** gibst du die Absender-Adresse aus der Mail oder die Website ein. Schon beim Tippen sucht
DataWipe in deinem Scan und zeigt, woran es liegt:

- **Ausgeblendet (ignoriert):** Mit „Wieder anzeigen“ holst du das Unternehmen zurück.
- **Privatadresse:** Absender mit Freemail-Adressen wie `firma@gmx.de` blendet DataWipe aus, weil es meist
  Privatleute sind. Mit „Übernehmen“ wird daraus ein Unternehmen, und die bisherigen Mails werden
  zugeordnet.
- **Nicht gefunden:** Die Mail kam nach dem letzten Scan („Neue Mails scannen“), liegt in einem nicht
  gescannten Ordner wie Spam (unter Postfächer → „Ordner“) oder ging an ein anderes Postfach.

Du kannst das Unternehmen in jedem Fall direkt hinzufügen. Es wird dem gewählten Postfach zugeordnet und ist
mit „✎ von Hand“ markiert. Dasselbe geht beim Erfassen eines Datenschutzvorfalls über
„Anderes Unternehmen“.

## Konten aus dem Passwortmanager übernehmen

Viele Unternehmen haben deine Daten, schreiben dir aber nie, zum Beispiel Kundenportale, Versicherungen oder
Shops ohne Newsletter. Dein Passwortmanager kennt sie trotzdem. Unter **Unternehmen →
„🔑 Aus Passwortmanager“** übernimmst du sie:

1. In Bitwarden: **Werkzeuge → Tresor exportieren**, Format **.json** oder **.csv**, **nicht** „verschlüsselt“.
   CSV-Exporte aus Chrome, Firefox, 1Password oder KeePass funktionieren ebenfalls.
2. Datei auswählen. Sie wird **nur im Browser** gelesen. Übernommen werden nur Name, Website und
   Benutzername. **Passwörter, Notizen und 2FA-Codes werden nie gelesen, gespeichert oder übertragen.**
3. In der Vorschau sind die Einträge nach Unternehmen gruppiert. Apps, Router und lokale Adressen werden
   übersprungen.
   - Ist der Login eine deiner Postfach-Adressen, ist dieses Postfach vorgewählt.
   - Schon vorhandene Unternehmen und dein E-Mail-Anbieter sind nicht vorausgewählt, denn eine Löschung
     beim Anbieter beträfe dein Postfach selbst.
4. Nach dem Import stehen die Unternehmen mit **„🔑 Konto“** in der Liste. Weicht dein Benutzername von der
   E-Mail-Adresse ab (z. B. eine Kundennummer), nennt das Auskunftsschreiben ihn zur Identifikation.

> ⚠ Die Exportdatei enthält alle Passwörter im Klartext. **Lösche sie nach dem Import** und leere den
> Papierkorb.

## Unternehmen mit Webformular

Manche Unternehmen akzeptieren Anfragen nur über ein **Webformular** (z. B. Google, Apple, Microsoft). Dann
kopierst du den Text, reichst ihn im Formular ein und markierst den Entwurf als „manuell gesendet“. Die Frist
wird trotzdem überwacht.

## Datensammler (Auskunfteien & Adresshändler)

SCHUFA, Creditreform Boniversum, CRIF, Experian, AZ Direct, Deutsche Post Direkt & Co. haben oft Daten über
dich, ohne dir je geschrieben zu haben. Deshalb tauchen sie beim Postfach-Scan nicht auf. Unter
**Datensammler** wählst du sie direkt aus. Die Kontaktadresse ermittelt die Web-Suche.

- Datensammler kennen dich nicht per E-Mail. Deshalb fügt DataWipe **nur in Schreiben an sie** Geburtsdatum
  und frühere Anschriften ein (Profil → „Nur für Datensammler“).
- **Auskunfteien:** Korrekte Einträge darf eine Auskunftei meist behalten. Die Auskunft lohnt sich trotzdem,
  weil du nur so falsche oder veraltete Einträge findest.
- **Adresshändler:** Der Widerspruch gegen Werbung (Art. 21 Abs. 2) braucht keine Begründung, die Löschung ist
  gut durchsetzbar.

## Wächter nach der Löschung

Markierst du eine Löschung als bestätigt, überwacht DataWipe das Unternehmen. Schreibt es dir nach einer
Karenzzeit (Standard 7 Tage) trotzdem, zum Beispiel einen Newsletter, wird die Mail beim nächsten Scan oder
Antwort-Abgleich als **Verstoß** mit Datum und Betreff festgehalten. Antworten auf deine Anfrage zählen nicht.
Im Vorgang kannst du dann:

- **Widerspruch senden:** Das Schreiben listet die Mails auf und setzt eine Nachfrist. Der Vorgang wird
  wieder geöffnet.
- **Beschwerde vorbereiten:** Der Beschwerdetext für die Aufsichtsbehörde enthält die Mails als Belege.
- **Verstöße ignorieren:** Für erlaubte Mails, etwa eine Rechnung.

## Datenschutzvorfälle

Wurden bei einem Unternehmen Daten gestohlen oder offengelegt, muss es dich darüber informieren
(Art. 34 DSGVO). Unter **Datenschutzvorfälle** sammelt DataWipe diese Meldungen je Postfach als Zeitleiste.

- **Automatisch:** Bei jedem Scan, oder mit „Postfach durchsuchen“, sucht dein Mailserver nach typischen
  Begriffen wie „Datenschutzvorfall“, „Sicherheitsvorfall“, „Datenpanne“, „Art. 34 DSGVO“ oder „data breach“,
  im Betreff und im Text. Kann der Server keine Volltextsuche, wird nur der Betreff durchsucht. Nur die
  Treffer werden lokal gelesen. Jeder Treffer erscheint als **Vorschlag**, den du übernimmst oder als
  „Kein Vorfall“ verwirfst. Newsletter, die nur über Datenlecks berichten, Mails von Privatadressen und
  Antworten auf deine eigenen Anfragen werden übersprungen.
- **Manuell:** Mit „Vorfall erfassen“ trägst du Vorfälle ein, von denen du anders erfahren hast, zum
  Beispiel per Brief. Das Unternehmen wählst du aus der Liste oder gibst eine neue Domain an.
- **Betroffene Daten:** DataWipe schlägt die Datenarten anhand des Mailtexts vor, etwa E-Mail-Adresse,
  Passwort, Anschrift oder Bankverbindung. Besonders heikle Daten sind rot markiert. Die Zusammenfassung
  zeigt, wie oft welche Datenart betroffen war.
- **Verknüpfung:** Unternehmen mit Vorfall tragen in der Liste ein 📛 (Filter „Mit Datenschutzvorfall“). Der
  Vorfall erscheint auch im Unternehmensdialog und im zugehörigen Vorgang, ein guter Anlass für die
  Löschung.
- **Export:** CSV und eine druckbare Zeitleiste (Strg+P → PDF), etwa als Beleg für Schadensersatz nach
  Art. 82 DSGVO.

### Schadensersatz prüfen und fordern (Art. 82 DSGVO)

> **Keine Rechtsberatung.** DataWipe ordnet deinen Fall nur grob ein. Ob und in welcher Höhe ein Anspruch
> besteht, entscheidet im Streitfall ein Gericht.

Über **⚖ Anspruch prüfen** an einem bestätigten Vorfall öffnet sich eine Seite in drei Schritten:

1. **Einschätzung:** „Eher schwach“, „Begründbar“ oder „Gut begründet“ mit den Gründen dafür und dem, was
   du beachten solltest. Die Einschätzung folgt der bisherigen Rechtsprechung: Kontrollverlust kann
   genügen (BGH VI ZR 10/24), begründete Sorge ebenso (EuGH C‑340/21), ein bloß hypothetisches Risiko nicht
   (EuGH C‑687/21). Angezeigt wird auch die **Verjährung** (3 Jahre ab Ende des Jahres, in dem du davon
   erfahren hast), mit Warnung, wenn sie naht.
2. **Folgen & Beweise:** Du kreuzt an, was passiert ist (mehr Phishing, Betrugsversuche,
   Identitätsmissbrauch, Kosten, Zeitaufwand, Sorge), trägst Kosten ein und beschreibst den Fall kurz.
   - **Spam-Indiz:** Ein Diagramm zeigt aus deinem lokalen Scan, ob seit dem Vorfall mehr unbekannte
     Absender schreiben.
   - **Auskunft zum Vorfall:** Das Schreiben fragt nach Art. 15 und 34 gezielt, welche Daten betroffen
     sind, ob Dritte sie erlangt haben, was das Unternehmen unternommen hat und ob es den Vorfall der
     Behörde gemeldet hat.
3. **Forderung:** DataWipe schlägt einen Orientierungsbetrag vor, rund 100 € für den bloßen
   Kontrollverlust plus Zuschläge für heikle Daten und Folgen plus Kosten. Du kannst ihn anpassen.
   - Das **Forderungsschreiben** entsteht als Entwurf mit Frist (Standard 14 Tage). Es nennt bewusst
     **keine Bankverbindung**, die teilst du erst nach einer Zusage mit.
   - Im Vorgang markierst du „Zahlung erhalten“ (auch einen Vergleichsbetrag) oder „Forderung abgelehnt“.
     Reagiert niemand, gibt es eine Erinnerung mit letzter Frist.
   - Nach einer Ablehnung oder ohne Reaktion zeigt DataWipe die nächsten Wege: Verbraucherzentrale,
     Rechtsschutzversicherung, Anwalt, Verbandsklage bzw. Klageregister und Aufsichtsbehörde.
     DataWipe klagt nicht für dich.

## Postfach aufräumen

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

## Kontakte aus Antworten lernen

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

## Demo-Modus

```bash
npm run demo
```

Startet DataWipe auf Port 4748 mit erfundenen Beispieldaten. Im Demo-Modus wird nichts versendet und kein
Postfach kontaktiert. Weitere Optionen:

- `npm run demo -- --reset` setzt die Beispieldaten zurück.
- `--port=<Port>` und `--dir=<Ordner>` lassen mehrere Demo-Instanzen parallel laufen.
