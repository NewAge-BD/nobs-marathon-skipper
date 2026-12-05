# NoBS Marathon Skipper

**English** · [Deutsch](README.de.md)

A browser extension for Brave and other Chromium browsers. It automatically skips intros, recaps and credits on Netflix, Prime Video, Disney+ and Crunchyroll. It also adds a **+1:30** button and season-level IN and OUT markers to the player.

## Install

1. Download the portable ZIP from [GitHub Releases](https://github.com/NewAge-BD/nobs-marathon-skipper/releases/latest) and unpack it to a folder you want to keep.
2. Open `brave://extensions` in Brave or `chrome://extensions` in Chrome.
3. Turn on **Developer mode**, select **Load unpacked** and choose the folder containing `manifest.json`.
4. Open the extension popup, read the privacy notice and consent to enable the player features.
5. Reload any streaming tabs that are already open. After updating the files, reload the extension first.

Use **Language** in the extension popup to select **English**, **Deutsch**, or **Browser language**. The choice is saved locally and updates the popup and open players. The default is German for a German browser interface and English for other browser languages.

## Playback controls

- Open the extension popup to configure automatic skips for each service, set a delay, toggle skip notifications and view skip counts.
- **+1:30** jumps forward 90 seconds, up to one second before the end. It also works while playback is paused or Auto-Skip is off.
- **Alt+Shift+S** toggles Auto-Skip.
- **Alt+Shift+N** uses the player's next-episode control. The extension can reveal hidden controls and use a verified next-episode link on Crunchyroll. If no such control or link is available, it seeks to three seconds before the end so the service's own autoplay setting can take over.
- **Alt+Shift+Z** undoes a recent skip. For a service skip, it also disables that skip type for the current episode to prevent the same jump from repeating. Undo is also available on eligible skip notifications for seven seconds.

Set keyboard shortcuts under `brave://extensions/shortcuts` or `chrome://extensions/shortcuts`.

## Season markers

- Open **Markers** in the player, choose IN or OUT, then select a position on the timeline or use the current playback position. Press **Esc** to cancel placement. You can move or remove either marker independently.
- **IN** marks the beginning of the main content. Playback starting before IN jumps to it when the service's intro skip is enabled.
- **OUT** stays the same distance from the end of each episode in the season. With credits skipping enabled, playback reaching OUT starts the confirmed next episode when the player supports it. Otherwise playback pauses at OUT. You can still seek past the marker yourself.
- The timeline displays known skip ranges and confirmed jumps for the current episode, including native skip-button clicks and IN and OUT jumps.

## Media keys

The popup lets you assign separate actions to single and double presses of **Previous**, **Play/Pause** and **Next**.

| Default key | Action |
|---|---|
| Previous | Jump back 10 seconds |
| Play/Pause | Toggle playback |
| Next | Skip the current segment |
| Next, twice | Go to the next episode |

The segment action uses a skip button in the active player or a known segment on Netflix or Crunchyroll. If neither is available, it jumps forward by the configured long seek interval. Short and long seek intervals default to 10 and 85 seconds. When you assign a double-press action, a single press waits for the double-press window, which defaults to 400 ms.

## Privacy

The player features activate after you consent in the popup. They use the streaming page address, playback position and show, season and episode identifiers to identify the player and apply your settings. Settings stay in your browser profile. Season markers, confirmed skip ranges and skip counts are stored locally in encrypted form.

Required catalogue information and skip timestamps are requested from the streaming services. Netflix and Crunchyroll may use your existing browser session for these requests. You can use the popup's marker status to check the active tab and copy a diagnostic summary to your clipboard.

## License

The project source code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE), which allows use, modification and distribution subject to its noncommercial terms. Portions derived from Improve-Crunchyroll retain their [MIT license](LICENSE-Improve-Crunchyroll.txt). The [third-party notices](DRITTHINWEISE.txt) list the sources.
