import {
  atom,
  host,
  PANES_AREA,
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  STATUSBAR_AREAS,
  useValue
} from '@hermes/plugin-sdk'
import { useEffect, useMemo, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const API = 'https://api.hyperliquid.xyz/info'
const WATCHLIST = ['BTC', 'ETH', 'SOL', 'HYPE', 'XRP', 'DOGE']
const INTERVALS = ['5m', '15m', '1h', '4h']
const selectedCoin = atom('BTC')
const selectedInterval = atom('1h')

async function info(payload) {
  const response = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  if (!response.ok) throw new Error(`Hyperliquid API ${response.status}`)
  return response.json()
}

function formatPrice(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n.toLocaleString(undefined, { maximumFractionDigits: 4 })
}

function formatCompact(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(n)
}

function changePct(ctx) {
  const mark = Number(ctx?.markPx)
  const previous = Number(ctx?.prevDayPx)
  return mark && previous ? ((mark - previous) / previous) * 100 : 0
}

function intervalMs(interval) {
  return ({ '5m': 5 * 60e3, '15m': 15 * 60e3, '1h': 60 * 60e3, '4h': 4 * 60 * 60e3 })[interval] || 60 * 60e3
}

function useMarketData(coin, interval) {
  const [state, setState] = useState({ loading: true, error: null, ctx: null, candles: [], book: null, contexts: [] })
  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const now = Date.now()
        const startTime = now - intervalMs(interval) * 120
        const [market, candles, book] = await Promise.all([
          info({ type: 'metaAndAssetCtxs' }),
          info({ type: 'candleSnapshot', req: { coin, interval, startTime, endTime: now } }),
          info({ type: 'l2Book', coin })
        ])
        if (!alive) return
        const universe = market?.[0]?.universe || []
        const contexts = market?.[1] || []
        const idx = universe.findIndex(asset => asset.name === coin)
        setState({ loading: false, error: null, ctx: contexts[idx] || null, candles, book, contexts, universe })
      } catch (error) {
        if (alive) setState(current => ({ ...current, loading: false, error: error.message || 'Unable to load market data' }))
      }
    }
    load()
    const timer = setInterval(load, 15000)
    return () => { alive = false; clearInterval(timer) }
  }, [coin, interval])
  return state
}

function PriceChart({ candles }) {
  const points = useMemo(() => {
    const closes = candles.map(candle => Number(candle.c)).filter(Number.isFinite)
    if (!closes.length) return { line: '', area: '', high: 0, low: 0 }
    const high = Math.max(...closes)
    const low = Math.min(...closes)
    const spread = high - low || high * 0.01 || 1
    const coords = closes.map((close, index) => {
      const x = (index / Math.max(closes.length - 1, 1)) * 100
      const y = 92 - ((close - low) / spread) * 82
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    return { line: coords.join(' '), area: `0,100 ${coords.join(' ')} 100,100`, high, low }
  }, [candles])
  if (!candles.length) return jsx('div', { className: 'flex h-full items-center justify-center text-sm text-(--ui-text-tertiary)', children: 'Loading candles…' })
  const first = Number(candles[0].o)
  const last = Number(candles[candles.length - 1].c)
  const up = last >= first
  return jsxs('div', { className: 'relative h-full min-h-[260px] w-full', children: [
    jsx('div', { className: 'absolute right-0 top-0 text-right text-xs text-(--ui-text-tertiary)', children: `High ${formatPrice(points.high)}` }),
    jsx('div', { className: 'absolute bottom-0 right-0 text-right text-xs text-(--ui-text-tertiary)', children: `Low ${formatPrice(points.low)}` }),
    jsx('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', className: 'h-full w-full overflow-visible', role: 'img', 'aria-label': 'Price chart', children: [
      jsx('defs', { children: jsx('linearGradient', { id: 'marketFill', x1: '0', x2: '0', y1: '0', y2: '1', children: [jsx('stop', { offset: '0%', stopColor: up ? 'var(--ui-positive)' : 'var(--ui-danger)', stopOpacity: '.30' }), jsx('stop', { offset: '100%', stopColor: up ? 'var(--ui-positive)' : 'var(--ui-danger)', stopOpacity: '0' })] }) }),
      jsx('line', { x1: '0', x2: '100', y1: '50', y2: '50', stroke: 'var(--ui-stroke-secondary)', strokeDasharray: '2 3' }),
      jsx('polygon', { points: points.area, fill: 'url(#marketFill)' }),
      jsx('polyline', { points: points.line, fill: 'none', stroke: up ? 'var(--ui-positive)' : 'var(--ui-danger)', strokeWidth: '1.5', vectorEffect: 'non-scaling-stroke' })
    ] })
  ] })
}

const TV_SYMBOLS = {
  BTC: 'BINANCE:BTCUSDT', ETH: 'BINANCE:ETHUSDT', SOL: 'BINANCE:SOLUSDT',
  HYPE: 'BINANCE:HYPEUSDT.P', XRP: 'BINANCE:XRPUSDT', DOGE: 'BINANCE:DOGEUSDT'
}
const TV_INTERVALS = { '5m': '5', '15m': '15', '1h': '60', '4h': '240' }

function TradingViewChart({ coin, interval }) {
  const params = new URLSearchParams({
    frameElementId: `hermes-tradingview-${coin}`,
    symbol: TV_SYMBOLS[coin] || TV_SYMBOLS.BTC,
    interval: TV_INTERVALS[interval] || '60',
    hidesidetoolbar: '0', symboledit: '1', saveimage: '1', toolbarbg: '0d1623',
    studies: '[]', theme: 'dark', style: '1', timezone: 'Etc/UTC',
    withdateranges: '1', hidevolume: '0', locale: 'en'
  })
  return jsx('iframe', {
    key: `${coin}-${interval}`,
    title: `TradingView reference chart for ${coin}`,
    src: `https://s.tradingview.com/widgetembed/?${params.toString()}`,
    className: 'w-full border-0',
    style: { height: '100%' },
    referrerPolicy: 'strict-origin-when-cross-origin'
  })
}

function Metric({ label, value, positive }) {
  const tone = positive === undefined ? 'text-(--ui-text-primary)' : positive ? 'text-(--ui-positive)' : 'text-(--ui-danger)'
  return jsxs('div', { className: 'rounded-md border border-(--ui-stroke-secondary) px-3 py-2', children: [jsx('div', { className: 'text-[11px] uppercase tracking-[.12em] text-(--ui-text-tertiary)', children: label }), jsx('div', { className: `mt-1 text-sm font-semibold ${tone}`, children: value })] })
}

function OrderBook({ book }) {
  const levels = book?.levels || []
  const bids = levels[0] || []
  const asks = levels[1] || []
  const rows = (items, kind) => items.slice(0, 5).map((item, index) => jsx('div', { className: 'grid grid-cols-2 gap-3 py-1 font-mono text-xs', children: [jsx('span', { className: kind === 'ask' ? 'text-(--ui-danger)' : 'text-(--ui-positive)', children: formatPrice(item.px) }), jsx('span', { className: 'text-right text-(--ui-text-secondary)', children: formatCompact(item.sz) })] }, `${kind}-${index}`))
  return jsxs('div', { className: 'rounded-lg border border-(--ui-stroke-secondary) p-3', children: [
    jsx('div', { className: 'mb-2 flex items-center justify-between text-[11px] uppercase tracking-[.12em] text-(--ui-text-tertiary)', children: [jsx('span', { children: 'Order book' }), jsx('span', { children: 'Size' })] }),
    jsx('div', { children: rows(asks, 'ask') }),
    jsx('div', { className: 'my-2 border-t border-(--ui-stroke-secondary)' }),
    jsx('div', { children: rows(bids, 'bid') })
  ] })
}

function Watchlist({ contexts, universe, coin, setCoin }) {
  return jsx('div', { className: 'rounded-lg border border-(--ui-stroke-secondary)', children: WATCHLIST.map(symbol => {
    const idx = universe?.findIndex(asset => asset.name === symbol)
    const ctx = idx >= 0 ? contexts?.[idx] : null
    const pct = changePct(ctx)
    return jsxs('button', { type: 'button', onClick: () => setCoin(symbol), className: `grid w-full grid-cols-[1fr_auto_auto] gap-3 border-b border-(--ui-stroke-secondary) px-3 py-2 text-left last:border-0 hover:bg-(--ui-surface-hover) ${symbol === coin ? 'bg-(--ui-surface-hover)' : ''}`, children: [jsx('span', { className: 'font-medium', children: symbol }), jsx('span', { className: 'font-mono text-xs text-(--ui-text-secondary)', children: formatPrice(ctx?.markPx) }), jsx('span', { className: pct >= 0 ? 'font-mono text-xs text-(--ui-positive)' : 'font-mono text-xs text-(--ui-danger)', children: `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` })] }, symbol)
  }) })
}

function MarketTerminal() {
  const coin = useValue(selectedCoin)
  const interval = useValue(selectedInterval)
  const { loading, error, ctx, candles, book, contexts, universe } = useMarketData(coin, interval)
  const pct = changePct(ctx)
  const setCoin = next => { selectedCoin.set(next); host.navigate('/markets') }
  return jsxs('main', { className: 'h-full overflow-auto p-4', children: [
    jsxs('header', { className: 'mb-4 flex flex-wrap items-center justify-between gap-3', children: [
      jsxs('div', { children: [jsx('div', { className: 'text-xs font-semibold uppercase tracking-[.16em] text-(--ui-text-tertiary)', children: 'Hyperliquid Perpetuals · Read only' }), jsxs('div', { className: 'mt-1 flex items-baseline gap-3', children: [jsx('h1', { className: 'text-2xl font-semibold tracking-tight', children: `${coin}-USD` }), jsx('span', { className: 'font-mono text-xl text-(--ui-text-primary)', children: formatPrice(ctx?.markPx) }), jsx('span', { className: pct >= 0 ? 'font-mono text-sm text-(--ui-positive)' : 'font-mono text-sm text-(--ui-danger)', children: `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` })] })] }),
      jsxs('div', { className: 'flex items-center gap-2', children: [jsx('select', { value: coin, onChange: event => setCoin(event.target.value), className: 'rounded-md border border-(--ui-stroke-secondary) bg-transparent px-2 py-1 text-sm', children: WATCHLIST.map(item => jsx('option', { value: item, children: item }, item)) }), jsx('select', { value: interval, onChange: event => selectedInterval.set(event.target.value), className: 'rounded-md border border-(--ui-stroke-secondary) bg-transparent px-2 py-1 text-sm', children: INTERVALS.map(item => jsx('option', { value: item, children: item }, item)) })] })
    ] }),
    error ? jsx('div', { className: 'rounded-lg border border-(--ui-danger) p-4 text-sm text-(--ui-danger)', children: `Hyperliquid market data unavailable: ${error}` }) : null,
    jsxs('div', { className: 'grid gap-4', style: { gridTemplateColumns: '220px minmax(0, 1fr) 260px' }, children: [
      jsxs('aside', { children: [jsx('div', { className: 'mb-2 text-xs font-semibold uppercase tracking-[.13em] text-(--ui-text-tertiary)', children: 'Watchlist' }), jsx(Watchlist, { contexts, universe, coin, setCoin })] }),
      jsxs('section', { className: 'min-w-0', children: [jsx('div', { className: 'mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4', children: [jsx(Metric, { label: 'Mark', value: formatPrice(ctx?.markPx) }), jsx(Metric, { label: '24h', value: `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`, positive: pct >= 0 }), jsx(Metric, { label: 'Funding', value: ctx?.funding ? `${(Number(ctx.funding) * 100).toFixed(4)}%` : '—', positive: Number(ctx?.funding) >= 0 }), jsx(Metric, { label: 'Open interest', value: formatCompact(ctx?.openInterest) })] }), jsx('div', { style: { height: '520px' }, className: 'overflow-hidden rounded-lg border border-(--ui-stroke-secondary)', children: jsx(TradingViewChart, { coin, interval }) }), jsx('p', { className: 'mt-2 text-xs text-(--ui-text-tertiary)', children: 'TradingView reference chart; Hyperliquid supplies quote, funding, open interest and order book. Read-only, not financial advice.' })] }),
      jsx('aside', { children: jsx(OrderBook, { book }) })
    ] })
  ] })
}

function MarketStatus() {
  const coin = useValue(selectedCoin)
  const [ctx, setCtx] = useState(null)
  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [meta, contexts] = await info({ type: 'metaAndAssetCtxs' })
        const idx = meta.universe.findIndex(asset => asset.name === coin)
        if (alive) setCtx(contexts[idx] || null)
      } catch {}
    }
    load(); const timer = setInterval(load, 15000)
    return () => { alive = false; clearInterval(timer) }
  }, [coin])
  const pct = changePct(ctx)
  return jsx('button', { type: 'button', onClick: () => host.navigate('/markets'), className: 'flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs hover:bg-(--ui-surface-hover)', 'aria-label': `Open Hyperliquid Markets for ${coin}`, children: [jsx('span', { className: 'font-semibold', children: `${coin} ${formatPrice(ctx?.markPx)}` }), jsx('span', { className: pct >= 0 ? 'font-mono text-(--ui-positive)' : 'font-mono text-(--ui-danger)', children: `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` })] })
}

export default {
  id: 'markets',
  name: 'Hyperliquid Markets',
  register(ctx) {
    ctx.registerMany([
      { id: 'markets-route', area: ROUTES_AREA, data: { path: '/markets' }, render: () => jsx(MarketTerminal, {}) },
      { id: 'markets-nav', area: SIDEBAR_NAV_AREA, data: { path: '/markets', label: 'Markets', codicon: 'graph-line' } },
      { id: 'markets-status', area: STATUSBAR_AREAS.right, order: 122, render: () => jsx(MarketStatus, {}) },
      { id: 'markets-open', area: PALETTE_AREA, data: { id: 'markets.open', label: 'Hyperliquid Markets: Open terminal', keywords: ['hyperliquid', 'markets', 'trading', 'chart'], run: () => host.navigate('/markets') } }
    ])
  }
}
