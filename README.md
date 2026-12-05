# NoBS Marathon Skipper

Chromium-Erweiterung (Manifest V3, für Brave gebaut) zum automatischen Überspringen von Intros, Rückblicken und Abspann auf Netflix, Prime Video, Disney+ und Crunchyroll.

Quellen für die Integration der Streaming-Player:
- [Improve-Crunchyroll](https://github.com/ThomasTavernier/Improve-Crunchyroll): Crunchyroll-Zeitmarken aus `skip-events` und Spulen über den Zeitleisten-Slider
- [Netflix-Skipper](https://github.com/AniruddhaHumane/Netflix-Skipper): Netflix-Buttons über `data-uia`
- [Intro-Skipper](https://github.com/mdantschenko/Intro-Skipper): Hinweise auf Disney+-Selektoren, den Netflix-Dialog „Schaust du noch?“ und die interne Netflix-Player-API

## Installation (Brave)

Die portable ZIP gibt es unter [GitHub Releases](https://github.com/NewAge-BD/nobs-marathon-skipper/releases/latest). Entpacke sie in einen Ordner, den du behalten möchtest.

1. `brave://extensions` öffnen
2. Oben rechts den **Entwicklermodus** einschalten
3. **Entpackte Erweiterung laden** klicken und diesen Ordner auswählen
4. Das Popup öffnen, den Datenschutzhinweis lesen und **Einwilligen und aktivieren** wählen
5. Bereits geöffnete Streaming-Tabs neu laden. Nach Änderungen am Code zuerst auf der Erweiterungskarte auf ↻ klicken.

Für die Weitergabe neue Versionen als portable ZIP unter `dist/NoBS-Marathon-Skipper-<Version>-portabel.zip` packen. Die ZIP enthält die Erweiterung und eine Installationsanleitung.

## Lizenz

Der öffentlich einsehbare Projektcode steht unter der [PolyForm Noncommercial License 1.0.0](LICENSE). Sie erlaubt die Nutzung, Änderung und Weitergabe nach ihren Bedingungen für nichtkommerzielle Zwecke. Übernommene Teile von Improve-Crunchyroll stehen weiterhin unter der [MIT-Lizenz](LICENSE-Improve-Crunchyroll.txt). Die [Dritthinweise](DRITTHINWEISE.txt) nennen die verwendeten Quellen.

## Bedienung

- Das Toolbar-Icon öffnet die Einstellungen: jede Art von Überspringen pro Dienst einzeln, eine Verzögerung, die Hinweis-Einblendung und einen Zähler.
- **+1:30** in der Playersteuerung spult 90 Sekunden vor, höchstens bis eine Sekunde vor Videoende. Der Button funktioniert auch bei pausiertem Video.
- `Alt+Shift+S` schaltet Auto-Skip ein oder aus. Bei ausgeschaltetem Auto-Skip zeigt das Icon „AUS“. **+1:30** bleibt verfügbar.
- `Alt+Shift+N` nutzt „Nächste Folge“ am sichtbaren Player. Die Erweiterung versucht bei Bedarf, dessen Steuerung einzublenden. Bei Crunchyroll kann sie auch einen eindeutig zugeordneten Folgenlink verwenden. Fehlt diese Möglichkeit, spult sie bis drei Sekunden vor Schluss, damit der Dienst mit seiner Autoplay-Einstellung übernehmen kann.
- Kurzbefehle änderst du unter `brave://extensions/shortcuts`.

## IN und OUT pro Staffel

- Öffne **Marker** am Player, wähle **IN setzen** oder **OUT setzen** und klicke auf die Zeitleiste. Alternativ übernimmt das Menü die aktuelle Position. Das geöffnete Menü bleibt bedienbar, wenn die Playersteuerung automatisch ausblendet. `Esc` beendet den Setzmodus. Beide Marken lassen sich einzeln ersetzen oder löschen.
- **IN** legt den Anfang des Folgeninhalts fest und funktioniert auch allein. Beginnt die Wiedergabe vor IN, springt der Player direkt zur Marke, sofern **Intro** für den Dienst eingeschaltet ist.
- **OUT** liegt in jeder Folge derselben Staffel im gleichen Abstand zum Ende und funktioniert auch allein. Wenn die laufende Wiedergabe OUT erreicht und **Abspann** für den Dienst eingeschaltet ist, verwendet Marathon Skipper die Funktion **Nächste Folge** des Players. Die nächste Folge muss eindeutig bestätigt sein. Ist die Funktion oder die Folge nicht verfügbar, pausiert der Player bei OUT. Bewusstes manuelles Spulen bleibt möglich.
- Die Zeitleiste zeigt bekannte Skip-Bereiche und bestätigte Sprünge der jeweiligen Folge. Dazu gehören Sprünge über die Skip-Tasten des Players und tatsächliche IN- und OUT-Sprünge. Mehrere getrennte Bereiche derselben Art bleiben sichtbar. Die Staffelmarker, erfassten Zeitbereiche und Skip-Zähler werden verschlüsselt im lokalen Browserprofil gespeichert.

## Versehentlichen Skip rückgängig machen

Nach jedem automatischen Sprung erscheint der Hinweis mit einem Knopf **Rückgängig** (7 Sekunden lang). Auslösen geht auch mit `Alt+Shift+Z` oder über eine Medientaste (Aktion „Skip rückgängig“).

Rückgängig macht zweierlei:
1. Es springt an die Stelle zurück, an der der Sprung begonnen hat.
2. Es schaltet **diese Skip-Art für die laufende Folge** ab, damit derselbe Abschnitt nicht sofort wieder übersprungen wird.

Die Abschaltung gilt nur bis zum Folgenwechsel und wird nicht gespeichert; die Schalter im Popup bleiben unberührt. Eine neue Folge erkennt die Erweiterung an Adresse und Laufzeit des Videos, also auch beim Weiterlaufen per Autoplay ohne Adresswechsel.

Hat der Player den Rücksprung nicht ausgeführt (etwa weil die Folge inzwischen gewechselt hat), sagt der Hinweis das. Die Skip-Art bleibt trotzdem abgeschaltet.

## Medientasten

Die Tasten ⏮ Zurück, ⏯ Play/Pause und ⏭ Vor lassen sich im Popup unter **Medientasten** frei belegen, jeweils getrennt für einfachen und doppelten Druck.

| Aktion | Wirkung |
|---|---|
| Abschnitt überspringen | Klickt einen sichtbaren Skip-Button. Gibt es keinen: bei Crunchyroll ans Ende des aktuellen Abschnitts laut Zeitmarken, sonst um die lange Spulzeit (Standard 85 s) vorspulen. |
| Nächste Folge | wie `Alt+Shift+N` |
| Vor-/Zurückspulen kurz/lang | Spulzeiten einstellbar (Standard 10 s / 85 s) |
| Skip rückgängig | wie `Alt+Shift+Z` (siehe oben) |
| Play/Pause, Standard des Dienstes | normales Verhalten der Seite |
| Auto-Skip ein/aus | schaltet das automatische Überspringen um |

Standardbelegung: ⏮ 1× = 10 s zurück · ⏯ 1× = Play/Pause · ⏭ 1× = Abschnitt überspringen, 2× = nächste Folge.

**Funktionsweise:** Die Erweiterung übernimmt im Streaming-Tab die Media-Session-Aktionen (`content/mediakeys-main.js`). Windows schickt Medientasten an die App, die zuletzt Medien abgespielt hat. Deshalb funktionieren die Tasten auch, wenn ein Spiel im Vordergrund ist, und Spotify, YouTube und Co. behalten ihre Tasten, sobald sie selbst abspielen. Ist ein Doppeldruck belegt, wartet die Taste das Doppeldruck-Fenster (Standard 400 ms) ab, bevor der Einfachdruck auslöst.

**Falls die Tasten nicht ankommen** (etwa weil ein anderes Programm sie abfängt): Unter `brave://extensions/shortcuts` die Befehle „Taste Zurück/Play/Pause/Vor“ direkt mit den Medientasten belegen und rechts **Global** wählen. Dann schnappt sich Brave die Tasten allerdings systemweit, auch für Spotify.

## So funktioniert es

| Dienst | Vorgehen |
|---|---|
| Netflix | Klickt `player-skip-intro`, `player-skip-recap` und `next-episode-seamless-button*` und bestätigt `interrupt-autoplay-continue` („Schaust du noch?“). Gespult wird über die interne Player-API (`content/netflix-main.js`, läuft im Seitenkontext), weil Netflix direktes `currentTime` mit Fehler M7375 ablehnt. |
| Prime Video | Klickt `.atvwebplayersdk-skipelement-button` und zusätzlich alles Klickbare im Player, dessen kurzer Text nach Überspringen klingt – Prime Video vergibt wechselnde Zufallsklassen. Die „Als Nächstes“-Karte wird nur geklickt, wenn laut Titelzeile eine Serienfolge läuft oder die Karte selbst nach einer Folge aussieht, damit bei Filmen keine Empfehlung startet. |
| Disney+ | Erkennt die nativen Schaltflächen für Intro, Zusammenfassung und Abspann im aktiven Player. Durchsucht dafür auch die verschachtelten Shadow-DOMs des Skip-Overlays. |
| Crunchyroll | Liest die offiziellen Zeitmarken aus `static.crunchyroll.com/skip-events/production/<id>.json` und springt einmal pro Folge ans Ende von Intro, Rückblick, Abspann oder Vorschau. Klickt zusätzlich Crunchyrolls eigenen Skip-Button, falls er erscheint. |

## Dateien

- `manifest.json`: Rechte, Kurzbefehle, Content-Script-Zuordnung
- `background.js`: Service Worker (Crunchyroll-Zeitmarken, Badge, Kurzbefehle)
- `shared/settings.js`: Standardeinstellungen
- `content/core.js`: gemeinsame Logik (Buttons finden, klicken, Verzögerung, Hinweis, Zähler, „Nächste Folge“)
- `content/mediakeys-main.js`: Medientasten über die Media Session (Seitenkontext)
- `content/netflix.js`, `netflix-main.js`, `amazon.js`, `disney.js`, `crunchyroll.js`: Selektoren und Verhalten pro Dienst
- `popup/`: Einstellungsseite

## Fehlersuche

Der **Markerstatus** im Add-on-Popup bezieht sich auf den aktiven Tab. Er zeigt zum Beispiel eine noch laufende Folgenzuordnung, eine fehlende Zeitleiste oder einen deaktivierten Auto-Skip-Schalter. **Diagnose kopieren** legt Version, Dienst, Status, Grund und das Ergebnis der letzten Markeraktion der aktuellen Folge in die Zwischenablage.

1. Im Popup unter **Allgemein** das **Debug-Protokoll** einschalten.
2. Folge abspielen, `F12` → Reiter **Konsole**.
3. Direkt nach dem Laden muss dort `[Marathon Skipper] aktiv für prime: …` stehen. Fehlt die Zeile, läuft das Content Script auf dieser Adresse nicht (Erweiterung neu laden, Tab neu laden, Adresse mit den `matches` in `manifest.json` vergleichen).
4. Während Intro und Abspann zeigt das Protokoll jeden gefundenen Button mit `sichtbar=` und `eingeschaltet=` sowie jeden Klick.

Findet die Erweiterung gar keinen Button, liefert `tools/prime-diagnose.js` die echten Namen: Inhalt der Datei in die Konsole des laufenden Players einfügen, Enter, Intro oder Abspann abwarten. Jede `MS-DIAG`-Zeile beschreibt ein klickbares Element im Player. Der passende Klassenname oder `data-testid` kommt dann in die Datei unter `content/`.

## Wenn etwas nicht mehr klappt

Die Dienste ändern ihre Player-Oberfläche gelegentlich. Dann im Player per Rechtsklick auf den Skip-Button → **Untersuchen** den neuen Klassennamen oder `data-*`-Wert ablesen und in der passenden Datei unter `content/` ergänzen.
