import {displayLevels} from '../../core/displayLevels.ts'
import * as React from 'react'
import type {
  IntentUnit, SessionJourney, SnapshotResponse, ToolActivity, UnitBranchRole,
} from '../../core/types.ts'
import type { FishboneNodeRole } from '../../core/fishbone.ts'
import { formatDuration } from '../../core/facts.ts'
import { catchUpHeadline } from '../../core/catchup.ts'
import { copyText, jumpDebugInfo, jumpToTarget } from '../runtime.ts'
import type { PluginPreferences, ProcessAlert } from '../../core/types.ts'

export type T = (key: string) => string

export function clock(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '--:--'
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function awayLabel(ms: number, t: T): string {
  const mins = Math.round(Math.max(0, ms) / 60_000)
  if (mins >= 60) return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}m`
  return `${Math.max(1, mins)}${t('catchup.minutes')}`
}

export function useToast(owner?:object): [string, (message: string) => void] {
  const [toast, setToast] = React.useState<{owner?:object;text:string}|null>(null)
  const active=React.useRef(owner)
  React.useLayoutEffect(()=>{active.current=owner;return ()=>{active.current=undefined}},[owner])
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const show = React.useCallback((message: string) => {
    if(active.current!==owner)return
    setToast({owner,text:message})
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(s=>s?.owner===owner?null:s), 2400)
  }, [owner])
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  return [toast&&toast.owner===owner?toast.text:'', show]
}

export function roleLabel(t: T, role: FishboneNodeRole | UnitBranchRole): string {
  switch (role) {
    case 'start': return t('start')
    case 'spine': return t('role.spine')
    case 'unclassified': return t('role.unclassified')
    case 'support': return t('role.support')
    case 'ruled_out': return t('role.ruled_out')
    case 'detour': return t('role.detour')
    case 'tangent': return t('role.tangent')
    case 'waypoint': return t('waypoint')
    case 'topic_reset': return t('newTopic')
    case 'goal': return t('goal.done')
    default: return String(role)
  }
}

export function roleClass(role: string): string { return `role-${role}` }

export function toolGlyph(category: ToolActivity['intentCategory']): string {
  switch (category) {
    case 'read': return '▤'
    case 'search': return '⌕'
    case 'edit': return '✎'
    case 'test': return '▦'
    case 'build': return '⚒'
    case 'command': return '›_'
    case 'web': return '◎'
    case 'subagent': return '⑂'
    case 'ask_user': return '?'
    default: return '·'
  }
}

export function TurnOutcome(journey: SessionJourney): { label: string; tone: 'ok' | 'warn' | 'critical' | 'idle'; live: boolean } {
  const st = journey.activeStatus
  const active = journey.turnActive === true
  if (st === 'waiting_user') return { label: '需要你确认', tone: 'critical', live: false }
  if (st === 'retrying') return { label: '模型连接异常，正在重试', tone: 'warn', live: true }
  if (st === 'waiting_tool') return { label: '正在等待工具', tone: 'normal' as any, live: true }
  if (st === 'waiting_background') return { label: '后台执行中，等待通知', tone: 'normal' as any, live: true }
  if (st === 'thinking') return { label: '正在处理', tone: 'normal' as any, live: true }
  if (st === 'completed') return { label: '本轮完成', tone: 'ok', live: false }
  if (st === 'aborted') return { label: '已中止', tone: 'warn', live: false }
  if (st === 'failed') return { label: '未完成', tone: 'critical', live: false }
  return { label: '空闲', tone: 'idle', live: false }
}

export function openOldest(unit: IntentUnit | undefined): ToolActivity | undefined {
  return unit?.tools?.filter((x) => x.endedAt === undefined).sort((a, b) => a.startedAt - b.startedAt)[0]
}

export function CopyPromptButton({ prompt, t, showToast }: { prompt: string; t: T; showToast: (s: string) => void }) {
  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = await copyText(prompt)
    showToast(ok ? t('copied') : t('copyFailed'))
  }
  return <button type="button" className="dsv-btn" onClick={onClick}>{t('copyPrompt')}</button>
}

export function CopyJourneyButton({ text, label, t, showToast }: { text: string; label: string; t: T; showToast: (s: string) => void }) {
  return <button type="button" className="dsv-btn is-quiet" onClick={async (e) => {
    e.stopPropagation()
    // Only a literal `true` from copyText counts as copied; false / rejection /
    // anything else must surface the failure toast instead of claiming success.
    let ok = false
    try { ok = (await copyText(text)) === true } catch { ok = false }
    showToast(ok ? t('copied') : t('copyFailed'))
  }}>{label}</button>
}

export function JumpButton({ sessionId, turn, step, seq, callId, quote, label, t, quiet = false, onResult }: { sessionId: string; turn: number; step?: number; seq?: number; callId?:string; quote?:string; label?: string; t: T; quiet?: boolean; onResult?: (ok: boolean) => void }) {
  const [busy, setBusy] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [debug, setDebug] = React.useState('')
  const owner=React.useRef<AbortController|null>(null)
  React.useLayoutEffect(()=>{
    setBusy(false);setFailed(false);setDebug('')
    return ()=>owner.current?.abort()
  },[sessionId,turn,seq,callId,quote])
  const fmt=(key:string)=>t(key).replace('{n}',String(turn))
  const jump=async(exact:boolean)=>{
    owner.current?.abort()
    const token=owner.current=new AbortController()
    setBusy(true);setFailed(false);setDebug('')
    const ok=await jumpToTarget(sessionId,{turn,step,seq,callId:exact?callId:undefined,quote:exact?quote:undefined},token.signal)
    if(token.signal.aborted)return
    setBusy(false);setFailed(!ok)
    if(!ok&&!exact)setDebug(jumpDebugInfo())
    onResult?.(ok)
  }
  return <span className="dsv-jumpwrap">
    <button type="button" className={`dsv-btn ${quiet ? 'is-quiet' : ''} ${failed ? 'is-jump-failed' : ''}`} disabled={busy} aria-busy={busy||undefined}
      onClick={e=>{e.stopPropagation();void jump(callId!==undefined||!!quote)}}
      title={callId||quote?label:fmt(failed?'p26.jump.retry':'p26.jump.target')}>
      {busy?t('p26.jump.start'):failed&&(callId||quote)?t('jump.call.retry'):failed?fmt('p26.jump.retry'):(label??t('jumpChat'))}
    </button>
    {failed&&(callId||quote)?<span className="dsv-jumpfail" role="status">{quote?t('jump.quote.missing'):t('jump.call.missing')}
      <button className="dsv-btn is-quiet" type="button" onClick={e=>{e.stopPropagation();void jump(false)}}>{fmt('jump.call.turn')}</button>
    </span>:failed?<span className="dsv-jumpfail" role="alert">{fmt('p26.jump.failed')}{debug?<span className="dsv-jumpdebug">（{debug}）</span>:null}</span>:null}
  </span>
}

export function LevelSelector({ level, onChange, t, textOnly = false }: { level: PluginPreferences['liveSummaryLevel']; onChange: (level: PluginPreferences['liveSummaryLevel']) => void; t: T; textOnly?: boolean }) {
  const levels=displayLevels
  const group = t(textOnly ? 'level.textGroup' : 'level.noCall')
  return <div className="dsv-levels" role="group" data-text-length={textOnly ? '' : undefined} aria-label={group} title={group}>
    <span className="dsv-levels-label">{textOnly ? t('level.textLabel') : t('level.label') + '：'}</span>
    {levels.map((lv) => <button key={lv} type="button" className={`dsv-level ${level === lv ? 'is-active' : ''}`} data-summary-level={lv} title={textOnly ? t(`level.textHint.${lv}`) : t(`level.hint.${lv}`) + ' · ' + t('level.noCall')} aria-pressed={level === lv} onClick={() => onChange(lv)}>{t(textOnly ? `level.textOption.${lv}` : `level.${lv}`)}</button>)}
  </div>
}

export function AlertRow({ alert, t, showToast }: { alert: ProcessAlert; t: T; showToast: (s: string) => void }) {
  return <div className={`dsv-alert sev-${alert.severity}`} role={alert.severity === 'critical' ? 'alert' : 'status'}>
    <span className="dsv-alert-msg">{alert.message}</span>
    {alert.correctionPrompt ? <CopyPromptButton prompt={alert.correctionPrompt} t={t} showToast={showToast} /> : null}
  </div>
}

export function CatchUpBanner({ snapshot, t, onAck, ackedSeq }: {
  snapshot: SnapshotResponse; t: T; onAck: () => void; ackedSeq?: number;
}) {
  const cu = snapshot.journey.catchUp
  if (!cu || ackedSeq === cu.toSeq) return null
  const hasAi = snapshot.journey.turns.some((turn) => turn.units.some((u) => !!u.ai))
  // P022: this numeric banner is only the conservative fallback for a missing
  // reading position or a state without a publishable brief. The default path
  // is ReturnBriefCard (compact current state + at most two sentences).
  return <div className="dsv-catchup" role="status" data-r12-catchup-fallback="1">
    <div style={{ flex: 1, minWidth: 0 }}>
      <span className="dsv-strong">{t('catchup.prefix')}</span>
      <span className="dsv-muted"> · {t('catchup.away')} {awayLabel(cu.awayMs, t)} · </span>
      <span>{catchUpHeadline(cu, hasAi)}</span>
    </div>
    <button type="button" className="dsv-btn is-quiet" aria-label={t('p26.catchup.ack')} onClick={onAck}>{t('p26.catchup.ack')}</button>
  </div>
}

export function EvidenceButton({ onClick, label, quiet = false }: { onClick: () => void; label: string; quiet?: boolean }) {
  return <button type="button" className={`dsv-btn ${quiet ? 'is-quiet' : ''}`} onClick={(e) => { e.stopPropagation(); onClick() }}>{label}</button>
}

export function timeRange(unit: IntentUnit): string {
  if (!unit.endedAt) return clock(unit.startedAt)
  return `${clock(unit.startedAt)}–${clock(unit.endedAt)}`
}
