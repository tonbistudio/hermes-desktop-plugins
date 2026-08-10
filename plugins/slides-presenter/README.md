# Slides Presenter

A generic Hermes Desktop presentation plugin for viewing **any self-contained HTML slide deck** inside a native Hermes route.

It contains no baked-in deck, topics, slide copy, or presentation assets.

## Features

- Sidebar entry: **Slides**
- Status-bar shortcut and command-palette entry: **Open Slides Presenter**
- Opens a local `.html`, `.htm`, or `.xhtml` slide deck from the user’s computer
- Renders the selected deck in a sandboxed embedded frame
- Keeps the active deck session alive in memory while navigating between Hermes routes
- Does not upload, persist, index, or bundle selected decks

## Installation

Copy `plugin.js` to:

```text
<HERMES_HOME>/desktop-plugins/slides-presenter/plugin.js
```

Hermes Desktop hot-loads disk plugins. If it does not appear, open the command palette and run **Reload desktop plugins**.

## Use

1. Open **Slides** from the sidebar, the status bar, or the command palette.
2. Choose **Open HTML deck**.
3. Select a self-contained HTML deck.
4. Use the deck’s own controls and keyboard shortcuts inside the stage.

The plugin keeps only the selected deck’s source in the embedded frame’s memory. Closing Hermes, reloading the plugin, or choosing **Close deck** clears the active deck.

## Security

The selected deck executes in a sandboxed iframe. The plugin does not provide the deck filesystem, Hermes APIs, or plugin storage. Only present HTML decks you trust.

HTML is intentionally the supported format because a desktop plugin can safely render it directly. PowerPoint, Keynote, and PDF files should be exported to a standalone HTML presentation before using this plugin.
