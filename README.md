# Hermes Desktop Plugins

A small collection of disk plugins for [Hermes Desktop](https://hermes-agent.nousresearch.com/docs/user-guide/desktop).

Each plugin is plain ESM JavaScript loaded by Hermes at runtime—there is no build step and no bundled credentials.

## Included projects

| Project | Form | What it does | External dependency |
| --- | --- | --- | --- |
| [Placement Playground](plugins/placement-playground) | Any Desktop surface | Demonstrates 25 contribution placements: panes, docks, status/title bars, popovers, composer seams, and a route. | Hermes Desktop |
| [Markets](plugins/markets) | Route + sidebar + status bar | Read-only Hyperliquid market terminal with a watchlist, quote/funding/open-interest/order-book data, and a TradingView reference chart. | Public Hyperliquid API; TradingView embed |
| [Spotify Popover](plugins/spotify-popover) | Bottom status-bar popover | Spotify Connect search and transport controls, cover art, and current-track status. | Hermes Spotify auth + backend bridge |
| [SNES Emulator](plugins/snes-emulator) | Route + sidebar + status bar | Runs a user-selected local SNES ROM in an embedded EmulatorJS/snes9x session. | EmulatorJS CDN; a legally obtained ROM |
| [Slides Presenter](plugins/slides-presenter) | Route + sidebar + status bar | Generic in-Hermes presenter for user-selected standalone HTML slide decks. | Hermes Desktop |
| [Hermes Proxy](plugins/hermes-proxy) | Pane + route + keybind + backend | Independent mihomo core manager: node switching, latency/speed tests, live traffic graph, subscription manager, network modes, smart AI-API node picker, and a safe "route Hermes via proxy" toggle with self-healing. | verge-mihomo.exe (Clash Verge install) |
| [Usage Monitor](plugins/usage-monitor) | Pane + route + keybind | AI usage monitoring: token consumption, cost (USD/CNY), cache-hit rate, per-provider breakdown. | Hermes Desktop |

## Install a desktop-only plugin

1. Copy the desired `plugin.js` into your Hermes desktop-plugin directory:

   ```text
   <HERMES_HOME>/desktop-plugins/<plugin-id>/plugin.js
   ```

   On Windows, the default home is usually:

   ```text
   %LOCALAPPDATA%\hermes\desktop-plugins\<plugin-id>\plugin.js
   ```

2. Hermes Desktop hot-loads the plugin within a few seconds. If it does not appear, open the command palette and run **Reload desktop plugins**.
3. Enable or disable it in **Settings → Plugins**.

See the [Hermes Desktop Plugin SDK](https://hermes-agent.nousresearch.com/docs/developer-guide/desktop-plugin-sdk) for the current API contract.

## Spotify Popover setup

Spotify uses both a Desktop plugin and a local Hermes backend plugin:

```text
plugins/spotify-popover/plugin.js
<HERMES_HOME>/desktop-plugins/spotify-popover/plugin.js

plugins/spotify-popover/plugin.yaml
plugins/spotify-popover/__init__.py
plugins/spotify-popover/dashboard/
<HEREMES_HOME>/plugins/spotify-popover/
```

After copying both pieces:

```bash
hermes plugins enable spotify
hermes plugins enable spotify-popover
hermes auth spotify login
```

Restart the Hermes backend that serves plugin REST routes after enabling the backend plugin. The bridge deliberately uses Hermes-managed Spotify authentication and does not contain OAuth client IDs, tokens, or refresh tokens.

Playback controls operate an existing Spotify Connect device; they do not make Hermes an audio-playback device. Spotify Premium and an active Spotify device may be required by Spotify for playback mutation.

## Hyperliquid Markets data model

The plugin is intentionally **read-only**. It does not connect a wallet, retain credentials, submit orders, or call private Hyperliquid endpoints.

- Hyperliquid supplies public quote, funding, open interest, candles, and order-book data.
- TradingView is embedded only as a reference chart for mapped exchange symbols.
- The terminal is not financial advice.

## SNES Emulator and ROMs

No game ROMs, BIOS files, artwork, or commercial game assets are included. The plugin accepts a local `.sfc` / `.smc` file selected by the user and does not upload or persist it.

The active emulator iframe is parked while navigating elsewhere in Hermes, so its in-memory state survives until Hermes is closed or the plugin reloads. Use the game's own save system for durable progress.

EmulatorJS is loaded from its official CDN only after a ROM is selected. EmulatorJS is an independent project; review its license and terms before distribution or modification.

## Development

Disk plugins are uncompiled ESM. They may import only:

- `@hermes/plugin-sdk`
- `react`
- `react/jsx-runtime`

Validate a plugin from its own directory:

```bash
node --check plugin.js
```

On Windows/MSYS, this is more reliable than invoking Node with an absolute Windows path.

## Security and privacy

This repository intentionally excludes:

- API keys, tokens, OAuth artifacts, cookies, and account data
- ROMs, media libraries, save files, and user-generated content
- wallet keys, brokerage credentials, and trade execution
- user-specific paths, hosts, or configuration

Please do not add secrets to source files, plugin storage, or commits. Use Hermes auth/configuration and backend-managed credentials instead.

## Included reusable skill

- [Desktop Plugin Maker](skills/desktop-plugin-maker) — a reusable Hermes skill for designing, implementing, testing, migrating, and packaging Desktop plugins. It includes the verified contribution-surface contract reference used by the Placement Playground.

Install it by copying `skills/desktop-plugin-maker/` to:

```text
<HERMES_HOME>/skills/desktop-plugin-maker/
```

## License

The code in this repository is licensed under the [MIT License](LICENSE), except for third-party services and runtimes that remain subject to their own licenses and terms.
