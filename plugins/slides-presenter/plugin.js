import { PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, STATUSBAR_AREAS, host, haptic } from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'slides-presenter'
const PATH = '/slides-presenter'
let deckFrame = null
let parkingLot = null
let activeDeckName = ''

function ensureFrame() {
  if (deckFrame) return deckFrame
  parkingLot = document.createElement('div')
  parkingLot.style.cssText = 'position:fixed;left:-10000px;top:-10000px;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none;'
  deckFrame = document.createElement('iframe')
  deckFrame.title = 'Slide deck presenter'
  deckFrame.className = 'h-full w-full border-0'
  deckFrame.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups')
  parkingLot.appendChild(deckFrame)
  document.body.appendChild(parkingLot)
  return deckFrame
}

function DeckStage() {
  const slot = useRef(null)
  const [name, setName] = useState(activeDeckName)

  useEffect(() => {
    const frame = ensureFrame()
    if (frame.srcdoc || frame.src) slot.current?.appendChild(frame)
    return () => {
      if (parkingLot && frame.parentElement !== parkingLot) parkingLot.appendChild(frame)
    }
  }, [])

  const openDeck = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!/\.(html?|xhtml)$/i.test(file.name)) {
      host.notify({ kind: 'error', message: 'Slides Presenter supports standalone HTML slide decks (.html or .htm).' })
      return
    }
    try {
      const source = await file.text()
      if (!source.trim()) throw new Error('The selected file is empty.')
      const frame = ensureFrame()
      frame.removeAttribute('src')
      frame.srcdoc = source
      activeDeckName = file.name
      setName(file.name)
      slot.current?.appendChild(frame)
      haptic('tap')
      host.notify({ kind: 'success', message: `Presenting ${file.name}` })
    } catch (error) {
      host.notify({ kind: 'error', message: `Unable to open slide deck: ${error.message || 'unknown error'}` })
    }
  }

  const clearDeck = () => {
    const frame = ensureFrame()
    frame.removeAttribute('src')
    frame.srcdoc = ''
    activeDeckName = ''
    setName('')
    if (parkingLot && frame.parentElement !== parkingLot) parkingLot.appendChild(frame)
    haptic('tap')
  }

  return jsxs('main', { className: 'flex h-full min-h-0 flex-col p-5', children: [
    jsxs('header', { className: 'mb-4 flex flex-wrap items-center justify-between gap-3', children: [
      jsxs('div', { children: [
        jsx('h1', { className: 'text-lg font-semibold text-(--ui-text-primary)', children: 'Slides Presenter' }),
        jsx('p', { className: 'mt-1 text-sm text-(--ui-text-secondary)', children: name ? `Presenting: ${name}` : 'Open a standalone HTML slide deck and present it inside Hermes.' })
      ] }),
      jsxs('div', { className: 'flex items-center gap-2', children: [
        jsx('label', { className: 'cursor-pointer rounded-md border border-(--ui-stroke-secondary) px-3 py-1.5 text-sm text-(--ui-text-secondary) hover:text-(--ui-text-primary)', children: [
          'Open HTML deck',
          jsx('input', { type: 'file', accept: '.html,.htm,.xhtml,text/html', className: 'hidden', onChange: openDeck })
        ] }),
        name ? jsx('button', { type: 'button', className: 'rounded-md border border-(--ui-stroke-secondary) px-3 py-1.5 text-sm text-(--ui-text-secondary) hover:text-(--ui-text-primary)', onClick: clearDeck, children: 'Close deck' }) : null
      ] })
    ] }),
    name
      ? jsx('section', { ref: slot, className: 'min-h-0 flex-1 overflow-hidden rounded-lg border border-(--ui-stroke-secondary)', 'aria-label': 'Slide deck stage' })
      : jsxs('section', { className: 'flex min-h-0 flex-1 items-center justify-center rounded-lg border border-dashed border-(--ui-stroke-secondary) p-8 text-center', children: [
          jsxs('div', { className: 'max-w-md', children: [
            jsx('div', { className: 'text-base font-semibold text-(--ui-text-primary)', children: 'Choose a slide deck to begin' }),
            jsx('p', { className: 'mt-2 text-sm leading-relaxed text-(--ui-text-secondary)', children: 'Select a self-contained HTML slide deck. The deck runs in a sandboxed embedded frame; its source stays in memory and is not uploaded or stored by this plugin.' }),
            jsx('label', { className: 'mt-5 inline-block cursor-pointer rounded-md border border-(--ui-stroke-secondary) px-3 py-1.5 text-sm text-(--ui-text-secondary) hover:text-(--ui-text-primary)', children: [
              'Choose HTML deck',
              jsx('input', { type: 'file', accept: '.html,.htm,.xhtml,text/html', className: 'hidden', onChange: openDeck })
            ] })
          ] })
        ] }),
    jsx('p', { className: 'mt-3 text-xs text-(--ui-text-tertiary)', children: 'Deck state stays live while Hermes is open and this plugin remains loaded. Closing Hermes, reloading the plugin, or closing the deck clears it. Present only HTML you trust.' })
  ] })
}

function PresenterStatus() {
  return jsx('button', { type: 'button', className: 'px-2 text-[0.6875rem] text-(--ui-text-tertiary) hover:text-(--ui-text-primary)', title: 'Open Slides Presenter', onClick: () => { haptic('tap'); host.navigate(PATH) }, children: 'Slides' })
}

export default {
  id: ID,
  name: 'Slides Presenter',
  register(ctx) {
    ctx.registerMany([
      { id: 'route', area: ROUTES_AREA, data: { path: PATH }, render: () => jsx(DeckStage, {}) },
      { id: 'nav', area: SIDEBAR_NAV_AREA, data: { path: PATH, label: 'Slides', codicon: 'preview' } },
      { id: 'status', area: STATUSBAR_AREAS.right, order: 117, render: () => jsx(PresenterStatus, {}) },
      { id: 'open', area: PALETTE_AREA, data: { id: `${ID}.open`, label: 'Open Slides Presenter', keywords: ['slides', 'presenter', 'presentation', 'deck'], run: () => host.navigate(PATH) } }
    ])
  }
}
