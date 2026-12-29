import * as React from 'react'
import { activeFocusView } from '../../core/liveView.ts'
import { useNow, useSnapshot } from '../hooks.ts'
import { openProcessPanel } from '../runtime.ts'
import { type T } from './parts.tsx'

function shortLabel(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text
}

export function StatusCapsule({ sessionId, t }: { sessionId: string; t: T }) {
  const snap = useSnapshot(sessionId, false, 2200)
  const nowTick = useNow(1000)
  const data = snap.data?.journey.sessionId===sessionId?snap.data:null
  const journey = data?.journey
  const factsOnly = data?.preferences.factsOnly === true
  const now = data ? data.serverNow + Math.max(0, nowTick - snap.receivedAt) : nowTick
  let label = t('capsule.idle')
  let tone: 'normal' | 'warn' | 'critical' | 'ok' | 'idle' = 'idle'
  let time: string | undefined
  let live = false
  let tip = t('tab.guide')
  if (journey && journey.turns.length > 0) {
    const turn = journey.turns[journey.turns.length - 1]
    const unit = journey.activeUnitId ? turn.units.find((u) => u.unitId === journey.activeUnitId) : undefined
    const displayUnit = unit ?? turn.units[turn.units.length - 1]
    const paused = data?.preferences.paused === true
    const focus = activeFocusView(journey, displayUnit, { now, factsOnly, paused })
    const alert = journey.activeAlert
    const activeTurn = journey.turnActive === true
    const status = journey.activeStatus
    tone = 'normal'
    label = shortLabel(focus.headline || displayUnit?.factTitle || '', 26) || t('capsule.idle')
    if (activeTurn) {
      live = true
      // One clock and one label: the wait duration is already inside the
      // primary label, the secondary time is the whole turn duration.
      time = focus.turnElapsedLabel || undefined
    }
    if (focus.pendingNow) {
      label = shortLabel(focus.headline, 26) || t('capsule.confirm')
      tone = 'critical'
      live = true
      time = undefined
    } else if (focus.waitLabel) {
      // waitLabel === primary headline; the wait duration appears once, here.
      label = shortLabel(focus.waitLabel, 26)
      tone = 'normal'
    } else if (status === 'waiting_background') {
      label = t('p26.background')
      tone = 'normal'
    }
    if (focus.mode === 'ai_stale') tip = t('p26.stale')
    else if (focus.aiContext) tip = `${t('p26.aiContext')}: ${focus.aiContext.headline}`
    if (alert) {
      tip = alert.message
      if (alert.type === 'waiting_user') {
        label = focus.pendingNow ? (shortLabel(focus.headline, 26) || t('capsule.confirm')) : t('capsule.confirm')
        tone = 'critical'; live = true; time = undefined
      }
      else if (alert.type === 'retrying') { label = t('capsule.retrying'); tone = 'warn' }
      else if (alert.type === 'stalled' && alert.severity === 'warn') { tone = 'normal'; tip = alert.message }
      else { label = shortLabel(alert.message, 20); tone = alert.severity === 'critical' ? 'critical' : 'warn' }
    }
    if (!activeTurn) {
      live = false
      if (status === 'completed') { tone = 'ok'; label = focus.headline ? shortLabel(focus.headline, 22) : t('p26.turnEnded'); time = undefined }
      else if (status === 'aborted') { tone = 'idle'; label = t('p26.turnStopped'); time = undefined }
      else if (status === 'failed') { tone = 'critical'; label = t('p26.turnFailed'); time = undefined }
    }
    if (journey.summaryError && !alert && activeTurn) { tip = `${tip} · ${t('p26.interpretUnavailable')}: ${journey.summaryError}` }
  } else if (snap.error) {
    if(snap.hostMismatch){label=t('settingsB.unavailable');tone='warn'}
    tip = snap.error
  }
  return <button type="button" className={`dsv-capsule tone-${tone}`} onClick={() => { openProcessPanel() }}
    aria-label={t('p26.openLabel')+label+(time?' · '+time:'')} title={tip}>
    <span className={`dsv-dot ${live || tone === 'warn' || tone === 'critical' ? 'is-live' : ''}`} aria-hidden="true" />
    <span className="dsv-capsule-label">{label}</span>
    {time ? <span className="dsv-capsule-time">{time}</span> : null}
  </button>
}
