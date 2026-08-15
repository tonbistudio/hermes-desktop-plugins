/**
 * Hermes Proxy — 代理管理可视化插件
 * ----------------------------------------------------------------
 * 管理独立运行的 mihomo 内核（复用 Clash Verge 的 verge-mihomo.exe，
 * 不依赖 Clash Verge GUI），为 Hermes 提供 API 翻墙代理。
 *
 * 功能：
 *   - 状态面板：内核运行状态 / 版本 / 模式 / 端口
 *   - 实时流量图：上传/下载速率曲线（canvas）
 *   - 节点管理：订阅分组展示、点击切换节点、延迟测试
 *   - 控制：启动 / 停止 / 更新订阅 / 模式切换
 *   - 快捷键 Ctrl+Alt+P 打开
 *
 * 数据源：mihomo external-controller（默认 127.0.0.1:9096）
 * 进程控制：插件后端 /api/plugins/hermes-proxy/
 */
import { cn, host, Switch, KEYBINDS_AREA, PALETTE_AREA, ROUTES_AREA } from '@hermes/plugin-sdk'
import { jsx, jsxs, Fragment } from 'react/jsx-runtime'
import { useEffect, useState, useCallback, useRef } from 'react'

let pluginCtx = null
let META = { ctrl_port: 9096, ctrl_secret: 'hermes-proxy', mixed_port: 7896 }
let CTRL_BASE = ''

const POLL_MS = 2000
const TRAFFIC_WINDOW = 60

/* ------------------------------------------------------------------ */
/* i18n                                                               */
/* ------------------------------------------------------------------ */

/* 警告：STR 字面量内禁止调用 tr()！模块加载执行到此处时 let T（第 87 行）
   尚未初始化（暂时性死区 TDZ），任何对 T 的访问都会抛
   "Cannot access 'T' before initialization" 导致整个插件加载失败。
   所有文案必须直接写死字符串（2026-08-16 已修复一次，勿回退）。 */

const STR = {
  zh: {
    running: '代理运行中', stopped: '代理已停止', kernel: '内核', port: '端口',
    localIp: '本机', proxyIp: '代理',
    start: '启动', stop: '停止', updateSub: '更新订阅', updating: '更新中…', testAll: '全测速',
    trafficLive: '实时流量', download: '下载', upload: '上传',
    speedNet: '网速与连通性', netMode: '网络模式', trafficStats: '流量统计',
    subInfo: '订阅信息', nodeGroups: '节点分组', smartRec: '智能推荐',
    dlSpeed: '下载速度', ulSpeed: '上传速度', baseLatency: '基础延迟',
    speedtestNode: '测速节点(按IP自动)', speedtest: '测速', testing: '…',
    aiApis: 'AI 大模型 API', blockedSites: '被墙网站', failed: '失败', reachable: '✅ 可达',
    modePortOnly: '仅代理端口', modePortDesc: '只开 7896 端口',
    modeSystem: '系统代理', modeSystemDesc: '浏览器走代理',
    modeTun: 'TUN 全局', modeTunDesc: '所有进程(需管理员)',
    tunWarn: '代理内核常驻运行，关闭 Hermes 不会断网；若内核异常退出，下次启动 Hermes 会自动关闭系统代理恢复网络。',
    today: '今日', total60: '累计(60天)', session: '本次会话',
    remaining: '剩余流量', reset: '重置', expiry: '到期',
    addSub: '添加订阅链接…', add: '添加', del: '删', switchSub: '切换订阅',
    nodes: '节点', testAllNodes: '全部测速', loading: '加载节点中…',
    notRunning: '代理未运行，点「启动」开始', other: '其他',
    recommend: '⚡ 智能推荐', applyRec: '切换到推荐', recNode: '🏆 推荐节点',
    recRunning: '实测中…', recHint: '逐个节点实测 opencode.ai + Google 连通性（约 1-2 分钟），完成后自动恢复原节点',
    score: '分', backendDown: '插件后端未连接：启动/停止/更新订阅不可用，重启 Hermes 后生效。内核若已在运行，下方节点与流量仍可查看。',
    hermesProxy: 'Hermes 走代理', envOn: '已开启：Hermes 请求经 {p} 端口（立即生效）',
    envOff: '关闭：Hermes 直连；切换立即生效', envNoBackend: '后端未连接',
    group: '分组'
  },
  en: {
    running: 'Proxy Running', stopped: 'Proxy Stopped', kernel: 'Core', port: 'Port',
    localIp: 'Local', proxyIp: 'Proxy',
    start: 'Start', stop: 'Stop', updateSub: 'Update Sub', updating: 'Updating…', testAll: 'Test All',
    trafficLive: 'Live Traffic', download: 'Down', upload: 'Up',
    speedNet: 'Speed & Connectivity', netMode: 'Network Mode', trafficStats: 'Traffic Stats',
    subInfo: 'Subscription', nodeGroups: 'Node Groups', smartRec: 'Smart Pick',
    dlSpeed: 'Download', ulSpeed: 'Upload', baseLatency: 'Latency',
    speedtestNode: 'Speedtest node (auto by IP)', speedtest: 'Test', testing: '…',
    aiApis: 'AI APIs', blockedSites: 'Blocked Sites', failed: 'Failed', reachable: '✅ OK',
    modePortOnly: 'Port only', modePortDesc: 'Expose 7896 only',
    modeSystem: 'System Proxy', modeSystemDesc: 'Browser via proxy',
    modeTun: 'TUN Mode', modeTunDesc: 'All processes (admin)',
    tunWarn: 'Core runs persistently — closing Hermes will not cut your network. If the core crashes, Hermes auto-disables the system proxy on next start.',
    today: 'Today', total60: 'Total (60d)', session: 'Session',
    remaining: 'Remaining', reset: 'Reset', expiry: 'Expires',
    addSub: 'Add subscription URL…', add: 'Add', del: 'Del', switchSub: 'Switch',
    nodes: 'nodes', testAllNodes: 'Test All', loading: 'Loading nodes…',
    notRunning: 'Proxy not running — click Start', other: 'Other',
    recommend: '⚡ Find Best Node', applyRec: 'Apply', recNode: '🏆 Recommended',
    recRunning: 'Testing…', recHint: 'Probing opencode.ai + Google per node (1-2 min). Original node restored when done.',
    score: 'pts', backendDown: 'Plugin backend not connected: Start/Stop/Update unavailable. Restart Hermes to enable. Nodes & traffic remain viewable if the core is running.',
    hermesProxy: 'Route Hermes via Proxy', envOn: 'ON: Hermes requests go through port {p} (immediate)',
    envOff: 'OFF: Hermes connects directly; flips take effect immediately', envNoBackend: 'Backend not connected',
    group: 'Group'
  }
}

let T = STR.zh
;(function detectLang() {
  let lang = ''
  try {
    if (typeof navigator !== 'undefined') lang = (navigator.language || '').toLowerCase()
  } catch (e) {}
  T = lang.startsWith('zh') ? STR.zh : STR.en
})()

function tr(key, params) {
  let s = T[key] != null ? T[key] : (STR.zh[key] || key)
  if (params) {
    for (const [k, v] of Object.entries(params)) s = s.replace('{' + k + '}', String(v))
  }
  return s
}

/* ------------------------------------------------------------------ */
/* 数据层                                                             */
/* ------------------------------------------------------------------ */

async function mihomo(path, opts = {}) {
  const res = await fetch(CTRL_BASE + path, {
    ...opts,
    headers: {
      'Authorization': 'Bearer ' + META.ctrl_secret,
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const ct = res.headers.get('content-type') || ''
  return ct.includes('json') ? res.json() : res.text()
}

async function backend(path, opts = {}) {
  if (!pluginCtx) throw new Error('plugin ctx 未就绪')
  return pluginCtx.rest(path, { timeoutMs: 120000, ...opts })
}

/* ------------------------------------------------------------------ */
/* 工具                                                               */
/* ------------------------------------------------------------------ */

function fmtSpeed(bps) {
  if (bps >= 1024 * 1024) return (bps / 1024 / 1024).toFixed(2) + ' MB/s'
  if (bps >= 1024) return (bps / 1024).toFixed(1) + ' KB/s'
  return bps.toFixed(0) + ' B/s'
}

function latClass(ms) {
  if (ms == null) return 'text-(--ui-text-quaternary)'
  if (ms < 150) return 'text-emerald-400'
  if (ms < 400) return 'text-amber-400'
  return 'text-rose-400'
}

/* ------------------------------------------------------------------ */
/* 流量图（canvas）                                                   */
/* ------------------------------------------------------------------ */

function TrafficChart({ points, down, up }) {
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)

  useEffect(() => {
    const cv = canvasRef.current
    const wrap = wrapRef.current
    if (!cv || !wrap) return
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const w = wrap.clientWidth
      const h = 72
      if (w === 0) return
      cv.width = w * dpr
      cv.height = h * dpr
      cv.style.width = w + 'px'
      cv.style.height = h + 'px'
      const ctx = cv.getContext('2d')
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, w, h)
      const cs = getComputedStyle(cv)
      const strokeSec = cs.getPropertyValue('--ui-stroke-secondary').trim() || 'rgba(128,128,128,.25)'
      ctx.strokeStyle = strokeSec
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      for (const f of [0.33, 0.66]) {
        ctx.beginPath()
        ctx.moveTo(0, h * f)
        ctx.lineTo(w, h * f)
        ctx.stroke()
      }
      ctx.setLineDash([])
      const max = Math.max(1, ...points.map((p) => p.down), ...points.map((p) => p.up))
      const line = (key, color, fill) => {
        ctx.beginPath()
        points.forEach((p, i) => {
          const x = (i / (TRAFFIC_WINDOW - 1)) * w
          const y = h - (p[key] / max) * (h - 6) - 3
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
        })
        ctx.strokeStyle = color
        ctx.lineWidth = 1.8
        ctx.stroke()
        if (fill && points.length > 1) {
          ctx.lineTo(w, h)
          ctx.lineTo(0, h)
          ctx.closePath()
          const g = ctx.createLinearGradient(0, 0, 0, h)
          g.addColorStop(0, color + '44')
          g.addColorStop(1, color + '00')
          ctx.fillStyle = g
          ctx.fill()
        }
      }
      line('up', 'var(--ui-accent)', false)
      line('down', '#38bdf8', true)
    }
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [points])

  return jsxs('div', {
    ref: wrapRef,
    className: 'relative w-full overflow-hidden rounded-lg border border-(--ui-stroke-secondary)',
    children: [
      jsx('canvas', { ref: canvasRef, className: 'block w-full' }),
      jsxs('div', {
        className: 'absolute top-1 left-2 flex gap-3 text-[0.625rem] text-(--ui-text-tertiary)',
        children: [
          jsx('span', { className: 'flex items-center gap-1', children: [jsx('span', { className: 'h-1.5 w-3 rounded-full bg-[#38bdf8]' }), tr('download') + ' ' + fmtSpeed(down)] }),
          jsx('span', { className: 'flex items-center gap-1', children: [jsx('span', { className: 'h-1.5 w-3 rounded-full bg-(--ui-accent)' }), tr('upload') + ' ' + fmtSpeed(up)] })
        ]
      })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 节点行                                                             */
/* ------------------------------------------------------------------ */

function NodeRow({ name, flag, lat, selected, onClick, onTest }) {
  return jsxs('div', {
    className: cn(
      'group flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs transition-colors',
      selected ? 'bg-(--ui-accent)/15 text-foreground' : 'text-(--ui-text-secondary) hover:bg-(--ui-stroke-secondary)/40'
    ),
    onClick,
    children: [
      jsx(FlagBadge, { code: flag }),
      jsx('span', { className: 'min-w-0 flex-1 truncate', children: name }),
      jsx('button', {
        className: 'shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] text-(--ui-text-tertiary) opacity-0 transition-opacity group-hover:opacity-100 hover:text-(--ui-accent)',
        onClick: (e) => { e.stopPropagation(); onTest() },
        children: '测速'
      }),
      jsx('span', {
        className: cn('shrink-0 font-mono text-[0.625rem]', latClass(lat)),
        children: lat != null ? lat + 'ms' : '—'
      })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 分组卡片                                                           */
/* ------------------------------------------------------------------ */

const FLAG_NAMES = {
  JP: '日本', SG: '新加坡', US: '美国', HK: '香港', TW: '台湾',
  KR: '韩国', GB: '英国', DE: '德国', FR: '法国', RU: '俄罗斯',
  CA: '加拿大', AU: '澳大利亚', TH: '泰国', VN: '越南', IN: '印度',
  PH: '菲律宾', MY: '马来西亚', ID: '印尼', TR: '土耳其', NL: '荷兰',
  AE: '阿联酋', BR: '巴西', IT: '意大利', ES: '西班牙', SA: '沙特'
}

const EN_NAMES = {
  JP: 'Japan', SG: 'Singapore', US: 'United States', HK: 'Hong Kong', TW: 'Taiwan',
  KR: 'South Korea', GB: 'United Kingdom', DE: 'Germany', FR: 'France', RU: 'Russia',
  CA: 'Canada', AU: 'Australia', TH: 'Thailand', VN: 'Vietnam', IN: 'India',
  PH: 'Philippines', MY: 'Malaysia', ID: 'Indonesia', TR: 'Turkey', NL: 'Netherlands',
  AE: 'UAE', BR: 'Brazil', IT: 'Italy', ES: 'Spain', SA: 'Saudi Arabia'
}

function countryName(code) {
  return (T === STR.zh ? FLAG_NAMES : EN_NAMES)[code] || tr('other')
}

const CODE_COLORS = {
  JP: 'bg-blue-600', SG: 'bg-red-600', US: 'bg-indigo-600', HK: 'bg-rose-600', TW: 'bg-sky-600',
  KR: 'bg-purple-600', GB: 'bg-slate-600', DE: 'bg-amber-600', FR: 'bg-blue-800', RU: 'bg-rose-700',
  CA: 'bg-red-700', AU: 'bg-orange-600', TH: 'bg-teal-600', VN: 'bg-yellow-600', IN: 'bg-orange-700',
  PH: 'bg-blue-700', MY: 'bg-indigo-700', ID: 'bg-emerald-600', TR: 'bg-red-800', NL: 'bg-orange-500',
  AE: 'bg-green-700', BR: 'bg-emerald-700', IT: 'bg-green-600', ES: 'bg-yellow-700', SA: 'bg-green-800'
}

function FlagBadge({ code }) {
  const c = code || 'ZZ'
  return jsx('span', {
    className: cn(
      'shrink-0 rounded px-1 py-px font-mono text-[0.5625rem] font-bold leading-tight text-white',
      CODE_COLORS[c] || 'bg-zinc-500'
    ),
    children: c
  })
}

const REGION_CODES = /^(JP|SG|US|HK|TW|KR|GB|DE|FR|RU|CA|AU|TH|VN|IN|MY|PH|ID|TR|NL|AE|BR)[\s|｜]*/i
const COUNTRY_WORDS = /^(日本|东京|大阪|新加坡|美国|圣何塞|洛杉矶|香港|台湾|韩国|英国|伦敦|德国|法兰克福|法国|俄罗斯|加拿大|澳大利亚|泰国|越南|印度|菲律宾|马来西亚|印尼|土耳其|荷兰|阿联酋|巴西|意大利|西班牙)/

function cleanNodeName(name) {
  let n = name.replace(/^[\u{1F1E6}-\u{1F1FF}]{2}/u, '').trim()
  n = n.replace(REGION_CODES, '').trim()
  n = n.replace(COUNTRY_WORDS, '').trim()
  return n
}

function GroupCard({ group, flags, expanded, onToggle, onSelect, onTestAll, busy }) {
  const g = group.p
  const nodes = group.nodes || []
  const now = g.now || ''
  // 按区域码分组（国家分区展示，组内不再重复国家名）
  const byFlag = {}
  nodes.forEach((n) => {
    const f = flags[n.name] || 'ZZ'
    if (!byFlag[f]) byFlag[f] = []
    byFlag[f].push(n)
  })
  return jsxs('div', {
    className: 'rounded-lg border border-(--ui-stroke-secondary) bg-(--ui-panel)',
    children: [
      jsxs('div', {
        className: 'flex cursor-pointer items-center gap-2 px-2.5 py-2',
        onClick: onToggle,
        children: [
          jsx('span', {
            className: cn('text-[0.625rem] transition-transform', expanded && 'rotate-90'),
            children: '▶'
          }),
          jsx('span', { className: 'min-w-0 flex-1 truncate text-xs font-medium', children: group.name }),
          jsx('span', { className: 'max-w-[40%] truncate rounded bg-(--ui-stroke-secondary)/50 px-1.5 py-0.5 text-[0.625rem] text-(--ui-text-secondary)', children: now }),
          jsx('span', { className: 'text-[0.625rem] text-(--ui-text-quaternary)', children: nodes.length + ' ' + tr('nodes') })
        ]
      }),
      expanded &&
        jsxs('div', {
          className: 'border-t border-(--ui-stroke-secondary) p-1.5',
          children: [
            jsxs('div', {
              className: 'mb-1 flex justify-end',
              children: [
                jsx('button', {
                  className: 'rounded px-2 py-0.5 text-[0.625rem] text-(--ui-text-tertiary) hover:text-(--ui-accent)',
                  onClick: (e) => { e.stopPropagation(); onTestAll() },
                  children: busy ? tr('testing') : tr('testAllNodes')
                })
              ]
            }),
            jsx('div', {
              className: 'flex max-h-72 flex-col gap-1 overflow-y-auto pr-0.5',
              children: Object.entries(byFlag).map(([code, list]) =>
                jsxs('div', {
                  className: 'flex flex-col gap-0.5',
                  children: [
                    jsxs('div', {
                      className: 'sticky top-0 z-10 flex items-center gap-1.5 rounded bg-(--ui-panel) px-1 py-0.5 text-[0.625rem] font-medium text-(--ui-text-secondary)',
                      children: [
                        jsx(FlagBadge, { code }),
                        jsx('span', { className: 'truncate', children: countryName(code) + ' (' + list.length + ')' })
                      ]
                    }),
                    list.map((n) =>
                      jsx(NodeRow, {
                        name: cleanNodeName(n.name),
                        flag: code,
                        lat: n.lat,
                        selected: n.name === now,
                        onClick: () => onSelect(n.name),
                        onTest: () => onTestAll(n.name)
                      }, n.name)
                    )
                  ]
                }, code)
              )
            })
          ]
        })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 统一折叠卡片                                                       */
/* ------------------------------------------------------------------ */

function CollapsibleCard({ title, right, expanded, onToggle, children }) {
  return jsxs('div', {
    className: 'rounded-lg border border-(--ui-stroke-secondary)',
    children: [
      jsxs('div', {
        className: 'flex cursor-pointer items-center gap-2 px-2.5 py-2',
        onClick: onToggle,
        children: [
          jsx('span', {
            className: cn('text-[0.625rem] text-(--ui-text-tertiary) transition-transform', expanded && 'rotate-90'),
            children: '▶'
          }),
          jsx('span', { className: 'min-w-0 flex-1 truncate text-[0.6875rem] font-medium text-(--ui-text-secondary)', children: title }),
          right
        ]
      }),
      expanded && jsx('div', { className: 'border-t border-(--ui-stroke-secondary) p-2', children })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 测速卡片（每项独立）                                               */
/* ------------------------------------------------------------------ */

function ProbeRow({ label, result, busy, onProbe, sub }) {
  const ok = result && result.ok
  const lat = ok ? result.latency_ms : null
  const speed = ok && result.speed_mbps != null ? result.speed_mbps : null
  return jsxs('div', {
    className: 'flex items-center gap-2 rounded-md border border-(--ui-stroke-secondary) px-2 py-1',
    children: [
      jsxs('span', { className: 'flex min-w-0 flex-1 flex-col', children: [
        jsx('span', { className: 'truncate text-[0.625rem] text-(--ui-text-secondary)', children: label }),
        sub && jsx('span', { className: 'truncate text-[0.5625rem] text-(--ui-text-quaternary)', children: sub })
      ] }),
      ok && jsx('span', {
        className: 'shrink-0 font-mono text-[0.625rem]',
        children: speed != null ? speed + ' Mbps' : (lat != null ? (lat < 300 ? '✅ ' : lat < 800 ? '⚠️ ' : '🐌 ') + lat + 'ms' : '✅ 可达')
      }),
      !ok && result && jsx('span', {
        className: 'shrink-0 max-w-[45%] truncate font-mono text-[0.5625rem] text-rose-400',
        title: String(result.error || ''),
        children: '❌ ' + String(result.error || tr('failed')).slice(0, 44)
      }),
      jsx('button', {
        className: 'shrink-0 rounded-md border border-(--ui-stroke-secondary) px-2 py-0.5 text-[0.625rem] transition-colors hover:border-(--ui-accent) hover:text-(--ui-accent) disabled:opacity-40',
        disabled: busy,
        onClick: onProbe,
        children: busy ? tr('testing') : tr('speedtest')
      })
    ]
  })
}

function SpeedTestCard({ results, busy, onProbe }) {
  const ai = [
    { key: 'opencode', label: 'opencode.ai', sub: 'OpenCode Go API' },
    { key: 'openai', label: 'api.openai.com', sub: 'OpenAI API' },
    { key: 'anthropic', label: 'api.anthropic.com', sub: 'Anthropic API' }
  ]
  const sites = [
    { key: 'google', label: 'Google' },
    { key: 'github', label: 'GitHub' },
    { key: 'youtube', label: 'YouTube' },
    { key: 'x', label: 'X / Twitter' }
  ]
  return jsxs('div', {
    className: 'flex flex-col gap-1',
    children: [
      jsx(ProbeRow, { label: tr('dlSpeed'), sub: (results.download && results.download.server) || 'Speedtest 节点(按IP自动选)', result: results.download, busy: busy === 'download', onProbe: () => onProbe('download') }),
      jsx(ProbeRow, { label: tr('ulSpeed'), sub: (results.upload && results.upload.server) || 'Speedtest 节点(按IP自动选)', result: results.upload, busy: busy === 'upload', onProbe: () => onProbe('upload') }),
      jsx(ProbeRow, { label: tr('baseLatency'), sub: 'gstatic 204', result: results.latency, busy: busy === 'latency', onProbe: () => onProbe('latency') }),
      jsx('div', { className: 'mb-0.5 mt-1 text-[0.625rem] text-(--ui-text-quaternary)', children: tr('aiApis') }),
      ...ai.map((x) => jsx(ProbeRow, { label: x.label, sub: x.sub, result: results[x.key], busy: busy === x.key, onProbe: () => onProbe(x.key) }, x.key)),
      jsx('div', { className: 'mb-0.5 mt-1 text-[0.625rem] text-(--ui-text-quaternary)', children: tr('blockedSites') }),
      ...sites.map((x) => jsx(ProbeRow, { label: x.label, result: results[x.key], busy: busy === x.key, onProbe: () => onProbe(x.key) }, x.key))
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 网络模式卡片                                                       */
/* ------------------------------------------------------------------ */

function NetModeCard({ mode, busy, onChange }) {
  const modes = [
    { id: 'proxy', label: tr('modePortOnly'), desc: tr('modePortDesc') },
    { id: 'system', label: tr('modeSystem'), desc: tr('modeSystemDesc') },
    { id: 'tun', label: tr('modeTun'), desc: tr('modeTunDesc') }
  ]
  return jsxs('div', {
    className: 'rounded-lg border border-(--ui-stroke-secondary) p-2',
    children: [
      jsx('div', { className: 'mb-1.5 text-[0.6875rem] font-medium text-(--ui-text-secondary)', children: '网络模式' }),
      jsx('div', { className: 'flex flex-col gap-1', children: modes.map((m) =>
        jsxs('button', {
          className: cn(
            'flex items-center justify-between rounded-md border px-2 py-1.5 text-left transition-colors disabled:opacity-40',
            mode === m.id ? 'border-(--ui-accent) bg-(--ui-accent)/10' : 'border-(--ui-stroke-secondary) hover:border-(--ui-stroke-secondary)/60'
          ),
          disabled: busy,
          onClick: () => onChange(m.id),
          children: [
            jsxs('div', { children: [
              jsx('div', { className: 'text-[0.625rem] font-medium', children: m.label }),
              jsx('div', { className: 'text-[0.5625rem] text-(--ui-text-tertiary)', children: m.desc })
            ] }),
            jsx('span', { className: cn('h-2 w-2 rounded-full', mode === m.id ? 'bg-(--ui-accent)' : 'bg-(--ui-text-quaternary)') })
          ]
        }, m.id)
      ) }),
      mode === 'system' && jsx('div', {
        className: 'mt-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[0.5625rem] leading-relaxed text-amber-400',
        children: tr('tunWarn')
      })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 流量统计卡片                                                       */
/* ------------------------------------------------------------------ */

function fmtBytes(b) {
  if (b >= 1024 * 1024 * 1024) return (b / 1024 / 1024 / 1024).toFixed(2) + ' GB'
  if (b >= 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + ' MB'
  if (b >= 1024) return (b / 1024).toFixed(1) + ' KB'
  return b + ' B'
}

function TrafficCard({ data }) {
  const d = data || {}
  const rows = [
    { label: tr('today'), v: d.today },
    { label: tr('total60'), v: d.total },
    { label: tr('session'), v: d.session }
  ]
  return jsxs('div', {
    className: 'rounded-lg border border-(--ui-stroke-secondary) p-2',
    children: [
      jsx('div', { className: 'mb-1.5 text-[0.6875rem] font-medium text-(--ui-text-secondary)', children: '流量统计' }),
      jsx('div', { className: 'flex flex-col gap-1', children: rows.map((r) =>
        jsxs('div', {
          className: 'flex items-center justify-between rounded-md bg-(--ui-stroke-secondary)/25 px-2 py-1 text-[0.625rem]',
          children: [
            jsx('span', { className: 'text-(--ui-text-tertiary)', children: r.label }),
            jsxs('span', { className: 'font-mono', children: [
              jsx('span', { className: 'text-sky-400', children: '↓ ' + fmtBytes((r.v || {}).down || 0) }),
              jsx('span', { className: 'ml-2 text-(--ui-accent)', children: '↑ ' + fmtBytes((r.v || {}).up || 0) })
            ] })
          ]
        }, r.label)
      ) })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 订阅信息卡片                                                       */
/* ------------------------------------------------------------------ */

function SubCard({ data, busy, onSwitch, onAdd, onRemove }) {
  const [adding, setAdding] = useState('')
  const info = (data && data.info) || {}
  const list = (data && data.list) || []
  const active = (data && data.active) || ''
  return jsxs('div', {
    className: 'rounded-lg border border-(--ui-stroke-secondary) p-2',
    children: [
      jsx('div', { className: 'mb-1.5 text-[0.6875rem] font-medium text-(--ui-text-secondary)', children: '订阅' }),
      /* 流量信息 */
      jsxs('div', {
        className: 'grid grid-cols-3 gap-1',
        children: [
          jsxs('div', { className: 'rounded-md bg-(--ui-stroke-secondary)/30 px-2 py-1.5 text-center', children: [
            jsx('div', { className: 'text-[0.5625rem] text-(--ui-text-tertiary)', children: tr('remaining') }),
            jsx('div', { className: 'font-mono text-[0.6875rem] font-semibold', children: info.remaining || '—' })
          ] }),
          jsxs('div', { className: 'rounded-md bg-(--ui-stroke-secondary)/30 px-2 py-1.5 text-center', children: [
            jsx('div', { className: 'text-[0.5625rem] text-(--ui-text-tertiary)', children: tr('reset') }),
            jsx('div', { className: 'text-[0.6875rem] font-medium', children: info.reset || '—' })
          ] }),
          jsxs('div', { className: 'rounded-md bg-(--ui-stroke-secondary)/30 px-2 py-1.5 text-center', children: [
            jsx('div', { className: 'text-[0.5625rem] text-(--ui-text-tertiary)', children: tr('expiry') }),
            jsx('div', { className: 'text-[0.6875rem] font-medium', children: info.expiry || '—' })
          ] })
        ]
      }),
      /* 订阅切换 */
      jsxs('div', { className: 'mt-1.5 flex items-center gap-1.5', children: [
        jsx('select', {
          className: 'min-w-0 flex-1 rounded-md border border-(--ui-stroke-secondary) bg-transparent px-1.5 py-1 text-[0.625rem] outline-none',
          value: active,
          disabled: busy,
          onChange: (e) => onSwitch(e.target.value),
          children: list.map((u) => jsx('option', { value: u, children: u.slice(0, 48) + (u.length > 48 ? '…' : '') }, u))
        }),
        jsx('button', {
          className: 'shrink-0 rounded-md border border-(--ui-stroke-secondary) px-1.5 py-1 text-[0.625rem] hover:border-rose-400 hover:text-rose-400 disabled:opacity-40',
          disabled: busy || list.length <= 1,
          onClick: () => onRemove(active),
          children: tr('del')
        })
      ] }),
      jsxs('div', { className: 'mt-1 flex items-center gap-1.5', children: [
        jsx('input', {
          className: 'min-w-0 flex-1 rounded-md border border-(--ui-stroke-secondary) bg-transparent px-1.5 py-1 text-[0.625rem] outline-none',
          placeholder: tr('addSub'),
          value: adding,
          onChange: (e) => setAdding(e.target.value)
        }),
        jsx('button', {
          className: 'shrink-0 rounded-md border border-(--ui-stroke-secondary) px-1.5 py-1 text-[0.625rem] hover:border-(--ui-accent) hover:text-(--ui-accent) disabled:opacity-40',
          disabled: busy || !adding.trim(),
          onClick: () => { onAdd(adding.trim()); setAdding('') },
          children: tr('add')
        })
      ] })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 智能推荐卡片                                                       */
/* ------------------------------------------------------------------ */

function RecommendCard({ data, busy, onRun, onApply }) {
  const rec = (data && data.recommended) || null
  const results = (data && data.results) || []
  const top = results.slice(0, 6)
  return jsxs('div', {
    className: 'flex flex-col gap-1',
    children: [
      jsxs('div', {
        className: 'flex items-center gap-1.5',
        children: [
          jsx('button', {
            className: 'flex-1 rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.6875rem] font-medium transition-colors hover:border-(--ui-accent) hover:text-(--ui-accent) disabled:opacity-40',
            disabled: busy,
            onClick: onRun,
            children: busy ? tr('recRunning') + ' ' + (results.length || 0) + '/' + ((data && data.count) || '?') : tr('recommend')
          }),
          rec && jsx('button', {
            className: 'rounded-md bg-(--ui-accent) px-2 py-1.5 text-[0.6875rem] font-medium text-foreground transition-opacity hover:opacity-85 disabled:opacity-40',
            disabled: busy,
            onClick: onApply,
            children: tr('applyRec')
          })
        ]
      }),
      rec && jsxs('div', {
        className: 'mt-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5',
        children: [
          jsx('div', { className: 'text-[0.5625rem] text-emerald-400', children: tr('recNode') }),
          jsx('div', { className: 'mt-0.5 truncate text-[0.6875rem] font-medium', children: rec })
        ]
      }),
      top.length > 0 && jsx('div', {
        className: 'mt-0.5 flex flex-col gap-0.5',
        children: top.map((r, i) =>
          jsxs('div', {
            className: 'flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[0.625rem]',
            children: [
              jsx('span', { className: 'w-4 shrink-0 text-center font-mono text-[0.5625rem] text-(--ui-text-quaternary)', children: i + 1 }),
              jsx('span', { className: 'min-w-0 flex-1 truncate text-(--ui-text-secondary)', children: r.name }),
              jsx('span', { className: cn('shrink-0 font-mono', r.ai_status === 200 ? 'text-emerald-400' : 'text-rose-400'), children: 'AI ' + (r.ai_status === 200 ? (r.ai_ms != null ? r.ai_ms + 'ms' : '✓') : '✗') }),
              jsx('span', { className: cn('shrink-0 font-mono', r.google_status === 204 ? 'text-emerald-400' : 'text-rose-400'), children: 'G ' + (r.google_status === 204 ? (r.google_ms != null ? r.google_ms + 'ms' : '✓') : '✗') }),
              jsx('span', { className: 'shrink-0 font-mono text-(--ui-text-tertiary)', children: r.score + ' ' + tr('score') })
            ]
          }, r.name + i)
        )
      }),
      busy && jsx('div', {
        className: 'mt-1 text-center text-[0.5625rem] text-(--ui-text-quaternary)',
        children: tr('recHint')
      })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 主面板                                                             */
/* ------------------------------------------------------------------ */

function ProxyPane() {
  const [running, setRunning] = useState(false)
  const [version, setVersion] = useState('')
  const [mode, setMode] = useState('rule')
  const [error, setError] = useState('')
  const [backendOk, setBackendOk] = useState(false)
  const [envOn, setEnvOn] = useState(false)
  const [envBusy, setEnvBusy] = useState(false)
  const [groups, setGroups] = useState([])
  const [expanded, setExpanded] = useState({})
  const [busy, setBusy] = useState('')
  const [traffic, setTraffic] = useState({ down: 0, up: 0 })
  const trafficRef = useRef({ last: null, points: [] })
  const [points, setPoints] = useState([])
  /* 新增功能状态 */
  const [ipInfo, setIpInfo] = useState(null)
  const [netMode, setNetMode] = useState('proxy')
  const [netBusy, setNetBusy] = useState(false)
  const [trafficStats, setTrafficStats] = useState(null)
  const [subInfo, setSubInfo] = useState(null)
  const [subBusy, setSubBusy] = useState(false)
  /* 独立测速与折叠 */
  const [probeResults, setProbeResults] = useState({})
  const [probeBusy, setProbeBusy] = useState('')
  const [collapsed, setCollapsed] = useState({})
  const [flags, setFlags] = useState({})
  /* 智能推荐 */
  const [recommendData, setRecommendData] = useState(null)
  const [recommendBusy, setRecommendBusy] = useState(false)

  /* 初始化：拿 meta → 后端可用性 + 代理开关初始状态 */
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const meta = await backend('/meta')
        if (!alive) return
        META = { ...META, ...meta }
        CTRL_BASE = `http://127.0.0.1:${META.ctrl_port}`
        setBackendOk(true)
        try {
          const env = await backend('/env')
          if (env && env.https_proxy) {
            setEnvOn(env.https_proxy.includes('127.0.0.1:' + META.mixed_port))
          }
        } catch (e) { /* 开关读不到不阻塞面板 */ }
      } catch (e) {
        // 后端不可达：面板降级为只读（内核在跑则节点/流量仍可用），不弹错误
        if (alive) setBackendOk(false)
      }
    })()
    return () => { alive = false }
  }, [])

  /* 辅助数据轮询：IP / 网络模式 / 流量统计 / 订阅信息 */
  const pollAux = useCallback(async () => {
    if (!backendOk) return
    const fetchOne = async (path, setter) => {
      try { setter(await backend('/' + path)) } catch (e) { /* 静默 */ }
    }
    fetchOne('ipinfo', setIpInfo)
    fetchOne('netmode', (d) => { if (d && d.mode) setNetMode(d.mode) })
    fetchOne('traffic', setTrafficStats)
    fetchOne('subinfo', setSubInfo)
  }, [backendOk])

  useEffect(() => {
    if (!backendOk) return
    pollAux()
    const t = setInterval(pollAux, 30000)
    return () => clearInterval(t)
  }, [backendOk, pollAux])

  const poll = useCallback(async () => {
    if (!CTRL_BASE) return
    try {
      const [ver, cfg, conn] = await Promise.all([
        mihomo('/version'),
        mihomo('/configs'),
        mihomo('/connections')
      ])
      setRunning(true)
      setVersion(ver.version || '')
      setMode(cfg.mode || 'rule')

      // 流量速率 = 累计字节差分
      const nowT = Date.now()
      const tr = trafficRef.current
      if (tr.last) {
        const dt = (nowT - tr.last.t) / 1000
        if (dt > 0) {
          const down = Math.max(0, (conn.downloadTotal - tr.last.d) / dt)
          const up = Math.max(0, (conn.uploadTotal - tr.last.u) / dt)
          tr.points.push({ down, up })
          if (tr.points.length > TRAFFIC_WINDOW) tr.points.shift()
          setPoints([...tr.points])
          setTraffic({ down, up })
        }
      }
      tr.last = { t: nowT, d: conn.downloadTotal || 0, u: conn.uploadTotal || 0 }
      setError('')
    } catch (e) {
      setRunning(false)
    }
  }, [])

  const pollGroups = useCallback(async () => {
    if (!CTRL_BASE) return
    try {
      const d = await mihomo('/proxies')
      const ps = d.proxies || {}
      const list = Object.entries(ps)
        .filter(([, p]) => p.type === 'Selector')
        .map(([name, p]) => {
          const all = p.all || []
          const latMap = (p.history || []).reduce((acc, h) => { acc[h.proxy] = h.delay; return acc }, {})
          return {
            name,
            p,
            nodes: all.map((n) => ({ name: n, lat: latMap[n] != null ? latMap[n] : null }))
          }
        })
      setGroups(list)
      setExpanded((prev) => {
        const next = { ...prev }
        list.forEach((g) => { if (next[g.name] === undefined) next[g.name] = g.name.includes('节点选择') })
        return next
      })
    } catch (e) { /* 内核未跑时忽略 */ }
    // 国旗映射独立于内核状态（解析 config.yaml，不依赖 mihomo）
    try {
      const f = await backend('/nodeflags')
      if (f && f.flags) setFlags(f.flags)
    } catch (e) { /* 静默 */ }
  }, [backendOk])

  useEffect(() => {
    const t = setInterval(poll, POLL_MS)
    const t2 = setInterval(pollGroups, 8000)
    poll()
    pollGroups()
    return () => { clearInterval(t); clearInterval(t2) }
  }, [poll, pollGroups])

  const doAction = async (action, label) => {
    setBusy(label)
    setError('')
    try {
      const r = await backend('/' + action)
      if (r && r.error) setError(r.error)
    } catch (e) {
      setError(String(e && e.message ? e.message : e))
    } finally {
      setBusy('')
      setTimeout(() => { poll(); pollGroups() }, 500)
    }
  }

  const probeOne = async (target) => {
    setProbeBusy(target)
    try {
      const r = await backend('/probe?target=' + encodeURIComponent(target))
      setProbeResults((prev) => ({ ...prev, [target]: r }))
    } catch (e) {
      setProbeResults((prev) => ({ ...prev, [target]: { ok: false, error: String(e && e.message ? e.message : e) } }))
    } finally {
      setProbeBusy('')
    }
  }

  const changeNetMode = async (m) => {
    setNetBusy(true)
    setError('')
    try {
      const r = await backend('/netmode?mode=' + encodeURIComponent(m))
      if (r && r.mode) setNetMode(r.mode)
      if (r && r.note) setError(r.note)
    } catch (e) {
      setError('模式切换失败')
    } finally {
      setNetBusy(false)
    }
  }

  const subAction = async (action, url) => {
    setSubBusy(true)
    setError('')
    try {
      const r = await backend('/subinfo?action=' + encodeURIComponent(action) + '&url=' + encodeURIComponent(url))
      if (r && r.error) setError(r.error)
      pollAux()
      setTimeout(() => { poll(); pollGroups() }, 800)
    } catch (e) {
      setError('订阅操作失败')
    } finally {
      setSubBusy(false)
    }
  }

  const runRecommend = async () => {
    setRecommendBusy(true)
    setRecommendData(null)
    setError('')
    try {
      const r = await backend('/recommend?limit=40')
      setRecommendData(r)
      if (r && r.error) setError(r.error)
    } catch (e) {
      setError('推荐失败: ' + String(e && e.message ? e.message : e))
    } finally {
      setRecommendBusy(false)
      setTimeout(() => { poll(); pollGroups() }, 500)
    }
  }

  const applyRecommend = async () => {
    if (!recommendData || !recommendData.recommended) return
    try {
      await selectNode(recommendData.group || '🚀 节点选择', recommendData.recommended)
    } catch (e) { setError('切换失败') }
  }

  const switchMode = async (m) => {
    try {
      await mihomo('/configs', { method: 'PATCH', body: JSON.stringify({ mode: m }) })
      setMode(m)
    } catch (e) { setError('切换模式失败') }
  }

  const selectNode = async (groupName, nodeName) => {
    try {
      await mihomo('/proxies/' + encodeURIComponent(groupName), {
        method: 'PUT',
        body: JSON.stringify({ name: nodeName })
      })
      pollGroups()
    } catch (e) { setError('切换节点失败') }
  }

  const testNode = async (nodeName) => {
    try {
      const d = await mihomo('/proxies/' + encodeURIComponent(nodeName) + '/delay?timeout=4000&url=http://www.gstatic.com/generate_204')
      const delay = d.delay
      setGroups((gs) => gs.map((g) => ({
        ...g,
        nodes: g.nodes.map((n) => (n.name === nodeName ? { ...n, lat: delay } : n))
      })))
    } catch (e) {
      setGroups((gs) => gs.map((g) => ({
        ...g,
        nodes: g.nodes.map((n) => (n.name === nodeName ? { ...n, lat: null } : n))
      })))
    }
  }

  const testAllInGroup = async (groupName) => {
    setBusy(groupName)
    try {
      const g = groups.find((x) => x.name === groupName)
      if (!g) return
      for (const n of g.nodes.slice(0, 40)) {
        await testNode(n.name)
        await new Promise((r) => setTimeout(r, 200))
      }
    } finally { setBusy('') }
  }

  const modes = ['rule', 'global', 'direct']

  return jsxs('div', {
    className: 'flex flex-col gap-2.5 p-3 text-xs',
    children: [
      /* ── 状态卡 ── */
      jsxs('div', {
        className: 'flex items-center gap-3 rounded-lg border border-(--ui-stroke-secondary) px-3 py-2.5',
        children: [
          jsx('span', {
            className: cn('h-2.5 w-2.5 shrink-0 rounded-full', running ? 'bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400/60' : 'bg-rose-500 shadow-[0_0_8px] shadow-rose-500/60')
          }),
          jsxs('div', { className: 'min-w-0 flex-1', children: [
            jsx('div', { className: 'text-[0.8125rem] font-semibold', children: running ? tr('running') : tr('stopped') }),
            jsx('div', { className: 'truncate text-[0.625rem] text-(--ui-text-tertiary)', children: (version ? tr('kernel') + ' ' + version + ' · ' : '') + tr('port') + ' ' + META.mixed_port }),
            ipInfo && jsx('div', {
              className: 'mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[0.7rem]',
              children: [
                jsx('span', { className: 'text-(--ui-text-tertiary)', children: tr('localIp') }),
                jsx('span', { className: 'font-semibold text-(--ui-text-secondary)', children: ipInfo.direct_ip || '—' }),
                jsx('span', { className: 'text-(--ui-text-quaternary)', children: '→' }),
                jsx('span', { className: 'text-(--ui-text-tertiary)', children: tr('proxyIp') }),
                jsx('span', { className: 'font-bold text-sky-400', children: ipInfo.proxy_ip || '—' }),
                ipInfo.geo && ipInfo.geo.country && jsx('span', {
                  className: 'rounded bg-(--ui-stroke-secondary)/40 px-1 py-px text-[0.5625rem] text-(--ui-text-secondary)',
                  children: (ipInfo.geo.country || '') + (ipInfo.geo.region ? ' ' + ipInfo.geo.region : '')
                })
              ]
            })
          ] }),
          jsxs('div', {
            className: 'flex gap-1',
            children: modes.map((m) =>
              jsx('button', {
                className: cn(
                  'rounded-md px-2 py-0.5 text-[0.625rem] transition-colors',
                  mode === m ? 'bg-(--ui-accent) text-foreground' : 'text-(--ui-text-tertiary) hover:text-foreground'
                ),
                onClick: () => switchMode(m),
                children: m
              }, m)
            )
          })
        ]
      }),

      /* ── 控制按钮 ── */
      jsxs('div', {
        className: 'grid grid-cols-4 gap-1.5',
        children: [
          jsx('button', {
            className: 'rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.6875rem] font-medium transition-colors hover:border-(--ui-accent) hover:text-(--ui-accent) disabled:opacity-40',
            disabled: !!busy || running || !backendOk,
            onClick: () => doAction('start', '启动'),
            children: tr('start')
          }),
          jsx('button', {
            className: 'rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.6875rem] font-medium transition-colors hover:border-rose-400 hover:text-rose-400 disabled:opacity-40',
            disabled: !!busy || !running || !backendOk,
            onClick: () => doAction('stop', '停止'),
            children: tr('stop')
          }),
          jsx('button', {
            className: 'rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.6875rem] font-medium transition-colors hover:border-(--ui-accent) hover:text-(--ui-accent) disabled:opacity-40',
            disabled: !!busy || !backendOk,
            onClick: () => doAction('refresh', '更新订阅'),
            children: busy === '更新订阅' ? tr('updating') : tr('updateSub')
          }),
          jsx('button', {
            className: 'rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.6875rem] font-medium transition-colors hover:border-(--ui-accent) hover:text-(--ui-accent) disabled:opacity-40',
            disabled: !!busy || !running,
            onClick: () => { setExpanded(Object.fromEntries(groups.map((g) => [g.name, true]))); groups.forEach((g) => testAllInGroup(g.name)) },
            children: tr('testAll')
          })
        ]
      }),

      /* ── 错误/降级提示 ── */
      !backendOk
        ? jsx('div', {
            className: 'rounded-md border border-(--ui-stroke-secondary) px-2.5 py-1.5 text-[0.625rem] text-(--ui-text-tertiary)',
            children: tr('backendDown')
          })
        : error && jsx('div', {
            className: 'rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[0.625rem] text-rose-400',
            children: error
          }),

      /* ── 流量图 ── */
      jsx(CollapsibleCard, {
        title: tr('trafficLive'),
        expanded: !collapsed.trafficChart,
        onToggle: () => setCollapsed((p) => ({ ...p, trafficChart: !p.trafficChart })),
        children: jsx(TrafficChart, { points, down: traffic.down, up: traffic.up })
      }),

      /* ── 测速（每项独立） ── */
      backendOk && jsx(CollapsibleCard, {
        title: tr('speedNet'),
        expanded: !collapsed.speed,
        onToggle: () => setCollapsed((p) => ({ ...p, speed: !p.speed })),
        children: jsx(SpeedTestCard, { results: probeResults, busy: probeBusy, onProbe: probeOne })
      }),

      /* ── 网络模式 ── */
      backendOk && jsx(CollapsibleCard, {
        title: tr('netMode'),
        expanded: !collapsed.netmode,
        onToggle: () => setCollapsed((p) => ({ ...p, netmode: !p.netmode })),
        children: jsx(NetModeCard, { mode: netMode, busy: netBusy, onChange: changeNetMode })
      }),

      /* ── 流量统计 ── */
      backendOk && jsx(CollapsibleCard, {
        title: tr('trafficStats'),
        expanded: !collapsed.traffic,
        onToggle: () => setCollapsed((p) => ({ ...p, traffic: !p.traffic })),
        children: jsx(TrafficCard, { data: trafficStats })
      }),

      /* ── 订阅信息 ── */
      backendOk && jsx(CollapsibleCard, {
        title: tr('subInfo'),
        expanded: !collapsed.sub,
        onToggle: () => setCollapsed((p) => ({ ...p, sub: !p.sub })),
        children: jsx(SubCard, {
          data: subInfo,
          busy: subBusy,
          onSwitch: (u) => subAction('switch', u),
          onAdd: (u) => subAction('add', u),
          onRemove: (u) => subAction('remove', u)
        })
      }),

      /* ── 智能推荐 ── */
      backendOk && jsx(CollapsibleCard, {
        title: tr('smartRec'),
        expanded: !collapsed.recommend,
        onToggle: () => setCollapsed((p) => ({ ...p, recommend: !p.recommend })),
        children: jsx(RecommendCard, {
          data: recommendData,
          busy: recommendBusy,
          onRun: runRecommend,
          onApply: applyRecommend
        })
      }),

      /* ── 分组列表 ── */
      jsx(CollapsibleCard, {
        title: tr('nodeGroups'),
        expanded: !collapsed.groups,
        onToggle: () => setCollapsed((p) => ({ ...p, groups: !p.groups })),
        children: groups.length === 0
          ? jsx('div', {
              className: 'rounded-lg border border-dashed border-(--ui-stroke-secondary) px-3 py-4 text-center text-[0.625rem] text-(--ui-text-quaternary)',
              children: running ? tr('loading') : tr('notRunning')
            })
          : jsx('div', {
              className: 'flex flex-col gap-1.5',
              children: groups.map((g) =>
                jsx(GroupCard, {
                  group: g,
                  flags,
                  expanded: !!expanded[g.name],
                  onToggle: () => setExpanded((p) => ({ ...p, [g.name]: !p[g.name] })),
                  onSelect: (n) => selectNode(g.name, n),
                  onTestAll: (single) => single ? testNode(single) : testAllInGroup(g.name),
                  busy: busy === g.name
                }, g.name)
              )
            })
      }),

      /* ── Hermes 走代理开关 ── */
      jsxs('div', {
        className: 'flex items-center justify-between gap-2 rounded-lg border border-(--ui-stroke-secondary) px-2.5 py-2',
        children: [
          jsxs('div', { className: 'min-w-0', children: [
            jsx('div', { className: 'text-[0.6875rem] font-medium text-(--ui-text-secondary)', children: tr('hermesProxy') }),
            jsx('div', {
              className: 'mt-0.5 text-[0.625rem] leading-relaxed text-(--ui-text-tertiary)',
              children: envOn
                ? tr('envOn', { p: META.mixed_port })
                : (backendOk ? '关闭：Hermes 直连；开启后立即生效' : '后端未连接，开关不可用')
            })
          ] }),
          jsx(Switch, {
            size: 'xs',
            checked: envOn,
            disabled: !backendOk || envBusy,
            onCheckedChange: async (v) => {
              setEnvBusy(true)
              setError('')
              try {
                const r = await backend('/env?value=' + encodeURIComponent(v ? 'http://127.0.0.1:' + META.mixed_port : ''))
                if (r && r.ok) setEnvOn(v)
                else if (r && r.error) setError(r.error)
              } catch (e) { /* 静默：开关保持原状态 */ }
              setEnvBusy(false)
            }
          })
        ]
      })
    ]
  })
}

/* ------------------------------------------------------------------ */
/* 插件注册                                                           */
/* ------------------------------------------------------------------ */

export default {
  id: 'hermes-proxy',
  name: 'Hermes Proxy',
  register(ctx) {
    pluginCtx = ctx
    ctx.register({
      id: 'hermes-proxy-pane',
      area: 'panes',
      title: 'Hermes Proxy',
      data: { placement: 'right', width: '360px' },
      render: () => jsx(ProxyPane, {})
    })
    ctx.register({
      id: 'hermes-proxy-page',
      area: ROUTES_AREA,
      data: { path: '/hermes-proxy' },
      render: () => jsx(ProxyPane, {})
    })
    ctx.register({
      id: 'hermes-proxy-keybind',
      area: KEYBINDS_AREA,
      data: {
        id: 'hermes-proxy.open',
        category: 'view',
        defaults: ['mod+alt+p'],
        label: 'Hermes Proxy: Open',
        run: () => host.navigate('/hermes-proxy')
      }
    })
    ctx.register({
      id: 'hermes-proxy-palette',
      area: PALETTE_AREA,
      data: {
        id: 'hermes-proxy.open',
        action: 'hermes-proxy.open',
        label: 'Hermes Proxy: Open',
        keywords: ['proxy', '代理', '翻墙', '节点'],
        run: () => host.navigate('/hermes-proxy')
      }
    })
  }
}
