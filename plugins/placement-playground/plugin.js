import {
  Button,
  COMPOSER_AREAS,
  PALETTE_AREA,
  PANES_AREA,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  STATUSBAR_AREAS,
  TITLEBAR_AREAS,
  atom,
  cn,
  haptic,
  host,
  icons,
  useValue
} from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'placement-playground'
const STORAGE_KEY = 'position'

const POSITIONS = [
  { id: 'pane-main', label: 'Pane · Main', kind: 'pane', data: { placement: 'main' } },
  { id: 'pane-left', label: 'Pane · Left', kind: 'pane', data: { placement: 'left', width: '280px' } },
  { id: 'pane-right', label: 'Pane · Right', kind: 'pane', data: { placement: 'right', width: '280px' } },
  { id: 'pane-top', label: 'Pane · Top', kind: 'pane', data: { placement: 'top', height: '190px' } },
  { id: 'pane-bottom', label: 'Pane · Bottom', kind: 'pane', data: { placement: 'bottom', height: '190px' } },
  { id: 'dock-workspace-top', label: 'Dock · Workspace top', kind: 'pane', data: { placement: 'top', dock: { pane: 'workspace', pos: 'top' }, height: '190px' } },
  { id: 'dock-workspace-bottom', label: 'Dock · Workspace bottom', kind: 'pane', data: { placement: 'bottom', dock: { pane: 'workspace', pos: 'bottom' }, height: '190px' } },
  { id: 'dock-workspace-left', label: 'Dock · Workspace left', kind: 'pane', data: { placement: 'left', dock: { pane: 'workspace', pos: 'left' }, width: '280px' } },
  { id: 'dock-workspace-right', label: 'Dock · Workspace right', kind: 'pane', data: { placement: 'right', dock: { pane: 'workspace', pos: 'right' }, width: '280px' } },
  { id: 'dock-workspace-center', label: 'Dock · Workspace center', kind: 'pane', data: { placement: 'main', dock: { pane: 'workspace', pos: 'center' } } },
  { id: 'status-left', label: 'Status bar · Left', kind: 'status', area: STATUSBAR_AREAS.left },
  { id: 'status-right', label: 'Status bar · Right', kind: 'status', area: STATUSBAR_AREAS.right },
  { id: 'title-left', label: 'Title bar · Left', kind: 'title', area: TITLEBAR_AREAS.left },
  { id: 'title-center', label: 'Title bar · Center', kind: 'title', area: TITLEBAR_AREAS.center },
  { id: 'title-right', label: 'Title bar · Right', kind: 'title', area: TITLEBAR_AREAS.right },
  { id: 'popover-top', label: 'Popover · Top', kind: 'popover', side: 'top', align: 'end' },
  { id: 'popover-bottom', label: 'Popover · Bottom', kind: 'popover', side: 'bottom', align: 'end' },
  { id: 'popover-left', label: 'Popover · Left', kind: 'popover', side: 'left', align: 'center' },
  { id: 'popover-right', label: 'Popover · Right', kind: 'popover', side: 'right', align: 'center' },
  { id: 'composer-top', label: 'Composer · Top', kind: 'composer-render', area: COMPOSER_AREAS.top },
  { id: 'composer-bottom', label: 'Composer · Bottom', kind: 'composer-render', area: COMPOSER_AREAS.bottom },
  { id: 'composer-leading', label: 'Composer · Leading', kind: 'composer-render', area: COMPOSER_AREAS.leading },
  { id: 'composer-actions', label: 'Composer · Actions', kind: 'composer-render', area: COMPOSER_AREAS.actions },
  { id: 'composer-attachments', label: 'Composer · Attachments', kind: 'composer-attachment', area: COMPOSER_AREAS.attachments },
  { id: 'workspace-route', label: 'Workspace route + Sidebar', kind: 'route' }
]

const currentIndex = atom(0)
let switchTo = () => {}

function nav(delta) {
  haptic('tap')
  const count = POSITIONS.length
  switchTo((currentIndex.get() + delta + count) % count)
}

function PositionCount() {
  const index = useValue(currentIndex)
  return `${index + 1} / ${POSITIONS.length}`
}

function PlaygroundCard({ compact = false }) {
  const index = useValue(currentIndex)
  const position = POSITIONS[index]

  if (compact) {
    return jsxs('div', {
      className: 'inline-flex items-center gap-1.5 text-[0.6875rem]',
      children: [
        jsx('span', { className: 'font-medium', children: 'Placement' }),
        jsx('span', { className: 'text-(--ui-text-quaternary)', children: `${index + 1}/${POSITIONS.length}` }),
        jsx(Button, { size: 'sm', variant: 'ghost', onClick: () => nav(-1), 'aria-label': 'Previous placement', children: '‹' }),
        jsx(Button, { size: 'sm', variant: 'ghost', onClick: () => nav(1), 'aria-label': 'Next placement', children: '›' })
      ]
    })
  }

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col gap-3 p-3 text-sm',
    children: [
      jsxs('div', {
        className: 'flex items-start justify-between gap-3',
        children: [
          jsxs('div', {
            children: [
              jsx('div', { className: 'font-semibold', children: 'Placement Playground' }),
              jsx('div', { className: 'mt-0.5 text-xs text-(--ui-text-tertiary)', children: position.label })
            ]
          }),
          jsx('div', { className: 'rounded-md border border-(--ui-stroke-secondary) px-2 py-1 text-[0.6875rem] text-(--ui-text-quaternary)', children: jsx(PositionCount, {}) })
        ]
      }),
      jsx('div', {
        className: 'rounded-lg border border-(--ui-stroke-secondary) p-3 text-xs text-(--ui-text-tertiary)',
        children: 'This is the same demo component adapted to each Hermes Desktop contribution surface.'
      }),
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx(Button, { size: 'sm', variant: 'secondary', onClick: () => nav(-1), children: 'Previous' }),
          jsx(Button, { size: 'sm', onClick: () => nav(1), children: 'Next position' }),
          jsx(Button, { size: 'sm', variant: 'ghost', onClick: () => switchTo(0), children: 'Reset' })
        ]
      }),
      jsx('div', {
        className: 'text-[0.6875rem] text-(--ui-text-quaternary)',
        children: 'Command palette: “Placement Playground: Next / Previous / Reset”'
      })
    ]
  })
}

function StatusChip() {
  const index = useValue(currentIndex)
  return jsxs('button', {
    type: 'button',
    title: `${POSITIONS[index].label} — click for next placement`,
    onClick: () => nav(1),
    className: cn(
      'inline-flex h-full items-center gap-1 px-1.5 text-[0.6875rem] transition-colors',
      'text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground'
    ),
    children: ['◇ Placement ', `${index + 1}/${POSITIONS.length}`]
  })
}

function FloatingWidget({ side, align }) {
  const index = useValue(currentIndex)
  return jsxs(Popover, {
    defaultOpen: true,
    children: [
      jsx(PopoverTrigger, {
        asChild: true,
        children: jsx('button', {
          type: 'button',
          className: cn(
            'fixed left-1/2 top-1/2 z-[999] -translate-x-1/2 -translate-y-1/2',
            'inline-flex h-9 items-center rounded-md border border-(--ui-stroke-secondary)',
            'bg-(--ui-surface-background) px-3 text-xs text-(--ui-text-secondary) shadow-lg'
          ),
          children: `◇ Float ${index + 1}/${POSITIONS.length}`
        })
      }),
      jsx(PopoverContent, {
        side,
        align,
        sideOffset: 8,
        className: 'z-[1000] w-80 p-0',
        children: jsx(PlaygroundCard, {})
      })
    ]
  })
}

const registerPaneAdapter = (ctx, position) => ctx.register({
  id: `active-${position.id}`,
  area: PANES_AREA,
  title: 'placement playground',
  data: position.data,
  render: () => jsx(PlaygroundCard, {})
})

const registerStatusbarAdapter = (ctx, position) => ctx.register({
  id: `active-${position.id}`,
  area: position.area,
  order: 118,
  render: () => jsx(StatusChip, {})
})

const registerTitlebarAdapter = (ctx, position) => ctx.register({
  id: `active-${position.id}`,
  area: position.area,
  order: 118,
  render: () => jsx(Button, {
    'aria-label': `Placement Playground · ${position.label} · ${currentIndex.get() + 1}/${POSITIONS.length}`,
    title: 'Click to move to the next placement',
    size: 'icon-xs',
    variant: 'ghost',
    onClick: () => nav(1),
    children: jsx(icons.LayoutDashboard, { 'aria-hidden': true, size: 14 })
  })
})

const registerPopoverAdapter = (ctx, position) => ctx.register({
  id: `active-${position.id}`,
  area: TITLEBAR_AREAS.left,
  order: 118,
  render: () => jsx(FloatingWidget, { side: position.side, align: position.align })
})

const registerComposerRenderAdapter = (ctx, position) => ctx.register({
  id: `active-${position.id}`,
  area: position.area,
  order: 118,
  render: () => jsx(PlaygroundCard, { compact: true })
})

const registerComposerAttachmentAdapter = (ctx, position) => ctx.register({
  id: `active-${position.id}`,
  area: position.area,
  order: 118,
  data: {
    label: `Placement Playground ${currentIndex.get() + 1}/${POSITIONS.length}`,
    icon: 'layout',
    run: composer => {
      composer.insertText(`[Placement Playground: ${position.label}]`)
      host.notify({ kind: 'info', message: 'Placement Playground attachment provider ran successfully' })
    }
  }
})

const registerRouteAdapter = ctx => {
  const disposeRoute = ctx.register({
    id: 'active-route',
    area: ROUTES_AREA,
    data: { path: '/placement-playground' },
    render: () => jsx(PlaygroundCard, {})
  })
  const disposeNav = ctx.register({
    id: 'active-sidebar-nav',
    area: SIDEBAR_NAV_AREA,
    data: { path: '/placement-playground', label: 'Placement', codicon: 'layout' }
  })
  host.navigate('/placement-playground')
  return () => {
    disposeNav()
    disposeRoute()
  }
}

function registerPosition(ctx, position) {
  if (position.kind === 'pane') return registerPaneAdapter(ctx, position)
  if (position.kind === 'status') return registerStatusbarAdapter(ctx, position)
  if (position.kind === 'title') return registerTitlebarAdapter(ctx, position)
  if (position.kind === 'popover') return registerPopoverAdapter(ctx, position)
  if (position.kind === 'composer-render') return registerComposerRenderAdapter(ctx, position)
  if (position.kind === 'composer-attachment') return registerComposerAttachmentAdapter(ctx, position)
  if (position.kind === 'route') return registerRouteAdapter(ctx)
  return () => {}
}

export default {
  id: ID,
  name: 'Placement Playground',
  register(ctx) {
    let activeDisposer = () => {}
    const saved = ctx.storage.get(STORAGE_KEY, 0)
    const initial = Number.isInteger(saved) && saved >= 0 && saved < POSITIONS.length ? saved : 0
    currentIndex.set(initial)

    switchTo = index => {
      const safeIndex = Math.max(0, Math.min(POSITIONS.length - 1, index))
      activeDisposer()
      currentIndex.set(safeIndex)
      ctx.storage.set(STORAGE_KEY, safeIndex)
      activeDisposer = registerPosition(ctx, POSITIONS[safeIndex])
      host.notify({ kind: 'info', message: `Placement Playground: ${POSITIONS[safeIndex].label}` })
    }

    ctx.registerMany([
      {
        id: 'palette-next',
        area: PALETTE_AREA,
        data: { id: `${ID}.next`, label: 'Placement Playground: Next', keywords: ['placement', 'move', 'next'], run: () => nav(1) }
      },
      {
        id: 'palette-previous',
        area: PALETTE_AREA,
        data: { id: `${ID}.previous`, label: 'Placement Playground: Previous', keywords: ['placement', 'move', 'previous'], run: () => nav(-1) }
      },
      {
        id: 'palette-reset',
        area: PALETTE_AREA,
        data: { id: `${ID}.reset`, label: 'Placement Playground: Reset', keywords: ['placement', 'reset'], run: () => switchTo(0) }
      },
      {
        id: 'palette-current',
        area: PALETTE_AREA,
        data: {
          id: `${ID}.current`,
          label: 'Placement Playground: Show Current Position',
          keywords: ['placement', 'current', 'where'],
          run: () => {
            const index = currentIndex.get()
            host.notify({ kind: 'info', message: `${index + 1}/${POSITIONS.length} · ${POSITIONS[index].label}` })
          }
        }
      }
    ])

    activeDisposer = registerPosition(ctx, POSITIONS[initial])
  }
}
