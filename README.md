# SuperNMail

SuperNMail (bis Version 1.35.0: SuperNMailArchiv, bis 1.22.0: SuperMailBackup) archiviert E-Mails mehrerer IMAP-Konten in einer lokalen SQLite-Datenbank und bietet eine Offline-Suche mit Mailvorschau. Die Oberfläche folgt dem Design von SuperPyBackup. Oben links neben dem Programmtitel steht das Logo: ein Archivkasten mit Briefumschlag auf einem Farbverlauf von Violett nach Cyan. Es wird beim Start passend zur Bildschirmskalierung gezeichnet. Beim ersten Start ist das dunkle Design „Nachtblau“ aktiv; oben rechts unter **Design …** stehen 20 Designs zur Wahl.

## Starten

Die gebaute Windows-EXE lässt sich per Doppelklick starten. Für sie ist keine separate Python-Installation erforderlich.

Aus dem Quellcode starten:

1. Unter Windows Python 3.10 oder neuer mit Tkinter installieren.
2. Das Repository klonen oder über GitHub als ZIP herunterladen und entpacken.
3. Für die HTML-Ansicht einmalig `python -m pip install tkinterweb` ausführen (ohne das Paket läuft die App, zeigt Mails aber nur als Text).
4. [Start-SuperNMail.cmd](Start-SuperNMail.cmd) per Doppelklick ausführen.
5. Im Reiter **Konten** IMAP-Server, TLS-Port und Benutzername hinterlegen. Standardmäßig verwendet die App Port 993.
6. Das Passwort oder App-Passwort eingeben und **Abrufen** wählen. Konten mit ausschließlich OAuth werden derzeit nicht unterstützt.

## Windows-Dienst (ab 1.50.0)

Unter **Einstellungen → Automatischer Abruf → Windows-Dienst …** (Administratorrechte nötig, Windows fragt nach) lässt sich SuperNMail als Dienst einrichten, der auch ohne Anmeldung bei Windows läuft, zum Beispiel direkt nach dem Hochfahren des PCs. Das Fenster stammt aus SuperNSync: Installieren, Starten, Stoppen, Neu starten, Deinstallieren, Dienstkonto speichern und „Anmelden als Dienst erlauben“.

- **Abruf:** Der Dienst ruft alle Konten mit gespeichertem Passwort im eingestellten Abstand (1 bis 1440 Minuten) ab. Der erste Abruf folgt eine Minute nach dem Start. Fehler meldet er wie das Programm per Pushover. Das Dienstprotokoll steht im Datenordner (`Dienst.log`).
- **Webzugriff (optional):** Mit „Webzugriff im Dienst bereitstellen“ startet der Dienst den Webzugriff so, wie er im Programm eingerichtet ist (Postfächer, Adresse, Passwort). Das Programm startet dann keinen eigenen Webzugriff. Läuft das Programm schon mit eigenem Webzugriff, gibt es den Port innerhalb einer Minute an den Dienst ab (ab 1.50.1); der Dienst versucht den Start alle 30 Sekunden.
- **Dienstkonto:** Der Dienst muss unter dem Windows-Konto laufen, mit dem SuperNMail eingerichtet wurde, denn nur dieses kann die gespeicherten Passwörter lesen. Das Konto braucht ein Windows-Kennwort. Das Kennwort wird nur an Windows übergeben, nicht gespeichert.
- **Nie zwei Abrufe gleichzeitig:** Programm und Dienst teilen sich eine Sperre. Ruft der Dienst gerade ab, meldet das Programm das und lässt den Abruf aus (und umgekehrt).
- Nach einem Update läuft der Dienst mit der alten Version weiter, bis er unter **Neu starten** neu gestartet wird.

## Design (ab 1.50.0)

Standard ist jetzt das Design **SuperNSync** (flaches Grau mit blauem Akzent) mit der Schriftart **Consolas**. Beides lässt sich unter **Design …** ändern; die Schriftart gilt für das ganze Programm. Einmalig beim ersten Start mit 1.50.0 wird diese Einstellung übernommen.

## Webzugriff im lokalen Netz

1. Eine laufende ältere Instanz über das Symbol im Infobereich **beenden**. Die neue App starten und oben **Webzugriff …** öffnen.
2. Für einen Test am selben PC `127.0.0.1` lassen. Für andere Geräte die private IPv4-Adresse des PCs im gewünschten LAN wählen. Der Port ist frei einstellbar (Standard 8787).
3. Bei jedem gewünschten Postfach einen Haken setzen. Neue Konten sind standardmäßig nicht freigegeben. Ohne gespeichertes IMAP-Kennwort steht nur das jeweilige Archiv zur Verfügung.
4. **Passwort festlegen …** wählen (mindestens 8 Zeichen), dann **Starten** und die angezeigte Adresse im Browser öffnen. Im Netz beginnt sie mit `https://`. Für Windows die Firewallfreigabe auf das gewünschte private Netz beschränken und keine Portweiterleitung einrichten.
5. Die Häkchen gelten für Live-Postfach und Archiv. Änderungen wirken für neue Anfragen sofort. Im Browser über ↻ aktualisieren. Bereits geladene Nachrichten und Downloads bleiben auf dem jeweiligen Gerät.
6. Unter **Web aktiv …** beendet **Stoppen** den Dienst. Beim Entfernen des letzten Hakens stoppt er automatisch. War der Dienst beim Beenden der App aktiv, startet er beim nächsten Programmstart mit derselben Adresse und demselben Port.

**Anmeldung und Verschlüsselung (ab 1.40.0).** Über das Netz ist der Webzugriff nur mit Passwort erreichbar; ohne festgelegtes Passwort gibt er nichts heraus. Nur am eigenen PC (`127.0.0.1`) geht es auch ohne. **Auf diesem Gerät angemeldet bleiben** gilt 90 Tage, sonst 12 Stunden. **Abmelden** steht als Knopf oben rechts in der Kopfzeile. Nach einer Stunde ohne Bedienung (Klick, Taste, Scrollen) meldet der Server automatisch ab; die Zeit (5 Minuten bis 8 Stunden) wählst du im Webclient unter **Ansicht einstellen → Automatisch abmelden nach**. Das gilt auch bei „angemeldet bleiben“; die automatische Listenaktualisierung zählt nicht als Bedienung. Ein neues Passwort oder **Alle Geräte abmelden** beendet alle Anmeldungen. Nach fünf Fehlversuchen wartet der PC eine Minute. Gespeichert werden nur Prüfwerte (PBKDF2), nie das Passwort.

Die Verbindung im Netz ist mit TLS verschlüsselt, alte `http://`-Lesezeichen werden weitergeleitet. Das Zertifikat erzeugt die App selbst, deshalb warnt jeder Browser beim ersten Aufruf: die Ausnahme bestätigen (Chrome/Edge: **Erweitert → Weiter**). Nach einiger Zeit kann die Warnung wiederkommen. Ohne Warnung geht es, wenn das Gerät dem Aussteller vertraut: **Zertifikat speichern …**, die Datei `SuperNMail-CA.crt` auf das Gerät kopieren und dort als vertrauenswürdige Stammzertifizierungsstelle installieren. Der private Schlüssel des Ausstellers wird nach dem Ausstellen verworfen. Ändert sich die IP-Adresse oder läuft das Zertifikat nach gut zwei Jahren ab, entsteht ein neues, und die Geräte warnen erneut. Unter HTTPS laden Browser manche `http://`-Bilder in Mails nicht.

In der Kontenauswahl links zwischen Archiv und Live-Postfach wechseln. Auf kleinen Bildschirmen öffnet ☰ die Ordnerliste. Die Lupe startet die Suche, ↻ lädt den aktuellen Stand. Im Live-Postfach sucht der PC bereits archivierte Mails in seinem eigenen Suchindex; der Mailserver durchsucht nur die noch nicht archivierten. Ordner, die nicht archiviert werden, sucht weiter allein der Server, was bei großen Ordnern dauert. Anhänge und Originalmails (.eml) lassen sich herunterladen. Im schreibgeschützten Archiv stehen Filter für Zeitraum, Anhänge und Spamverdacht bereit.

HTML-Mails öffnen sich standardmäßig mit eingebetteten und externen Bildern. In breiten Fenstern steht die Mail in einer höchstens 800 Pixel breiten Spalte in der Mitte, damit Bilder nicht riesig werden. Über Internetbilder können Absender erkennen, wann eine Mail geöffnet wird. Unter **Ansicht einstellen** lassen sich **HTML standardmäßig anzeigen** und **Externe Bilder automatisch laden** für diesen Browser einzeln abschalten. Dann steht **Externe Bilder laden** bei Bedarf nur für die geöffnete Mail zur Verfügung. **Nur Text** wechselt zur Textfassung. Skripte, Formulare und externe Stylesheets bleiben deaktiviert. Für eingebettete Bilder mit Content-ID gilt ein Limit von 15 MiB pro Mail.

**Die Ansicht ist überall gleich:** Design, Schrift, Anordnung, Häkchen unter **Ansicht einstellen**, Mehrfachauswahl und Profilbilder speichert der PC (`webansicht.json` im Datenordner). Jeder Rechner und Browser übernimmt sie beim Öffnen der Seite und beim Zurückkehren zum Fenster. Es gibt einen gemeinsamen Satz für alle, die den Webclient benutzen. Vorhandene Einstellungen eines Browsers werden beim ersten Öffnen übernommen, soweit der PC dafür noch nichts hat.

Unter **Ansicht einstellen** stehen im Web 50 Designs mit Vorschau zur Wahl, darunter viele Grautöne. Ein Design ändert nur die Farben. Die Anordnung entspricht anfangs Petrol: Lesebereich rechts, Ordnerbreite 20 %, Listenbreite 38 %, mittlere Bedienelemente, normale Liste. Auf großen Bildschirmen kannst du Ordner und Lesebereich umstellen, die Ordnerbreite ändern und die Breite oder Höhe der Nachrichtenliste anpassen, auch durch Ziehen an den Trennlinien zwischen den drei Bereichen (Doppelklick setzt zurück). Bis 1000 Pixel Fensterbreite öffnest du die Ordner per Menü, bis 740 Pixel erscheinen Liste und Nachricht einzeln. Größe der Bedienelemente, kompakte Liste und Schrift lassen sich auch dort ändern. Anordnung, Schrift und Größe gelten für alle Designs und werden in diesem Browser gespeichert. **Layout zurücksetzen** stellt wieder die Petrol-Anordnung her.

Ein Klick auf eine Nachricht zeigt die Vorschau. Ein Doppelklick öffnet sie im maximierten Dialog, in der Desktop-App im maximierten Nachrichtenfenster. Im Web funktioniert das auch über **Maximieren**. Mit **Esc** geht es zurück zur Vorschau.

Die Web-Detailansicht zeigt neben dem Ordner den Archivstatus beim Öffnen. Bei Live-Mails prüft die App Konto, Ordner, UIDVALIDITY und UID wie beim Archivieren. Nach einem Verschieben kann die Kopie im früheren Ordner archiviert sein, während die Nachricht im neuen Ordner noch als „Nicht archiviert“ erscheint. Bei einem Lesefehler steht dort „Archivstatus unbekannt“.

### Live-Postfächer und Versand ab 1.28.0

Der Webclient nutzt die in der Desktop-App gespeicherten IMAP-Zugangsdaten. Für den Versand verwendet er zunächst denselben Server, Benutzernamen und dasselbe Kennwort sowie Port 587 mit STARTTLS. Bei abweichenden Angaben unter **SMTP …** beim jeweiligen Konto Server, Absenderadresse, Benutzername und bei Bedarf ein eigenes Kennwort anpassen. Port 465 verwendet direkt TLS. Ein leeres SMTP-Passwort übernimmt das IMAP-Passwort. Serveradresse vor dem Versand prüfen. Die Freigaben und abweichenden SMTP-Daten bleiben mit Windows-DPAPI in `webzugriff.dat` im Einstellungsordner geschützt. Der Browser erhält keine Serverkennwörter.

- Die Ordner zeigen ungelesene Nachrichten. Öffnen markiert eine Live-Mail als gelesen. Über die Filter lassen sich ungelesene und markierte Mails finden. Speicherbelegung, erweiterte Sortierung und Verschieben einschließlich Papierkorb hängen von den IMAP-Funktionen QUOTA, SORT und MOVE ab.
- **Profilbild:** unter **Ansicht einstellen → Bild wählen …** (oder mit einem Klick auf das Symbol oben links) eine eigene PNG- oder JPG-Datei wählen; sie wird mittig quadratisch zugeschnitten. **Bild entfernen** steht an derselben Stelle. Jede Adresse hat ihr eigenes Bild, gespeichert wird es wie die Ansicht am PC.
- **Neue Mails** erscheinen von selbst in der Liste: der Webclient fragt alle 30 Sekunden nach, solange die Seite sichtbar ist, und aktualisiert auch die Zähler der Ordner. Auswahl, geöffnete Mail und Scrollposition bleiben erhalten.
- **Mehrfachauswahl** (nur Live-Postfach): mit dem Häkchen-Knopf neben **Filtern** ein- und ausschalten (der Browser merkt sich das), dann den Kreis links an der Mail anklicken. Alternativ **Strg+Klick** für einzelne und **Umschalt+Klick** für einen Bereich; **Strg+A** wählt die ganze Seite. Die Leiste darüber markiert als gelesen oder ungelesen, verschiebt oder **löscht** in den Papierkorb (auch mit **Entf**), ohne Rückfrage. Endgültig gelöscht wird dabei nichts. **Alle … im Ordner** (nach Auswahl, ohne Suche oder Filter) nimmt den ganzen Ordner, auch tausende Mails; Löschen und Verschieben beginnen dann nach acht Sekunden, in denen **Rückgängig** abbricht.
- **Schreiben**, Antworten und Weiterleiten verwenden das unter **Von** gewählte Konto. Vor dem Senden den Absender prüfen. Empfänger mit Enter, Komma, Semikolon oder Tab abschließen; sie erscheinen als Kärtchen, ungültige Adressen rot. Ein Klick auf ein Kärtchen bearbeitet es. Vorschläge stammen aus den in dieser Sitzung geladenen Mails. **Cc** und **Bcc** bei Bedarf einblenden. Dateien lassen sich auswählen, in das Fenster ziehen oder einfügen und einzeln entfernen; sie dürfen zusammen bis zu 20 MiB groß sein. Der Webmailer fragt nicht nach: **Senden** und **Strg+Enter** verschicken sofort, Verschieben und **Papierkorb** wirken direkt. **Strg+S** speichert den Entwurf, **Esc** schließt; eine verworfene Nachricht lässt sich 15 Sekunden lang **wiederherstellen**. Beim Schließen des Browser-Tabs geht ungespeicherter Text verloren. Das Fenster lässt sich minimieren, um nebenbei Mails zu lesen, und auf die ganze Seite vergrößern. Der Anbieter kann kleinere Grenzen setzen. Wenn der Anbieter selbst eine Kopie ablegt, **Kopie in Gesendet** abwählen.
- **Entwürfe** speichert der Webmailer beim Schreiben von selbst, höchstens alle 15 Sekunden, und ersetzt dabei die vorige Fassung im IMAP-Entwurfsordner. Wird eine neue Nachricht gesendet oder verworfen, verschwindet der Entwurf wieder; ein aus dem Ordner geöffneter Entwurf bleibt beim Schließen erhalten. Ab 5 MiB Anhängen wird nur von Hand gespeichert. Ohne die IMAP-Funktion UIDPLUS lässt sich nichts ersetzen; dann entsteht je Sitzung nur eine automatische Kopie. Formatierte (HTML-)Entwürfe aus anderen Programmen bleiben unverändert. Die Desktop-App archiviert weiterhin nach den dort eingestellten Regeln.
- **Adressvorschläge** stammen aus Absendern und Empfängern im Archiv der freigegebenen Konten, die häufigsten zuerst (bis 1500), dazu aus den geladenen Mails.
- Im Titel des Browser-Tabs steht die Zahl der ungelesenen Mails im Posteingang.
- **Alle als gelesen** (ab 1.52.0): Der Doppelhaken über der Liste markiert alle Mails des gewählten Ordners als gelesen, ohne Unterordner, unabhängig von Suche und Filter.
- **Große Mengen und Papierkorb** (ab 1.53.0): Sind mehr als 1000 Mails zu löschen (**Aufräumen** oder **Alle im Ordner**), schlägt der Webmailer vor, sie direkt endgültig zu löschen, ohne Umweg über den Papierkorb. **✕** neben dem Papierkorb in der Ordnerliste leert ihn mit einem Klick. Beides lässt sich 8 Sekunden lang mit **Rückgängig** abbrechen.
- **Aufräumen** (ab 1.51.0, Besen-Knopf oben oder unter der Ordnerliste, nur im Live-Postfach): Sucht in genau einem Ordner, **nicht in seinen Unterordnern**, nach Datum (Von/Bis oder **Älter als**), Absender und Betreff; mehrere Angaben gelten zusammen, mindestens eine ist nötig. Angezeigt werden die Anzahl und die neuesten 100 Treffer. Gelöscht wird genau das Gefundene, auch mehr als 100: in den Papierkorb, im Papierkorb und im Spam-Ordner endgültig. 8 Sekunden lang lässt es sich mit **Rückgängig** abbrechen. Das Archiv am PC bleibt unverändert.
- **Anhänge:** PDF-Dateien und Bilder öffnet **Ansehen** direkt im Webmailer (mit **Herunterladen**); andere Dateien werden heruntergeladen. Browser ohne eingebaute PDF-Anzeige, meist auf dem Handy, laden auch PDFs herunter.
- **Spam:** Der Webmailer markiert verdächtige Mails mit ⚠ nach der Bewertung des Mailservers (Grenze wie in der Desktop-App). **Als Spam** und **Kein Spam** verschieben in den Spam-Ordner beziehungsweise zurück in den Posteingang; Server wie Mailcow lernen daraus.
- **Papierkorb leeren** und **Spam leeren** stehen über der Liste des jeweiligen Ordners. Es wird acht Sekunden gewartet, in denen **Rückgängig** abbricht; danach sind die Mails **endgültig** gelöscht. Unterordner bleiben unberührt.
- **＋ Neuer Ordner** und **✎ Umbenennen** stehen unter der Ordnerliste. Posteingang, Standardordner und Ordner, die solche enthalten, lassen sich nicht umbenennen. Das Archiv am PC zieht beim Umbenennen mit.

## Archiv

Die App sichert die Ordner eines IMAP-Kontos, etwa Posteingang, Gesendet, Entwürfe, Archiv und eigene Ordner. Welche Ordner archiviert werden, legst du im Reiter **Konten** pro Konto in einem Ordnerbaum mit Häkchen fest. Die Auswahl lässt sich jederzeit ändern und gilt ab dem nächsten Abruf. Ein Klick schaltet nur den angeklickten Ordner. So lässt sich etwa der Posteingang allein an- oder abwählen, auch wenn der Server alle anderen Ordner darunter einordnet. Ein Rechtsklick bietet an, einen Ordner mit allen Unterordnern zu schalten. Abgewählte Ordner behalten ihre bereits gesicherten Mails. **Ordnerliste vom Server laden** holt die Ordner, ohne Mails abzurufen, damit du schon vor dem ersten Abruf auswählen kannst. Neben jedem Ordner stehen drei Zahlen: **Auf Server** ist die Zahl der Mails im Ordner beim letzten Laden der Ordnerliste oder Abruf, **Gelöscht markiert** wie viele davon nur als gelöscht markiert sind, und **Archiviert** die Zahl der im Archiv gesicherten Mails. Unterordner werden jeweils getrennt gezählt. Während eines Abrufs aktualisieren sich die Zahlen laufend.

Viele Mailprogramme löschen per IMAP nicht sofort, sondern markieren Mails nur als gelöscht und blenden sie aus. Auf dem Server bleiben sie im Ordner, bis das Programm sie endgültig entfernt (etwa „Ordner komprimieren“ oder „Gelöschte Elemente bereinigen“). Ist bei einem Konto **Als gelöscht markierte Mails nicht archivieren** gesetzt (Standard), lässt die App solche Mails aus. Bereits archivierte Mails bleiben im Archiv.

Unter **Zeitraum für die Archivierung** legst du pro Konto fest, von wann bis wann Mails archiviert werden. Von und Bis können jeweils **Unbegrenzt**, **Heute**, **Gestern**, **Vor 1 Woche** oder ein bestimmter **Monat** mit **Jahr** sein. Ein Monat als Von zählt ab dem Ersten, als Bis bis einschließlich zum Monatsletzten. Heute, Gestern und Vor 1 Woche werden bei jedem Abruf neu berechnet. Von „Vor 1 Woche“ bis „Heute“ sichert also immer die Mails der letzten 7 Tage. Maßgeblich ist das Eingangsdatum auf dem Server. Bereits gesicherte Mails außerhalb des Zeitraums bleiben im Archiv.

Anfangs ausgewählt sind alle Ordner außer Spam, Papierkorb und bei Gmail den Sammelordnern „Alle Nachrichten“ und „Markiert“, damit keine Mails doppelt im Archiv landen. Neue Ordner auf dem Server folgen derselben Regel.

- Links im Ordnerbaum ein Konto oder einen Ordner auswählen. Hinter jedem Ordner steht die Zahl der gesicherten Mails.
- **◀ Ordner** (oder Strg+B) klappt den Bereich mit Konten und Ordnern ein, damit die Mailliste mehr Platz hat; eingeklappt nennt der Knopf das gewählte Konto und den Ordner, ein Klick klappt ihn wieder aus.
- **Vorschau unten / Vorschau rechts** stellt die Mailvorschau unter die Liste oder daneben. Unter der Liste zeigt sie nur die Nachricht und die Anhänge; Absender, Datum, Konto, Spam-Bewertung und Mail-ID stehen im Detailfenster (Doppelklick). Die Blätterknöpfe **◀ Zurück / Weiter ▶** stehen klein über der Liste. Beide Einstellungen bleiben für den nächsten Start gespeichert.
- Nach Betreff, Absender, Empfänger, Text oder Mail-ID suchen. Die Suche nutzt einen Volltextindex (Trigramme) und findet auch Wortteile: „rechnung“ findet „Telefonrechnung“, „muller“ findet „Müller“, Groß-/Kleinschreibung spielt keine Rolle. Mehrere Wörter müssen alle vorkommen. Ab drei Zeichen antwortet die Suche in Millisekunden. Besteht die Suche nur aus Begriffen mit ein oder zwei Zeichen, sucht sie in Absender, Empfänger und Betreff, nicht im Text. Den Index baut die App für vorhandene Archive einmalig im Hintergrund auf (Fortschritt in der Statuszeile, bei rund 50.000 Mails etwa 2 Minuten); bis dahin werden noch nicht erfasste Mails langsamer durchsucht. Der Index braucht etwa doppelt so viel Platz wie der Text der Mails.
- Die Mailliste zeigt eine Klammer 📎 für Mails mit Anhängen, Betreff, Absender, Datum, Uhrzeit (Spalte **Zeit**) und Größe (Spalte **Gr**) der Mail; die kurzen Spalten sind genau so breit wie ihr Inhalt. Die Größe steht auch im Kopf der Vorschau. Ein Klick auf eine Spaltenüberschrift sortiert danach, ein weiterer Klick kehrt die Reihenfolge um (▲ aufsteigend, ▼ absteigend). Texte werden wie im Wörterbuch sortiert (Ä wie A), Datum nach Zeitpunkt, Uhrzeit nach Tageszeit. Die Sortierung bleibt für den nächsten Start gespeichert.
- Bei Mails, die vor Version 1.12.0 archiviert wurden, ermittelt die App die Klammer einmalig im Hintergrund, solange sie läuft: zuerst für die gerade angezeigten Mails, dann für alle übrigen von neu nach alt (etwa 1.000 Mails in 2 Sekunden). Den Fortschritt zeigt die Statuszeile.
- Spalte **⚠** (Spam): Bewertung des Mailservers (rspamd/SpamAssassin, DMARC) aus den Kopfzeilen als Symbol: ⚠ verdächtig (ab einstellbarer Punktzahl, Standard 5, oder bei DMARC fail bzw. Server-Markierung), ✓ bewertet und unauffällig, leer ohne Bewertung. Punktzahl und Gründe zeigen Vorschau und Detailfenster; die Spalte sortiert verdächtige Mails zuerst und dann nach Punktzahl. Schalter **Nur verdächtige ⚠** neben der Suche; die Vorschau nennt die Gründe. Es wird nichts gelöscht oder aussortiert.
- Rechtsklick auf eine Mail → **Nur Mails von … anzeigen** filtert auf die Adresse dieses Absenders, unabhängig vom angezeigten Namen. Der Filter wirkt zusammen mit Suche, Ordner und Sortierung. Neben dem Suchfeld steht dann „Von: … ✕“; ein Klick darauf hebt den Filter auf.
- Jede Nachricht anhand ihrer eindeutigen Mail-ID identifizieren und bei Bedarf als EML exportieren.
- **Doppelklick** auf eine Mail (oder Enter, oder Rechtsklick → **In eigenem Fenster öffnen**) öffnet ein eigenes Fenster mit allen Details: Von, An, Cc, Antwort an, Datum, Größe, Konto, Ordner, Spam-Bewertung und Mail-ID, darunter die Reiter **HTML** (bei HTML-Mails, vorausgewählt), **Nachricht** (Text mit anklickbaren Links), **Anhänge** und **Kopfzeilen** (alle Kopfzeilen im Original). **Original als .eml speichern …** und **Im Mailprogramm öffnen** (z. B. Outlook oder Thunderbird) arbeiten mit einer Kopie des Originals. Mehrere Mails lassen sich nebeneinander öffnen; Esc schließt das Fenster.
- **Erneut zusenden …** (Rechtsklick in der Liste, auch für mehrere markierte Mails, Knopf in der Vorschau rechts oder im Detailfenster) legt eine Kopie der archivierten Mail per IMAP als ungelesene neue Mail in den Posteingang des Kontos, aus dem sie archiviert wurde. Der Betreff beginnt mit **[Archiv]**, Inhalt und Anhänge bleiben unverändert. Die Kopie trägt die Kopfzeile `X-SuperMailBackup-Resent` und wird beim nächsten Abruf nicht noch einmal archiviert. Ist kein Passwort gespeichert, fragt die App danach.
- Die **HTML-Ansicht** stellt Layout, Tabellen, Farben und die in der Mail enthaltenen Bilder dar (Tkhtml über tkinterweb; modernes CSS nur eingeschränkt). Skripte laufen nie, Formulare, eingebettete Seiten (iframe) und automatische Weiterleitungen sind abgeschaltet, Links öffnen sich nur per Klick im Standardbrowser. **Bilder aus dem Internet** werden zunächst blockiert, damit Absender über Tracking-Pixel nicht erfahren, dass und wann die Mail geöffnet wurde; **Externe Bilder laden** holt sie für die angezeigte Mail nach.
- Links in der Nachricht (http, https, mailto, www.) sind anklickbar und öffnen sich im Standardbrowser bzw. Mailprogramm. Beim Darüberfahren zeigt die Statuszeile das Ziel. Bei HTML-Mails steht das tatsächliche Linkziel sichtbar hinter dem Linktext.
- Bild- und PDF-Anhänge zeigen im Reiter **Anhänge** eine kleine Vorschau, PDFs die erste Seite. Ein Klick darauf oder **Vorschau** öffnet ein scrollbares Vorschaufenster: Bilder in voller Breite, PDFs mit bis zu 30 Seiten untereinander. Gescrollt wird mit den Scrollbalken, dem Mausrad (Umschalt + Mausrad seitwärts) oder Bild↑/Bild↓, Pos1/Ende; Esc schließt das Fenster. Die Bilder stammen von Windows (wie im Explorer); PDFs rendert der in Windows 10/11 eingebaute PDF-Renderer. Text-Anhänge lassen sich ebenfalls ansehen, weitere gängige Formate über die zugeordnete Windows-Anwendung öffnen.
- Zum Öffnen erzeugte Kopien von Anhängen löscht die App beim nächsten Start, sobald sie älter als einen Tag sind.

## Einstellungen

Im Reiter **Einstellungen** lässt sich festlegen:

- **Im Infobereich weiterlaufen:** Beim Schließen des Fensters läuft die App mit einem Symbol im Infobereich neben der Uhr weiter. Ein Klick auf das Symbol öffnet das Fenster wieder, Rechtsklick → **Beenden** beendet die App. Standardmäßig eingeschaltet.
- **Mit Windows starten:** Trägt die App für das aktuelle Windows-Benutzerkonto in den Autostart ein. Optional startet sie dabei nur im Hintergrund. Wird die EXE an einen anderen Ort verschoben, bietet der Reiter an, den Autostart anzupassen.
- **Automatischer Abruf:** Aus, alle 10 Minuten, alle 30 Minuten, jede Stunde oder alle 2 Stunden. Abgerufen werden alle Konten mit gespeichertem Passwort, der erste Abruf eine Minute nach dem Programmstart. Während eines Abrufs ist das Symbol orange. Fehler meldet die App in der Statuszeile oder, wenn das Fenster verborgen ist, als Benachrichtigung.
- **Darstellung:** **Design wählen …** (auch oben rechts über **Design …**) bietet 20 Designs, überwiegend dunkel: Nachtblau, Graphit, Anthrazit, Schiefer, Mitternacht, Polarnacht, Tiefsee, Petrol, Waldgrün, Moos, Smaragd, Aubergine, Violette Nacht, Bordeaux, Espresso, Kupfer, Bernstein, Hoher Kontrast, Nebelgrau und Hell. Jedes Design zeigt in der Liste ein Farbmuster; beim Durchblättern stellt sich das ganze Programm sofort darauf um (Vorschau), **Übernehmen** behält es, **Abbrechen** stellt das bisherige wieder her. Alle Designs sind auf gut lesbaren Kontrast von Text, Links und Auswahl geprüft (mindestens 4,5:1). Die HTML-Ansicht einer Mail bleibt so, wie der Absender sie gestaltet hat.
- **Entwicklermodus:** Nach einer Rückfrage lassen sich archivierte Mails, Ordner und Konten aus dem lokalen Archiv löschen. Die App zeigt dann oben rechts „Entwicklermodus“ an. Gelöscht wird per Rechtsklick im Reiter **Archiv**, mit der Entf-Taste oder über **Aus Archiv löschen …**:
  - **Mails:** eine oder mehrere markierte Mails.
  - **Ordner:** die Mails eines Ordners, auf Wunsch mit allen Unterordnern. Die Ordnerauswahl bleibt erhalten.
  - **Konto:** das Konto mit gespeichertem Passwort, Ordnerauswahl, Zeitraum und allen Mails; enthält seine Konto-Datei danach kein Konto mehr, wird die Datei gelöscht (ihr Inhalt wurde vorher überschrieben).

  Auf dem Mailserver wird nichts gelöscht. Liegen gelöschte Mails dort noch und passen sie zu Ordnerauswahl und Zeitraum, archiviert der nächste Abruf sie erneut. Gelöschte Inhalte werden in der Archivdatei überschrieben.

Ein erneuter Start der App öffnet das bereits laufende Fenster, statt eine zweite Instanz zu starten.

### Pushover-Meldung (1.25.0)

Unter „Einstellungen“ → „Automatischer Abruf“ lässt sich eine Webhook-Adresse speichern (wie in ansible-lab; verschlüsselt für das aktuelle Windows-Konto). Scheitert der automatische Abruf, erhält sie Titel (`SuperNMail Fehler: <PC>`) und Text als JSON (`title`, `body`). Gemeldet werden der erste Fehler, ein geänderter Grund und die Erholung. Manuelle Abrufe melden nichts. „-“ speichern entfernt die Adresse. Auf pushover.net gehören beim Webhook `{{title}}` als Titel und `{{body}}` als Text.

## Datenbank

Ab Version 1.18.0 hat jedes Konto eine eigene Datenbankdatei (`Konto-1.sqlite3`, `Konto-2.sqlite3` …) mit seinen Mails, Ordnerauswahl, Zeitraum, Suchindex und dem gespeicherten Passwort. Alle Konto-Dateien liegen zusammen in einem **Archivordner**. Liste, Sortierung und Suche fassen alle Konten wie bisher zusammen („Alle Konten“ im Ordnerbaum).

Der Reiter **Datenbank** zeigt und pflegt den Archivordner:

- **Archivordner:** Pfad des geöffneten Ordners, **Im Explorer zeigen**, **Anderen Archivordner öffnen …** (z. B. auf einem anderen Laufwerk), **Neuen Archivordner anlegen …** (leerer Ordner) und **Standardarchiv verwenden**. Beim Wechsel startet die App neu. Fehlt der gewählte Ordner beim Start (etwa ein nicht angeschlossenes Laufwerk), fragt die App, ob sie stattdessen das Standardarchiv öffnen soll; sie legt dort nie stillschweigend ein leeres Archiv an.
- **Übersicht** und **Konto-Dateien:** Größe, ungenutzter Platz, Anzahl Mails, Zeitraum, Stand des Suchindex, freier Speicher; je Datei Konto, Mails und Größe.
- **Sicherung erstellen …:** Legt am gewählten Ort einen neuen Ordner `SuperNMail-Sicherung <Datum>` mit einer geprüften Kopie jeder Konto-Datei an. Ein Abbruch oder Fehler hinterlässt keinen halben Sicherungsordner.
- **Sicherung wiederherstellen …:** Ersetzt den Inhalt des Archivordners nach einer Rückfrage durch einen Sicherungsordner – oder durch eine einzelne Archivdatei einer Version bis 1.17, die dabei auf Konto-Dateien aufgeteilt wird. Das geschieht beim Neustart, bevor die App das Archiv benutzt. Die bisherigen Konto-Dateien bleiben im Unterordner `vor-Wiederherstellung <Datum>` erhalten. Gespeicherte Passwörter lassen sich nur unter demselben Windows-Benutzer entschlüsseln.
- **Schnell prüfen / Vollständig prüfen:** Prüft jede Konto-Datei (SQLite `quick_check` bzw. `integrity_check`), die Verweise zwischen Mails und Konten und den Suchindex.
- **Komprimieren:** Schreibt die Konto-Dateien neu und gibt ungenutzten Platz frei (VACUUM), z. B. nach dem Löschen im Entwicklermodus.
- **Suchindex neu aufbauen:** Leert den Suchindex aller Konto-Dateien; die App baut ihn im Hintergrund neu auf.

- **Alles exportieren …** (ab 1.49.0): Packt Einstellungen (Programm, Webansicht, Webzugriff samt Zertifikat, Pushover), alle Konto-Dateien des Archivs und das Programm selbst (`SuperNMail.exe`) in eine ZIP-Datei. Die gespeicherten Passwörter (Mailkonten, Webzugriff, Pushover) sind an den Windows-Benutzer gebunden; im Export liegen sie deshalb unter einem **Export-Passwort** (mindestens 8 Zeichen; PBKDF2, Schlüsselstrom aus HMAC-SHA256, Prüfwert gegen Veränderung). **Die Mails im Export sind nicht verschlüsselt**, die Datei gehört an einen sicheren Ort. Der Export braucht am Ziel etwa die Größe des Archivs plus die der größten Konto-Datei.
- **Alles importieren …**: Wählt eine solche ZIP-Datei, fragt das Export-Passwort ab und entpackt sie in einen Ordner `Import <Datum>` im Datenordner (dafür etwa doppelt so viel Platz wie das Archiv). Beim anschließenden Neustart werden Einstellungen und Archiv ersetzt; die bisherigen Einstellungen liegen in `vor-Import <Datum>`, die bisherigen Konto-Dateien in `vor-Wiederherstellung <Datum>`. Der Archivordner dieses PCs bleibt gewählt, angemeldete Browser müssen sich neu anmelden. Das Programm in der ZIP-Datei wird nicht eingespielt: Auf einem neuen PC `SuperNMail.exe` aus der ZIP-Datei starten und dann importieren. Beim Webzugriff gilt die gespeicherte IP-Adresse des alten PCs; ist sie hier eine andere, den Webzugriff neu einrichten.

Während eines Abrufs ist keine Sicherung oder Wartung möglich und umgekehrt; der automatische Abruf wartet. Prüfen, Komprimieren und Sichern lassen sich abbrechen; nicht bearbeitete Dateien bleiben dann unverändert.

### Umstellung auf eine Datei je Konto (1.18.0)

Beim ersten Start von 1.18.0 teilt die App ein vorhandenes Archiv (`archiv.sqlite3`) einmalig mit Fortschrittsanzeige auf. Das Konto mit den meisten Mails wird dabei als ganze Datei kopiert (schnell, Suchindex bleibt erhalten), die übrigen Konten werden mailweise übernommen; deren Suchindex baut die App danach im Hintergrund auf. Jede neue Datei wird geprüft (`quick_check`, gleiche Anzahl Mails je Konto) und erst danach übernommen; anschließend löscht die App die alte `archiv.sqlite3`. Wird die Umstellung unterbrochen, setzt der nächste Start sie fort bzw. beginnt sie neu – das Original bleibt bis zum erfolgreichen Abschluss unverändert. Vorübergehend wird so viel freier Speicher gebraucht, wie das alte Archiv groß ist.

Ältere Programmversionen kennen den Archivordner nicht. Wird über **Vorversion wiederherstellen** auf 1.17 oder älter zurückgegangen, startet diese mit einem leeren Archiv; die Konto-Dateien bleiben unberührt und erscheinen wieder, sobald 1.18 oder neuer läuft.

## Updates

Die Updateroutine stammt aus SuperPyBackup. Die App prüft beim Start und danach alle 12 Stunden, ob es auf GitHub (2xlc-cloud/SuperNMail) eine neuere Release gibt. Abschalten lässt sich das unter **Einstellungen → Updates**. Beim Prüfen wird nie etwas heruntergeladen. Eine neue Version meldet die App einmal je Version in der Statuszeile und, wenn das Fenster verborgen ist, neben der Uhr.

**Update installieren …** lädt die neue Version erst nach Bestätigung herunter und installiert sie nur, wenn alle Prüfungen bestehen:

- Download nur über HTTPS und nur aus Releases des eigenen Repositorys
- Ed25519-Signatur über SHA256SUMS.txt mit dem fest eingebauten öffentlichen Schlüssel – ein manipuliertes Repository oder ein übernommenes GitHub-Konto genügt nicht, um fremde Programme einzuspielen
- Größe und SHA-256 der EXE
- Probelauf der neuen EXE mit `--version`

Danach wird die laufende EXE ersetzt; die bisherige bleibt als `.old`-Datei daneben erhalten (**Vorversion wiederherstellen**). Bei jedem Fehler bleibt die installierte Version unverändert. Liegt die installierte Version mehr als 5 veröffentlichte Versionen zurück, installiert die App das Update als **Pflichtupdate** ohne Rückfrage, mit denselben Prüfungen. Updates gibt es nur für die EXE, nicht beim Start aus dem Quellcode.

Läuft der Windows-Dienst, startet die neue Version ihn beim ersten Start neu (ab 1.52.0); Windows fragt dafür einmal nach Administratorrechten. Eine Vorversion, die noch läuft, blockiert das nächste Update nicht mehr: sie wird beiseitegelegt und später gelöscht.

## Lokale Daten

Der Archivordner liegt standardmäßig unter %LOCALAPPDATA%\MailArchiv\Konten (anderer Ort: Reiter **Datenbank**), die Einstellungen immer in %LOCALAPPDATA%\MailArchiv\einstellungen.json. Der Datenordner behält seinen bisherigen Namen, damit vorhandene Archive direkt weiterverwendet werden.

Ab Version 1.3.0 speichert das Archiv zu jeder Mail ihren IMAP-Ordner. Beim ersten Start wird ein vorhandenes Archiv umgestellt. Frühere Konten mit gleichem Server und Benutzernamen, aber verschiedenen Ordnern, werden dabei zu einem Konto zusammengeführt. Ältere Programmversionen können das umgestellte Archiv nicht mehr öffnen. Die App legt deshalb vorher eine Kopie unter archiv-vor-1.3.sqlite3 ab, die nicht mehr benötigt wird, sobald alles funktioniert.

IMAP-Kontodaten und optional gespeicherte Passwörter schützt Windows per DPAPI für das aktuelle Windows-Benutzerkonto. Mailinhalte und Anhänge sind in der Datenbank unverschlüsselt.

## Versionierung und EXE-Build

Die Versionsnummer steht zentral in [app_info.py](app_info.py). Sie erscheint im Fenstertitel und in den Dateieigenschaften der EXE. Die erste Version ist **1.0.0**.

| Änderung | Beispiel ab 1.0.0 |
| --- | --- |
| Großer Versionssprung | 2.0.0 |
| Kleinere neue Funktionen | 1.1.0 |
| Fehlerkorrekturen | 1.0.1 |

Unter Windows im Projektordner ausführen:

~~~powershell
python -m pip install pyinstaller tkinterweb
python build_exe.py
~~~

Der Build erzeugt die Datei **dist/SuperNMail.exe** und dieselbe Datei noch einmal als **dist/SuperNMailArchiv.exe** und **dist/SuperMailBackup.exe** (alte Namen, siehe unten). Die Architektur der EXE entspricht der verwendeten Python-Installation. Daneben entstehen **dist/SHA256SUMS.txt** und, wenn der Signaturschlüssel vorhanden ist, **dist/SHA256SUMS.txt.sig**.

Ab 1.30.3 entpackt die EXE ihre Python-Module beim Start in ein eigenes temporäres Verzeichnis. Beim Update oder Zurücksetzen kann der laufende Prozess so weiterhin seine eigenen Module laden. Der Build prüft das vor der Signierung an einer laufenden Kopie. Bei älteren Versionen kann beim Wechsel noch einmal ein Dekomprimierungsfehler auftreten. Um ihn zu vermeiden, die alte App auch im Infobereich beenden und die neue EXE bei geschlossener App einspielen.

### Release veröffentlichen

Der geheime Signaturschlüssel liegt außerhalb des Repositorys unter `%USERPROFILE%\.supermailbackup\release-signing.key`; nur das eigene Windows-Konto hat Zugriff. Er gehört in eine Datensicherung: Geht er verloren, akzeptieren bestehende Installationen keine neuen Versionen mehr. Ein neuer Schlüssel entsteht nur mit `python tools\sign_release.py keygen`; sein öffentlicher Teil muss dann in `updater.RELEASE_PUBLIC_KEYS` stehen.

Eine Release braucht alle fünf Dateien, als Tag die Versionsnummer mit vorangestelltem `v`:

~~~powershell
python build_exe.py
gh release create v1.23.0 dist\SuperNMail.exe dist\SuperNMailArchiv.exe dist\SuperMailBackup.exe dist\SHA256SUMS.txt dist\SHA256SUMS.txt.sig --title "SuperNMail 1.23.0"
~~~

**Umbenennung (1.36.0):** Bis Version 1.35.0 hieß das Programm SuperNMailArchiv. Releases enthalten es deshalb auch unter diesem Namen, und installierte Kopien behalten ihren Dateinamen. Ein Autostart-Eintrag wird auf den neuen Namen umgestellt. Daten und Einstellungen bleiben in `%LOCALAPPDATA%\MailArchiv`; ältere Sicherungen lassen sich weiter wiederherstellen. Seit 1.36.1 heißt auch das GitHub-Repository `SuperNMail`. Installationen vor 1.36.0 nehmen von dort keine Updates an und müssen einmal von Hand ersetzt werden.

**Umbenennung (1.23.0):** Bis Version 1.22.0 hieß das Programm SuperMailBackup. Installierte ältere Versionen suchen ihr Update unter dem Namen `SuperMailBackup.exe` und behalten diesen Dateinamen auch danach. Darum enthält jede Release das Programm unter beiden Namen; `SHA256SUMS.txt` führt beide (gleiche Prüfsumme). Ein Autostart-Eintrag unter dem alten Namen wird beim Start auf den neuen Namen umgestellt. Interne Kennungen bleiben absichtlich beim alten Namen: das Fenster für die Einzelinstanz-Prüfung (eine ältere Instanz wird weiter erkannt), die Kopfzeile `X-SuperMailBackup-Resent` und der Ordner `%LOCALAPPDATA%\MailArchiv` mit Archiv und Einstellungen. 
