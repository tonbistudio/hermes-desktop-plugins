import { Button, GlyphSpinner, Popover, PopoverContent, PopoverTrigger, STATUSBAR_AREAS, cn, haptic, host, useQuery } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'spotify-popover'
let rest = null

async function api(path, options = {}) {
  if (!rest) throw new Error('Spotify bridge is unavailable')
  const response = await rest(path, options)
  return response?.data ?? response
}

const art = (url, label, size = 'h-14 w-14') => url
  ? jsx('img', { src: url, alt: `${label} cover art`, className: `${size} shrink-0 rounded-md object-cover` })
  : jsx('div', { className: `${size} shrink-0 rounded-md border border-(--ui-stroke-secondary) text-center leading-[3.5rem] text-(--ui-text-tertiary)`, children: '♫' })

function SpotifyPopover() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const { data: state, error, isLoading, refetch } = useQuery({
    queryKey: [ID, 'state'], queryFn: () => api('/state'), enabled: open,
    refetchInterval: open ? 8000 : false, refetchOnWindowFocus: false
  })

  useEffect(() => { if (!open) { setResults(null); setQuery('') } }, [open])
  const action = async (path, body) => {
    try { setBusy(true); await api(path, body ? { method: 'POST', body } : { method: 'POST' }); await refetch() }
    catch (err) { host.notifyError(err, 'Spotify action failed') }
    finally { setBusy(false) }
  }
  const search = async event => {
    event.preventDefault()
    if (!query.trim()) return
    try { setBusy(true); setResults(await api(`/search?q=${encodeURIComponent(query.trim())}`)) }
    catch (err) { host.notifyError(err, 'Spotify search failed') }
    finally { setBusy(false) }
  }
  const track = state?.track
  const progress = track ? Math.min(100, ((state?.progress_ms || 0) / Math.max(1, track.duration_ms || 1)) * 100) : 0

  return jsxs(Popover, { open, onOpenChange: setOpen, children: [
    jsx(PopoverTrigger, { asChild: true, children: jsxs('button', {
      type: 'button', title: 'Spotify', 'aria-expanded': open, onClick: () => haptic('tap'),
      className: cn('inline-flex h-full items-center gap-1 px-1.5 text-[0.6875rem] transition-colors', 'text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground'),
      children: ['●', ' Spotify']
    }) }),
    jsxs(PopoverContent, { side: 'top', align: 'end', sideOffset: 8, 'aria-label': 'Spotify player', className: cn('z-[1000] w-[min(25rem,calc(100vw-1.5rem))] rounded-xl border border-(--ui-stroke-secondary) bg-(--ui-bg-primary) p-3 shadow-2xl'), children: [
      jsxs('div', { className: 'mb-3 flex items-center justify-between', children: [jsx('div', { className: 'text-sm font-semibold', children: 'Spotify' }), jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: 'Spotify Connect' })] }),
      jsxs('form', { onSubmit: search, className: 'mb-3 flex gap-2', children: [jsx('input', { value: query, onChange: event => setQuery(event.target.value), placeholder: 'Search artists or songs', className: 'min-w-0 flex-1 rounded-md border border-(--ui-stroke-secondary) bg-transparent px-2.5 py-1.5 text-sm outline-none focus:border-(--ui-accent)' }), jsx(Button, { type: 'submit', size: 'sm', disabled: busy, children: 'Search' })] }),
      isLoading && jsx('div', { className: 'flex items-center justify-center gap-2 py-8 text-xs text-(--ui-text-tertiary)', children: [jsx(GlyphSpinner, {}), 'Checking Spotify…'] }),
      error && jsx('div', { className: 'rounded-md border border-(--ui-stroke-secondary) px-3 py-4 text-center text-xs text-(--ui-text-secondary)', children: 'Connect Spotify with: hermes auth spotify login' }),
      !isLoading && !error && !track && jsx('div', { className: 'rounded-md border border-(--ui-stroke-secondary) px-3 py-5 text-center text-xs text-(--ui-text-tertiary)', children: 'Nothing is playing. Choose a song below.' }),
      track && jsxs('div', { className: 'mb-3 flex items-center gap-3', children: [art(track.image, track.name, 'h-16 w-16'), jsxs('div', { className: 'min-w-0 flex-1', children: [jsx('div', { className: 'truncate text-sm font-semibold', children: track.name }), jsx('div', { className: 'truncate text-xs text-(--ui-text-tertiary)', children: track.artist }), jsx('div', { className: 'mt-1 h-1 overflow-hidden rounded-full bg-(--ui-surface-hover)', children: jsx('div', { className: 'h-full bg-(--ui-accent)', style: { width: `${progress}%` } }) })] }),
        jsxs('div', { className: 'flex items-center gap-1', children: [jsx(Button, { size: 'sm', variant: 'ghost', disabled: busy, onClick: () => action('/previous'), children: '◀' }), jsx(Button, { size: 'sm', disabled: busy, onClick: () => action(state.playing ? '/pause' : '/play', state.playing ? null : { uri: track.uri }), children: state.playing ? '❚❚' : '▶' }), jsx(Button, { size: 'sm', variant: 'ghost', disabled: busy, onClick: () => action('/next'), children: '▶' })] })] }),
      results && jsxs('div', { className: 'max-h-56 overflow-y-auto border-t border-(--ui-stroke-secondary) pt-2', children: [
        (results.artists || []).length ? jsx('div', { className: 'mb-1 text-[0.6875rem] font-medium uppercase tracking-[.1em] text-(--ui-text-quaternary)', children: 'Artists' }) : null,
        ...(results.artists || []).map(item => jsxs('div', { className: 'flex items-center gap-2 py-1.5', children: [art(item.image, item.name, 'h-8 w-8'), jsx('span', { className: 'min-w-0 flex-1 truncate text-sm', children: item.name })] }, item.uri)),
        (results.tracks || []).length ? jsx('div', { className: 'mb-1 mt-2 text-[0.6875rem] font-medium uppercase tracking-[.1em] text-(--ui-text-quaternary)', children: 'Songs' }) : null,
        ...(results.tracks || []).map(item => jsxs('button', { type: 'button', onClick: () => action('/play', { uri: item.uri }), className: 'flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-(--ui-surface-hover)', children: [art(item.image, item.name, 'h-9 w-9'), jsxs('span', { className: 'min-w-0 flex-1', children: [jsx('span', { className: 'block truncate text-sm', children: item.name }), jsx('span', { className: 'block truncate text-xs text-(--ui-text-tertiary)', children: item.artist })] })] }, item.uri))
      ] })
    ] })
  ] })
}

export default {
  id: ID,
  name: 'Spotify Popover',
  register(ctx) {
    rest = ctx.rest
    ctx.register({ id: 'spotify-status', area: STATUSBAR_AREAS.right, order: 123, render: () => jsx(SpotifyPopover, {}) })
  }
}
