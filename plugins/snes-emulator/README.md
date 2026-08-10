# SNES Emulator

A Hermes Desktop route that launches a user-selected local SNES ROM through EmulatorJS and the `snes9x` core.

## Use

1. Install `plugin.js` under `<HERMES_HOME>/desktop-plugins/snes-emulator/`.
2. Open **SNES** from the Hermes sidebar or command palette.
3. Select your legally obtained `.sfc` or `.smc` ROM.

## Behavior

- ROM files remain local and are not uploaded or written by this plugin.
- The emulator iframe is parked while navigating away and reattached on return, preserving the active in-memory session while Hermes remains open.
- Closing Hermes or reloading the plugin ends that live session. Use the game’s own save system for durable progress.

## Dependencies and licensing

No EmulatorJS code or ROM is redistributed here. The runtime is fetched from the official EmulatorJS CDN only after a ROM is selected. EmulatorJS and game ROMs are subject to their own licenses and legal restrictions.
