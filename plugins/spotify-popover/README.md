# Spotify Popover

A compact Hermes Desktop status-bar popover for Spotify Connect.

## Features

- Artist and track search
- Album/cover art in results and current-track state
- Current track, progress, play/pause, previous, and next controls
- Bottom status-bar trigger with upward popover

## Installation

This project has two required parts:

1. Copy `plugin.js` to `<HERMES_HOME>/desktop-plugins/spotify-popover/plugin.js`.
2. Copy `plugin.yaml`, `__init__.py`, and `dashboard/` to `<HERMES_HOME>/plugins/spotify-popover/`.

Then enable and authenticate:

```bash
hermes plugins enable spotify
hermes plugins enable spotify-popover
hermes auth spotify login
```

Restart the Hermes plugin backend after enabling so `/api/plugins/spotify-popover` is mounted.

## Security model

The backend imports the existing Hermes Spotify client and reads credentials exclusively from Hermes auth storage. It does not include or write Spotify secrets, OAuth client IDs, access tokens, or refresh tokens.

## Playback model

This is a Spotify Connect controller. It sends playback commands to an active Spotify device; it does not embed Spotify audio playback in Hermes.
