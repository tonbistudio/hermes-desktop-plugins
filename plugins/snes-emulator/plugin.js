import { host, haptic, PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, STATUSBAR_AREAS } from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const PATH = '/snes'
let playerFrame = null
let parkingLot = null
let activeRomName = ''

const PLAYER_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><style>
:root { color-scheme: dark; } * { box-sizing:border-box; }
body { margin:0; min-height:100vh; background:#111827; color:#e5e7eb; font-family:system-ui,sans-serif; }
#setup { min-height:100vh; display:grid; place-items:center; padding:24px; }
.card { width:min(620px,100%); padding:28px; border:1px solid #374151; border-radius:14px; background:#172033; }
h2 { margin:0 0 10px; font-size:22px; } p { color:#b7c0d1; line-height:1.5; }
label { display:block; margin:22px 0 8px; font-size:14px; color:#cbd5e1; } input { width:100%; padding:12px; border:1px solid #4b5563; border-radius:8px; background:#0f172a; color:#e5e7eb; }
.note { margin-top:18px; font-size:12px; color:#94a3b8; } .error { color:#fca5a5; min-height:18px; margin-top:10px; } #game { width:100vw; height:100vh; }
</style></head><body>
<div id="setup"><main class="card"><h2>Load your SNES ROM</h2><p>Select a legally obtained Super Nintendo ROM from your computer. The emulator remains alive when you leave this screen, so its current session continues when you return.</p><label for="rom">.sfc or .smc file</label><input id="rom" type="file" accept=".sfc,.smc,.fig,.swc,.bsx"><div id="error" class="error"></div><p class="note">The ROM stays local to this embedded emulator. It is not uploaded or saved by Hermes.</p></main></div>
<script>
const error = document.getElementById('error');
function launch(file) {
  const game = document.createElement('div'); game.id = 'game'; document.body.replaceChildren(game);
  window.EJS_player = '#game'; window.EJS_core = 'snes9x'; window.EJS_gameUrl = URL.createObjectURL(file);
  window.EJS_gameName = file.name.replace(/\.[^.]+$/, '');
  window.EJS_pathtodata = 'https://cdn.emulatorjs.org/stable/data/'; window.EJS_startOnLoaded = true; window.EJS_fullscreenOnLoaded = false;
  const loader = document.createElement('script'); loader.src = 'https://cdn.emulatorjs.org/stable/data/loader.js';
  loader.onerror = () => { document.body.innerHTML = '<div id="setup"><main class="card"><h2>Emulator runtime unavailable</h2><p>EmulatorJS could not load. Check your network connection and try again.</p></main></div>'; };
  document.head.appendChild(loader);
}
document.getElementById('rom').addEventListener('change', event => {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!/\.(sfc|smc|fig|swc|bsx)$/i.test(file.name)) { error.textContent = 'Choose an SNES ROM with a supported extension (.sfc or .smc recommended).'; return; }
  parent.postMessage({ type:'hermes-snes-loaded', name:file.name }, '*'); launch(file);
});
</script></body></html>`

function ensurePlayerFrame() {
  if (playerFrame) return playerFrame
  parkingLot = document.createElement('div')
  parkingLot.style.cssText = 'position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none;'
  playerFrame = document.createElement('iframe')
  playerFrame.title = 'SNES emulator'
  playerFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  playerFrame.className = 'h-full w-full border-0'
  playerFrame.srcdoc = PLAYER_HTML
  parkingLot.appendChild(playerFrame)
  document.body.appendChild(parkingLot)
  return playerFrame
}

function SnesPage() {
  const slot = useRef(null)
  const [romName, setRomName] = useState(activeRomName)
  useEffect(() => {
    const frame = ensurePlayerFrame()
    slot.current?.appendChild(frame)
    const receive = event => {
      if (event.data?.type === 'hermes-snes-loaded') { activeRomName = event.data.name || ''; setRomName(activeRomName) }
    }
    window.addEventListener('message', receive)
    return () => {
      window.removeEventListener('message', receive)
      if (parkingLot && frame.parentElement !== parkingLot) parkingLot.appendChild(frame)
    }
  }, [])
  return jsxs('section', { className: 'flex h-full min-h-0 flex-col p-5', children: [
    jsxs('header', { className: 'mb-4 flex items-start justify-between gap-4', children: [
      jsxs('div', { children: [
        jsx('h1', { className: 'text-lg font-semibold text-(--ui-text-primary)', children: 'SNES' }),
        jsx('p', { className: 'mt-1 text-sm text-(--ui-text-secondary)', children: romName ? `Playing: ${romName} · state remains live while Hermes is open.` : 'Local-ROM emulator — your game file stays on this computer.' })
      ] }),
      jsx('button', { type: 'button', className: 'rounded-md border border-(--ui-stroke-secondary) px-3 py-1.5 text-sm text-(--ui-text-secondary) hover:text-(--ui-text-primary)', onClick: () => host.navigate(PATH), children: 'Return to game' })
    ] }),
    jsx('div', { ref: slot, className: 'min-h-0 flex-1 overflow-hidden rounded-md border border-(--ui-stroke-secondary)' }),
    jsx('p', { className: 'mt-3 text-xs text-(--ui-text-tertiary)', children: 'Leaving this route parks the live emulator rather than destroying it. Closing Hermes or reloading the plugin ends the live session; use the game’s own save system for durable progress.' })
  ] })
}

export default {
  id: 'snes-emulator', name: 'SNES Emulator',
  register(ctx) {
    ctx.registerMany([
      { id: 'route', area: ROUTES_AREA, data: { path: PATH }, render: () => jsx(SnesPage, {}) },
      { id: 'nav', area: SIDEBAR_NAV_AREA, data: { path: PATH, label: 'SNES', codicon: 'game' } },
      { id: 'status', area: STATUSBAR_AREAS.right, order: 118, render: () => jsx('button', { type: 'button', className: 'px-2 text-[0.6875rem] text-(--ui-text-tertiary) hover:text-(--ui-text-primary)', title: 'Return to SNES game', onClick: () => { haptic('tap'); host.navigate(PATH) }, children: 'SNES' }) },
      { id: 'open', area: PALETTE_AREA, data: { id: 'snes-emulator.open', label: 'Open SNES Emulator', keywords: ['snes', 'super nintendo', 'emulator', 'rom'], run: () => host.navigate(PATH) } }
    ])
  }
}
