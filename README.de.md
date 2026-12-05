# NoBS Marathon Skipper

[English](README.md) · **Deutsch**

Eine Browser-Erweiterung für Brave und andere Chromium-Browser. Sie überspringt Intros, Rückblicke und Abspänne auf Netflix, Prime Video, Disney+ und Crunchyroll. Im Player ergänzt sie eine Taste für **+1:30** sowie IN- und OUT-Marker pro Staffel.

## Installation

1. Lade die portable ZIP unter [GitHub Releases](https://github.com/NewAge-BD/nobs-marathon-skipper/releases/latest) herunter und entpacke sie in einen Ordner, den du behalten möchtest.
2. Öffne `brave://extensions` in Brave oder `chrome://extensions` in Chrome.
3. Schalte den **Entwicklermodus** ein, wähle **Entpackte Erweiterung laden** und öffne den Ordner mit der Datei `manifest.json`.
4. Öffne das Erweiterungs-Popup, lies den Datenschutzhinweis und willige ein, um die Player-Funktionen zu aktivieren.
5. Lade bereits geöffnete Streaming-Tabs neu. Lade nach einer Aktualisierung der Dateien zuerst die Erweiterung neu.

Unter **Sprache** im Erweiterungs-Popup kannst du **Deutsch**, **English** oder **Browser-Sprache** wählen. Die Auswahl wird lokal gespeichert und gilt für das Popup und bereits geöffnete Player. Standardmäßig verwendet die Erweiterung Deutsch bei einer deutschen Browser-Oberfläche und Englisch bei allen anderen Browsersprachen.

## Wiedergabesteuerung

- Im Erweiterungs-Popup stellst du die automatische Überspringfunktion pro Dienst ein. Dort findest du auch die Verzögerung, die Hinweise beim Überspringen und die Skip-Zähler.
- **+1:30** spult 90 Sekunden vor, höchstens bis eine Sekunde vor dem Ende. Die Taste funktioniert auch bei pausierter Wiedergabe oder ausgeschaltetem Auto-Skip.
- **Alt+Shift+S** schaltet Auto-Skip ein oder aus.
- **Alt+Shift+N** verwendet die Funktion für die nächste Folge im Player. Die Erweiterung kann ausgeblendete Steuerelemente einblenden und bei Crunchyroll einen eindeutig zugeordneten Folgenlink verwenden. Falls weder die Funktion noch ein geeigneter Link verfügbar ist, spult sie bis drei Sekunden vor Schluss, damit die Autoplay-Einstellung des Dienstes greifen kann.
- **Alt+Shift+Z** nimmt einen kürzlichen Sprung zurück. Bei einem dienstseitigen Sprung wird außerdem diese Skip-Art für die aktuelle Folge abgeschaltet, damit sich der Sprung nicht sofort wiederholt. Bei geeigneten Skip-Hinweisen kannst du den Sprung sieben Sekunden lang direkt zurücknehmen.

Die Kurzbefehle lassen sich unter `brave://extensions/shortcuts` oder `chrome://extensions/shortcuts` ändern.

## Staffelmarker

- Öffne **Marker** im Player, wähle IN oder OUT und klicke auf die Zeitleiste oder übernimm die aktuelle Wiedergabeposition. Mit **Esc** brichst du das Setzen ab. Du kannst beide Marken einzeln verschieben oder löschen.
- **IN** markiert den Beginn des Hauptinhalts. Wenn die Wiedergabe vor IN beginnt und der Intro-Skip für den Dienst aktiv ist, springt der Player zur Marke.
- **OUT** liegt in jeder Folge der Staffel gleich weit vor dem Ende. Wenn der Abspann-Skip aktiv ist und die Wiedergabe OUT erreicht, startet die eindeutig zugeordnete nächste Folge, sofern der Player das unterstützt. Andernfalls pausiert die Wiedergabe bei OUT. Manuell kannst du über die Marke hinausspulen.
- Die Zeitleiste zeigt bekannte Skip-Bereiche und bestätigte Sprünge der jeweils laufenden Folge. Dazu gehören Klicks auf die Skip-Tasten des Players und tatsächliche IN- und OUT-Sprünge.

## Medientasten

Im Popup kannst du für **Zurück**, **Play/Pause** und **Vor** unterschiedliche Aktionen für einfachen und doppelten Druck festlegen.

| Standardbelegung | Aktion |
|---|---|
| Zurück | 10 Sekunden zurückspulen |
| Play/Pause | Wiedergabe umschalten |
| Vor | Aktuellen Abschnitt überspringen |
| Vor, zweimal | Zur nächsten Folge wechseln |

Zum Überspringen eines Abschnitts verwendet die Erweiterung eine sichtbare Skip-Taste. Ist keine vorhanden, greift sie bei Crunchyroll auf einen bekannten Abschnitt zurück oder spult um die eingestellte lange Spulzeit vor. Die Spulzeiten sind standardmäßig 10 und 85 Sekunden. Bei einer Belegung für doppelten Druck wartet die Erweiterung beim ersten Druck auf das Doppeldruck-Fenster, das standardmäßig 400 ms beträgt.

## Datenschutz

Die Player-Funktionen werden nach der Einwilligung im Popup aktiv. Die Erweiterung verwendet die Seitenadresse des Streamingdienstes, den Wiedergabestand sowie Serien-, Staffel- und Folgenkennungen, um den Player zuzuordnen und deine Einstellungen anzuwenden. Einstellungen bleiben im Browserprofil. Staffelmarker, bestätigte Skip-Bereiche und Skip-Zähler werden lokal verschlüsselt gespeichert.

Benötigte Katalogdaten und Skip-Zeiten ruft die Erweiterung bei den Streamingdiensten ab. Netflix und Crunchyroll können dafür deine vorhandene Browsersitzung verwenden. Im Popup kannst du den Markerstatus des aktiven Tabs prüfen und eine Diagnose-Zusammenfassung in die Zwischenablage kopieren.

## Lizenz

Der öffentlich einsehbare Projektcode steht unter der [PolyForm Noncommercial License 1.0.0](LICENSE). Sie erlaubt Nutzung, Änderung und Weitergabe nach ihren Bedingungen für nichtkommerzielle Zwecke. Übernommene Teile von Improve-Crunchyroll behalten ihre [MIT-Lizenz](LICENSE-Improve-Crunchyroll.txt). Die [Dritthinweise](DRITTHINWEISE.txt) nennen die verwendeten Quellen.
