# Hermes Proxy

Visual proxy manager for the Hermes Desktop app. Runs an **independent mihomo core**
(reuses `verge-mihomo.exe` from a Clash Verge install — no GUI needed) and provides a
full control panel: node switching with region badges, latency/speed tests, live
traffic graph, IP info, network modes (port / system proxy / TUN), subscription
management, smart node picker that probes AI APIs, and a "route Hermes via proxy"
toggle.

## Layout

```
plugins/hermes-proxy/
  plugin.js            # Desktop plugin (pane + route + Ctrl+Alt+P keybind)
  dashboard/
    manifest.json      # Backend plugin manifest (declares plugin_api.py)
    plugin_api.py      # FastAPI router mounted at /api/plugins/hermes-proxy/
    proxy_core.py      # Core: subscription parsing, config generation, mihomo process mgmt
```

## Install

1. Copy `plugin.js` → `<HERMES_HOME>/desktop-plugins/hermes-proxy/plugin.js`
2. Copy `dashboard/` → `<HERMES_HOME>/plugins/hermes-proxy/dashboard/`
3. Restart Hermes Desktop fully (backend mounts at startup), then enable both
   plugins in **Settings → Plugins**.

## External dependencies

- `verge-mihomo.exe` from a Clash Verge install (`C:\Program Files\Clash Verge\`),
  or point `HERMES_MIHOMO_EXE` at any mihomo binary
- A subscription URL, added via the panel (stored locally in `subscriptions.json` —
  **never committed to this repo**)

## Safety

- Enabling "Route Hermes via proxy" is refused unless the mihomo core is actually
  running (no dead-end proxy).
- Startup self-heal clears a leftover `HTTPS_PROXY` registry value pointing at a dead
  core, so Hermes can never be left offline by this plugin.
