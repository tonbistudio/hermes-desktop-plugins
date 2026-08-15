# Usage Monitor

AI usage monitor for the Hermes Desktop app — a right-side pane (Ctrl+Alt+M) showing
token consumption, cost (USD/CNY), cache-hit rate, and per-API-provider breakdown.

## Layout

```
plugins/usage-monitor/
  plugin.js            # Desktop plugin (pane + route + keybind), single file
```

## Install

Copy `plugin.js` → `<HERMES_HOME>/desktop-plugins/usage-monitor/plugin.js`, then
enable it in **Settings → Plugins** (or reload desktop plugins). No backend, no
credentials, no external dependencies.

## Source repo

Full project (stats server, watchdog, price tables): <https://github.com/TurkeyGuoba/ai-usage-monitor>
