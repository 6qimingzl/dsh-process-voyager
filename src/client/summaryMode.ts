/**
 * R11.4.8 summary mode / capability evidence presentation helpers.
 *
 * Pure, defensive, display-only helpers: no I/O, no model call, no preference
 * write. Host payloads are treated as optional because older hosts do not send
 * `summaryMode` or `modelStatus.narrative`; missing or malformed values are
 * reported as unknown/not measured instead of passed or zero.
 */
import type {
  PluginPreferences, SummaryModelSelection, SummaryNarrativeMode,
  NarrativeCapabilityView, NarrativeLastRun, NarrativeStatus,
} from '../core/types.ts'
import {proofText} from './summaryProofText.ts'
import { evidenceQualifies,TRIAL_TTL_MS } from '../core/modelCapabilities.ts'
import { settingsString, thinkingHintFromHostMessage, type SettingsLang, type SettingsStringKey } from './components/settingsStrings.ts'

export type { NarrativeCapabilityView, NarrativeLastRun, NarrativeStatus }
export type SummaryMode = SummaryNarrativeMode
export const SUMMARY_MODES: readonly SummaryMode[] = ['auto', 'full', 'light']
export const SUMMARY_MODE_LABEL_KEYS: Record<SummaryMode, SettingsStringKey> = {
  auto: 'mode.auto', full: 'mode.full', light: 'mode.light',
}
export const SUMMARY_MODE_DESC_KEYS: Record<SummaryMode, SettingsStringKey> = {
  auto: 'mode.autoDesc', full: 'mode.fullDesc', light: 'mode.lightDesc',
}
export function isSummaryMode(value: unknown): value is SummaryMode {
  return value === 'auto' || value === 'full' || value === 'light'
}
/** Read the preference defensively; absent/unknown values keep the documented auto default. */
export function summaryModeOf(preferences: object | null | undefined): SummaryMode {
  const raw = (preferences as { summaryMode?: unknown } | null | undefined)?.summaryMode
  return isSummaryMode(raw) ? raw : 'auto'
}
/** Only the summary-mode key; kept structurally compatible with older PluginPreferences. */
export type SummaryModePatch = Partial<PluginPreferences> & { summaryMode?: SummaryMode }

export interface ActualRoute {
  source?: string
  provider?: string
  model?: string
  destination?: string
}

export interface LocalCapabilityRecord {
  capability: NarrativeCapabilityView
  selection: SummaryModelSelection
  /**
   * Selection key of the saved route when the trial ran. A trial on an
   * unapplied draft is display-only for that draft: once the user applies a
   * different saved configuration, the host does not persist that evidence
   * (the host records current-route trials only), so the UI must ask for a
   * retest instead of showing the old recommendation as if it were saved.
   */
  savedAtTest?: string
  state?: string
  receivedAt?: number
}

const recordOf = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
const textOf = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}
const amountOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
const intOf = (value: unknown): number | undefined => {
  const n = amountOf(value)
  return n === undefined ? undefined : Math.trunc(n)
}
const tokenOf = (value: unknown): string => (textOf(value) ?? '').toLowerCase().replace(/[\s_]+/g, '-')
const CJK = /[\u3400-\u9fff]/u


/** Same age, future skew and scope boundaries as the host plan. This does not
 * grant eligibility or decide what actually ran. No clock means the current read time. */
export function currentBasicProof(cap:NarrativeCapabilityView|null|undefined,level:number|null|undefined,length:PluginPreferences['generationLength']='balanced',promptVersion?:string|null,now=Date.now()):boolean{
 return !!cap&&!cap.stale&&evidenceQualifies(cap)&&level===1&&cap.scope?.phase==='live'&&cap.scope.level===level&&cap.scope.length===(length??'balanced')
  &&(!promptVersion||promptVersion===cap.scope.promptVersion)&&Number.isFinite(now)&&cap.testedAt<=now+60_000&&now-cap.testedAt<=TRIAL_TTL_MS
}
export function describeUnverifiedHostLight(lang:SettingsLang,level:number|null){return {
 modeText:level==null?settingsString(lang,'r12.hostLight'):settingsString(lang,'r12.hostLightLevel',{n:level}),
 detail:settingsString(lang,'r12.unverifiedForSettings')
}}

/** Normalize one host capability record; returns null when it carries no evidence fields. */
export function normalizeCapability(value: unknown): NarrativeCapabilityView | null {
  const r = recordOf(value)
  if (!r) return null
  const signals = ['verified', 'testedAt', 'samples', 'adopted', 'partial', 'rejected', 'factFailures', 'recommendedMode',
    'recommendedLevel', 'summary', 'details', 'averageMs', 'inputTokens', 'outputTokens', 'tokenSource', 'model',
    'provider', 'destination', 'binding', 'stale', 'availability', 'speed', 'chinese', 'facts', 'classification', 'level1', 'level2']
  return signals.some(key => key in r) ? r as unknown as NarrativeCapabilityView : null
}

/** Normalize one host narrative status; returns null when it carries no narrative fields. */
export function normalizeNarrative(value: unknown): NarrativeStatus | null {
  const r = recordOf(value)
  if (!r) return null
  const signals = ['requested', 'effective', 'level', 'autoReason', 'thinking', 'capability', 'lastRun',
    'outputBudget', 'visibleTargetTokens', 'budgetState', 'degradedToFull', 'fallbackReason']
  return signals.some(key => key in r) ? r as unknown as NarrativeStatus : null
}

/** Normalize one last-run record; returns null when it carries no fields. */
export function normalizeLastRun(value: unknown): NarrativeLastRun | null {
  const r = recordOf(value)
  if (!r) return null
  const signals = ['at', 'kind', 'mode', 'level', 'provider', 'model', 'adoption', 'inputTokens', 'outputTokens',
    'tokenSource', 'durationMs', 'outputBudget', 'budgetState']
  return signals.some(key => key in r) ? r as unknown as NarrativeLastRun : null
}

export function narrativeFromModelStatus(status: unknown): NarrativeStatus | null {
  const r = recordOf(status)
  return r ? normalizeNarrative(r.narrative) : null
}

export function capabilityFromModelStatus(status: unknown): NarrativeCapabilityView | null {
  const r = recordOf(status)
  if (!r) return null
  return normalizeCapability(normalizeNarrative(r.narrative)?.capability) ?? normalizeCapability(r.capability)
}

export function lastRunFromModelStatus(status: unknown): NarrativeLastRun | null {
  const r = recordOf(status)
  if (!r) return null
  return normalizeLastRun(normalizeNarrative(r.narrative)?.lastRun) ?? normalizeLastRun(r.lastRun)
}

export function actualRouteOf(status: unknown): ActualRoute | null {
  const r = recordOf(status)
  if (!r) return null
  const route: ActualRoute = {
    source: textOf(r.source), provider: textOf(r.provider), model: textOf(r.model), destination: textOf(r.destination),
  }
  return Object.values(route).some(Boolean) ? route : null
}

export function actualRouteKey(route: ActualRoute | null | undefined): string {
  return [route?.source, route?.provider, route?.model, route?.destination].map(value => value ?? '').join('|')
}

/** Stable comparison key for a selection (including endpoint and keep-alive). */
export function selectionKey(selection: SummaryModelSelection | null | undefined): string {
  if (!selection || typeof selection !== 'object') return ''
  if (selection.mode === 'follow') return 'follow'
  if (selection.mode === 'configured') return 'configured|' + (selection.provider ?? '') + '|' + (selection.model ?? '')
  if (selection.mode === 'local') {
    return 'local|' + (selection.protocol ?? '') + '|' + (selection.baseUrl ?? '') + '|' + (selection.model ?? '') + '|' +
      (selection.keepAliveMinutes === undefined ? '' : String(selection.keepAliveMinutes))
  }
  return ''
}

export type CapabilityStaleReason = 'selection' | 'route'
export interface CapabilityResolution {
  capability: NarrativeCapabilityView
  from: 'trial' | 'snapshot'
  stale: boolean
  staleReason?: CapabilityStaleReason
  trialState?: string
  testedAt?: number
}

function capabilityRouteMatches(capability: NarrativeCapabilityView, actual: ActualRoute | null | undefined): boolean {
  if (!actual) return true
  const capModel = textOf(capability.model), capProvider = textOf(capability.provider)
  if (capModel && actual.model && capModel !== actual.model) return false
  if (capProvider && actual.provider && capProvider !== actual.provider) return false
  if(capability.destination && actual.destination && capability.destination!==actual.destination)return false
  return true
}

/**
 * Pick which capability evidence applies to the current draft. A trial result
 * is valid only for the exact selection it was run with; a snapshot result is
 * valid only for the saved selection and while the host says it is not stale.
 * Stale evidence is still surfaced so the user sees "retest needed" rather
 * than a silent loss or an outdated recommendation.
 */
export function resolveCapability(input: {
  draft: SummaryModelSelection
  saved: SummaryModelSelection
  actual?: ActualRoute | null
  local?: LocalCapabilityRecord | null
  snapshotCapability?: unknown
}): CapabilityResolution | null {
  const { draft, saved, actual } = input
  const local = input.local && normalizeCapability(input.local.capability) ? input.local : null
  const snapshot = normalizeCapability(input.snapshotCapability)
  const draftKey = selectionKey(draft)
  const draftIsSaved = draftKey === selectionKey(saved)

  const localSelectionFresh = !!local && selectionKey(local.selection) === draftKey && local.capability.stale !== true
  const localSavedFresh = !local || local.savedAtTest === undefined || local.savedAtTest === selectionKey(saved)
  // For a "follow conversation" draft, the actual model can change without the
  // selection changing. Compare against the resolved snapshot route when the
  // host reports that the saved route is itself "follow"; a dirty draft against
  // an older saved route is judged by the selection key alone.
  const localRouteFresh = !local ? false : (local.selection.mode === 'follow'
    ? (!actual || actual.source !== 'follow' || capabilityRouteMatches(local.capability, actual))
    : true)
  const snapshotFresh = !!snapshot && snapshot.stale !== true && draftIsSaved && capabilityRouteMatches(snapshot, actual)

  // A saved route's snapshot is authoritative. A stale result in an open
  // panel must not survive a host restart, tag replacement or second-window change.
  if (!draftIsSaved && local && localSelectionFresh && localRouteFresh && localSavedFresh) {
    return {
      capability: local.capability, from: 'trial', stale: false, ...(local.state ? { trialState: local.state } : {}),
      ...(local.receivedAt !== undefined ? { testedAt: local.receivedAt } : {}),
    }
  }
  if (snapshot && snapshotFresh) {
    return {
      capability: snapshot, from: 'snapshot', stale: false,
      ...(amountOf(snapshot.testedAt) !== undefined ? { testedAt: amountOf(snapshot.testedAt) } : {}),
    }
  }
  if (local) {
    const selectionChanged = selectionKey(local.selection) !== draftKey
    return {
      capability: {...local.capability,stale:true}, from: 'trial', stale: true,
      staleReason: selectionChanged ? 'selection' : 'route',
      ...(local.state ? { trialState: local.state } : {}),
      ...(local.receivedAt !== undefined ? { testedAt: local.receivedAt } : {}),
    }
  }
  if (snapshot) {
    return {
      capability: {...snapshot,stale:true}, from: 'snapshot', stale: true,
      staleReason: draftIsSaved ? 'route' : 'selection',
      ...(amountOf(snapshot.testedAt) !== undefined ? { testedAt: amountOf(snapshot.testedAt) } : {}),
    }
  }
  return null
}

export function formatDuration(ms: number, lang: SettingsLang): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0
  if (safe < 1000) return settingsString(lang, 'duration.ms', { n: Math.round(safe) })
  return settingsString(lang, 'duration.s', { n: (safe / 1000).toFixed(1) })
}

const grouped = (n: number): string => Math.round(n).toLocaleString('en-US')

export type CapabilityTone = 'ok' | 'warn' | 'bad' | 'muted'
export type CapabilityRowKey = 'availability' | 'speed' | 'chinese' | 'facts' | 'classification' | 'recommendation'
export interface CapabilityRowView {
  key: CapabilityRowKey
  label: string
  value: string
  tone: CapabilityTone
  known: boolean
}
export interface CapabilityDetailRow {
  key: string
  label: string
  value: string
}
export interface CapabilityDescription {
  verified: boolean
  tag: string
  rows: CapabilityRowView[]
  recommendation: { kind: 'light' | 'full' | 'auto' | 'insufficient'; value: string; tone: CapabilityTone }
  summary: string | null
  details: string[]
  detailRows: CapabilityDetailRow[]
  target: string
}

function enumValue<K extends string>(
  raw: unknown, table: Record<string, { key: SettingsStringKey; tone: CapabilityTone }>, unknownKey: SettingsStringKey,
  lang: SettingsLang,
): { value: string; tone: CapabilityTone; known: boolean; raw: string } {
  const token = tokenOf(raw)
  const hit = token ? table[token] : undefined
  if (hit) return { value: settingsString(lang, hit.key), tone: hit.tone, known: true, raw: token }
  return { value: settingsString(lang, unknownKey), tone: 'muted', known: false, raw: token }
}

const availabilityTable: Record<string, { key: SettingsStringKey; tone: CapabilityTone }> = {
  ok: { key: 'capability.val.availability.ok', tone: 'ok' },
  available: { key: 'capability.val.availability.ok', tone: 'ok' },
  'needs-confirm': { key: 'capability.val.availability.needsConfirm', tone: 'warn' },
  confirm: { key: 'capability.val.availability.needsConfirm', tone: 'warn' },
  unavailable: { key: 'capability.val.availability.unavailable', tone: 'bad' },
  down: { key: 'capability.val.availability.unavailable', tone: 'bad' },
}
const speedTable: Record<string, { key: SettingsStringKey; tone: CapabilityTone }> = {
  fast: { key: 'capability.val.speed.fast', tone: 'ok' },
  normal: { key: 'capability.val.speed.normal', tone: 'ok' },
  medium: { key: 'capability.val.speed.normal', tone: 'ok' },
  slow: { key: 'capability.val.speed.slow', tone: 'warn' },
}
const chineseTable: Record<string, { key: SettingsStringKey; tone: CapabilityTone }> = {
  good: { key: 'capability.val.chinese.good', tone: 'ok' },
  fair: { key: 'capability.val.chinese.fair', tone: 'warn' },
  ok: { key: 'capability.val.chinese.fair', tone: 'warn' },
  review: { key: 'capability.val.chinese.review', tone: 'warn' },
  'needs-review': { key: 'capability.val.chinese.review', tone: 'warn' },
}
const factsTable: Record<string, { key: SettingsStringKey; tone: CapabilityTone }> = {
  good: { key: 'capability.val.facts.good', tone: 'ok' },
  pass: { key: 'capability.val.facts.good', tone: 'ok' },
  partial: { key: 'capability.val.facts.partial', tone: 'warn' },
  mixed: { key: 'capability.val.facts.partial', tone: 'warn' },
  fail: { key: 'capability.val.facts.fail', tone: 'bad' },
  failed: { key: 'capability.val.facts.fail', tone: 'bad' },
}
const classificationTable: Record<string, { key: SettingsStringKey; tone: CapabilityTone }> = {
  usable: { key: 'capability.val.classification.usable', tone: 'ok' },
  good: { key: 'capability.val.classification.usable', tone: 'ok' },
  fair: { key: 'capability.val.classification.fair', tone: 'warn' },
  partial: { key: 'capability.val.classification.fair', tone: 'warn' },
  'not-applicable': { key: 'capability.val.classification.notApplicable', tone: 'muted' },
  'notapplicable': { key: 'capability.val.classification.notApplicable', tone: 'muted' },
  'na': { key: 'capability.val.classification.notApplicable', tone: 'muted' },
  'n/a': { key: 'capability.val.classification.notApplicable', tone: 'muted' },
}

/** Display-only target label for a capability record; never invents a model. */
export function capabilityTargetLabel(capability: unknown, lang: SettingsLang): string {
  const cap = normalizeCapability(capability)
  if (!cap) return settingsString(lang, 'capability.modelUnknown')
  const route = [textOf(cap.provider), textOf(cap.model)].filter((value): value is string => !!value).join(' / ')
  const destination = textOf(cap.destination)
  if (route && destination) return route + ' · ' + destination
  return route || destination || settingsString(lang, 'capability.modelUnknown')
}

/**
 * Turn raw capability evidence into plain-language rows. Missing or unknown
 * enum values become "not yet measured"; a light recommendation is only shown
 * when the host marks the evidence verified.
 */
export function describeCapability(capability: unknown, lang: SettingsLang, trialState?: string): CapabilityDescription {
  const cap = normalizeCapability(capability) ?? ({} as NarrativeCapabilityView)
  const s = (key: SettingsStringKey, vars?: Record<string, string | number>) => settingsString(lang, key, vars)
  const availability = enumValue(cap.availability, availabilityTable, 'capability.val.unknown', lang)
  const speed = enumValue(cap.speed, speedTable, 'capability.val.unknown', lang)
  const chinese = enumValue(cap.chinese, chineseTable, 'capability.val.unknown', lang)
  const facts = enumValue(cap.facts, factsTable, 'capability.val.unknown', lang)
  const classification = enumValue(cap.classification, classificationTable, 'capability.val.unknown', lang)
  const verified = currentBasicProof(cap,cap.scope?.level,cap.scope?.length)

  let recommendation: CapabilityDescription['recommendation']
  if (!verified) {
    recommendation = { kind: 'insufficient', value: s('capability.rec.insufficient'), tone: 'muted' }
  } else {
    const rec = tokenOf(cap.recommendedMode)
    const level = intOf(cap.recommendedLevel)
    if (rec === 'light') {
      recommendation = {
        kind: 'light',
        value: proofText[lang].basic,
        tone: 'ok',
      }
    } else if (rec === 'full') {
      recommendation = { kind: 'full', value: s('capability.rec.full'), tone: 'ok' }
    } else if (rec === 'auto') {
      recommendation = { kind: 'auto', value: s('capability.rec.auto'), tone: 'ok' }
    } else {
      recommendation = { kind: 'insufficient', value: s('capability.rec.insufficient'), tone: 'muted' }
    }
  }

  const rows: CapabilityRowView[] = [
    { key: 'availability', label: s('capability.section.availability'), value: availability.value, tone: availability.tone, known: availability.known },
    { key: 'speed', label: s('capability.section.speed'), value: speed.value, tone: speed.tone, known: speed.known },
    { key: 'chinese', label: s('capability.section.chinese'), value: chinese.value, tone: chinese.tone, known: chinese.known },
    { key: 'facts', label: s('capability.section.facts'), value: facts.value, tone: facts.tone, known: facts.known },
    { key: 'classification', label: s('capability.section.classification'), value: classification.value, tone: classification.tone, known: classification.known },
    { key: 'recommendation', label: s('capability.section.recommendation'), value: recommendation.value, tone: recommendation.tone, known: verified },
  ]

  const samples = intOf(cap.samples)
  const tag = samples !== undefined && samples > 0 ? s('capability.preliminary', { n: samples }) : s('capability.preliminaryUnknownCount')

  const rawSummary = textOf(cap.summary)
  const summary = cap.scope && rawSummary && (lang === 'zh' || !CJK.test(rawSummary)) ? rawSummary : null
  const rawDetails = Array.isArray(cap.details) ? cap.details.map(textOf).filter((value): value is string => !!value) : []
  const details = lang === 'en' ? rawDetails.filter(line => !CJK.test(line)) : rawDetails

  const detailRows: CapabilityDetailRow[] = []
  const countValue = (value: unknown): string => intOf(value) !== undefined ? grouped(intOf(value)!) : s('capability.detail.notReported')
  detailRows.push({ key: 'samples', label: s('capability.detail.samplesLabel'), value: countValue(cap.samples) })
  detailRows.push({ key: 'adopted', label: s('capability.detail.adoptedLabel'), value: countValue(cap.adopted) })
  detailRows.push({ key: 'partial', label: s('capability.detail.partialLabel'), value: countValue(cap.partial) })
  detailRows.push({ key: 'rejected', label: s('capability.detail.rejectedLabel'), value: countValue(cap.rejected) })
  detailRows.push({ key: 'factFailures', label: s('capability.detail.factFailuresLabel'), value: countValue(cap.factFailures) })
  detailRows.push({
    key: 'averageMs', label: s('capability.detail.averageMsLabel'),
    value: amountOf(cap.averageMs) !== undefined ? formatDuration(amountOf(cap.averageMs)!, lang) : s('capability.detail.notReported'),
  })

  const tokensSourceRaw = tokenOf(cap.tokenSource)
  const tokensSource = tokensSourceRaw === 'actual' ? s('token.actual') : tokensSourceRaw === 'estimated' ? s('token.estimated') : s('token.unlabeled')
  const inputTokens = intOf(cap.inputTokens), outputTokens = intOf(cap.outputTokens)
  const tokensValue = inputTokens === undefined && outputTokens === undefined
    ? s('capability.detail.tokensUnknown')
    : s('capability.detail.tokens', {
      source: tokensSource,
      input: inputTokens !== undefined ? grouped(inputTokens) : s('capability.detail.notReported'),
      output: outputTokens !== undefined ? grouped(outputTokens) : s('capability.detail.notReported'),
    })
  detailRows.push({ key: 'tokens', label: s('capability.detail.tokensLabel'), value: tokensValue })

  const testedAt = amountOf(cap.testedAt)
  let testedText = s('capability.detail.notReported')
  if (testedAt !== undefined) {
    const date = new Date(testedAt)
    if (!Number.isNaN(date.getTime())) testedText = date.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
  }
  detailRows.push({ key: 'testedAt', label: s('capability.detail.testedAtLabel'), value: testedText })
  detailRows.push({
    key: 'model', label: s('capability.detail.modelLabel'),
    value: capabilityTargetLabel(cap, lang),
  })
  if (intOf(cap.recommendedLevel) !== undefined) {
    detailRows.push({ key: 'recommendedLevel', label: s('capability.detail.recommendedLevelLabel'), value: String(intOf(cap.recommendedLevel)) })
  }
  for (const [levelKey, levelName] of [['level1', 1], ['level2', 2]] as const) {
    const level = recordOf((cap as unknown as Record<string, unknown>)[levelKey])
    if (!level) continue
    const counts = ['adopted', 'partial', 'rejected', 'factFailures'] as const
    if (!counts.some(key => key in level)) continue
    detailRows.push({
      key: levelKey, label: s('capability.detail.levelsLabel'),
      value: s('capability.detail.levelLine', {
        level: levelName,
        adopted: countValue(level.adopted), partial: countValue(level.partial),
        rejected: countValue(level.rejected), factFailures: countValue(level.factFailures),
      }),
    })
  }

  return {
    verified, tag, rows, recommendation,
    summary, details, detailRows, target: capabilityTargetLabel(cap, lang),
  }
}

const ADOPTION_KEYS: Record<string, SettingsStringKey> = {
  adopted: 'lastRun.adoption.adopted',
  partial: 'lastRun.adoption.partial',
  rejected: 'lastRun.adoption.rejected',
  invalid: 'lastRun.adoption.invalid',
  failed: 'lastRun.adoption.failed',
  unchanged: 'lastRun.adoption.unchanged',
  cancelled: 'lastRun.adoption.cancelled',
}

export interface LastRunDescription {
  available: boolean
  text: string
  parts: string[]
  mode?: string
  adoption?: string
  tokenSource?: string
}

/**
 * Plain-language summary of the latest real summary call. Aggregate usage
 * without a per-call record stays "no record yet" instead of pretending zero.
 */
export function describeLastRun(value: unknown, lang: SettingsLang): LastRunDescription {
  const s = (key: SettingsStringKey, vars?: Record<string, string | number>) => settingsString(lang, key, vars)
  const run = normalizeLastRun(value)
  if (!run) return { available: false, text: s('lastRun.none'), parts: [] }
  const parts: string[] = []
  const kindRaw = tokenOf(run.kind)
  const kind = kindRaw === 'live' || kindRaw === 'closeout' || kindRaw === 'backfill' || kindRaw === 'manual'
    ? s(('lastRun.kind.' + kindRaw) as SettingsStringKey) : s('lastRun.kind.other')
  parts.push(s('lastRun.kind', { kind }))
  const model = [textOf(run.provider), textOf(run.model)].filter((v): v is string => !!v).join(' / ') || s('lastRun.unknownModel')
  parts.push(s('lastRun.model', { model }))
  const modeRaw = tokenOf(run.mode)
  const modeLabel = modeRaw === 'light' ? s('mode.light') : modeRaw === 'full' ? s('mode.full') : null
  const level = intOf(run.level)
  const modeText = modeLabel
    ? (level !== undefined && level >= 1 ? s('lastRun.modeLevel', { mode: modeLabel, level }) : modeLabel)
    : (level !== undefined && level >= 1 ? s('lastRun.levelOnly', { level }) : s('lastRun.unknownMode'))
  parts.push(s('lastRun.mode', { mode: modeText }))
  const tokenSourceRaw = tokenOf(run.tokenSource)
  const tokenSource = tokenSourceRaw === 'actual' ? s('token.actual') : tokenSourceRaw === 'estimated' ? s('token.estimated') : s('token.unlabeled')
  const input = intOf(run.inputTokens), output = intOf(run.outputTokens)
  const tokens = input === undefined && output === undefined
    ? s('lastRun.tokensUnknown', { source: tokenSource })
    : s('lastRun.tokens', {
      source: tokenSource,
      input: input !== undefined ? grouped(input) : s('lastRun.notReported'),
      output: output !== undefined ? grouped(output) : s('lastRun.notReported'),
    })
  parts.push(tokens)
  parts.push(amountOf(run.durationMs) !== undefined
    ? s('lastRun.duration', { value: formatDuration(amountOf(run.durationMs)!, lang) })
    : s('lastRun.durationUnknown'))
  const adoptionRaw = tokenOf(run.adoption)
  const adoption = adoptionRaw && ADOPTION_KEYS[adoptionRaw] ? s(ADOPTION_KEYS[adoptionRaw]) : s('lastRun.adoption.unknown')
  parts.push(s('lastRun.adoption', { value: adoption }))
  return {
    available: true, text: parts.join(' · '), parts,
    ...(modeLabel ? { mode: modeRaw } : {}), adoption: adoptionRaw || 'unknown', tokenSource: tokenSourceRaw || 'unlabeled',
  }
}

const AUTO_REASON_KEYS: Record<string, SettingsStringKey> = {
  'full-explicit': 'auto.fullExplicit',
  'light-explicit': 'auto.lightExplicit',
  'auto-no-evidence': 'auto.noEvidence',
  'auto-evidence-unverified': 'auto.evidenceUnverified',
  'auto-evidence-stale': 'auto.evidenceStale',
  'auto-verified-light': 'auto.verifiedLight',
  'auto-light-fallback': 'auto.lightFallback',
  'light-capability-level1': 'auto.lightLevel1',
  'light-capability-level2': 'auto.lightLevel2',
}
const FALLBACK_REASON_KEYS: Record<string, SettingsStringKey> = {
  'evidence-binding-mismatch': 'fallback.evidenceBindingMismatch',
  'evidence-expired': 'fallback.evidenceExpired',
  'evidence-unverified': 'fallback.evidenceUnverified',
  'evidence-not-light': 'fallback.evidenceNotLight',
}

export interface NarrativeDescription {
  autoLightProof?:'matched'|'unverified'
  planScope?:{phase:'live'|'closeout'|'backfill';length:'concise'|'balanced'|'detailed'}
  source: 'narrative' | 'selection'
  effective: 'full' | 'light' | 'auto' | 'unknown'
  modeText: string
  detail: string
  autoNote: string | null
  thinking: string
  thinkingRaw: string
  thinkingSource: 'narrative' | 'message' | 'fallback'
  outputText: string | null
  degraded: boolean
  degradedNote: string | null
  autoReason: string | null
  requested: string | null
  level: number | null
  fallbackReason: string | null
  selectedMode: SummaryMode
}

function thinkingView(raw: unknown, message: string | null | undefined, lang: SettingsLang): { text: string; raw: string; source: 'narrative' | 'message' | 'fallback' } {
  const s = (key: SettingsStringKey, vars?: Record<string, string | number>) => settingsString(lang, key, vars)
  const present = raw !== undefined && raw !== null && raw !== ''
  if (present) {
    const token = tokenOf(raw)
    if (token === 'off-verified') return { text: s('thinking.offVerified'), raw: 'off-verified', source: 'narrative' }
    if (token === 'off') return { text: s('thinking.off'), raw: 'off', source: 'narrative' }
    if (token === 'on') return { text: s('thinking.on'), raw: 'on', source: 'narrative' }
    if (token === 'supported') return { text: s('thinking.supported'), raw: 'supported', source: 'narrative' }
    if (token === 'unsupported' || token === 'not-supported' || token === 'not-needed') return { text: s('thinking.unsupported'), raw: 'unsupported', source: 'narrative' }
    if (token === 'unknown') return { text: s('thinking.unknown'), raw: 'unknown', source: 'narrative' }
    return { text: s('thinking.unknown'), raw: 'unknown', source: 'narrative' }
  }
  // Older hosts only expose a fixed check message; never upgrade that wording
  // to "off verified", and never claim reasoning is off when it is unknown.
  // The fixed Host wording lives in the localization helper, not here.
  const hint = thinkingHintFromHostMessage(message)
  if (hint === 'off') return { text: s('thinking.off'), raw: 'off', source: 'message' }
  if (hint === 'unsupported') return { text: s('thinking.unsupported'), raw: 'unsupported', source: 'message' }
  return { text: s('thinking.unconfirmed'), raw: 'unconfirmed', source: 'fallback' }
}

/**
 * Describe what the host says is actually effective. With no narrative field
 * (older host / profile draft) this falls back to the selected preference and
 * labels the state as selection-only; "auto" is shown as full-until-tested.
 */
export function describeNarrative(input: {
  preferenceMode: SummaryMode
  narrative?: NarrativeStatus | null
  modelMessage?: string | null
  /** When rendered in settings, the authoritative saved route rather than an edited draft. */
  currentCapability?: NarrativeCapabilityView|null
  scopeLength?:PluginPreferences['generationLength']
  now?:number
  lang?: SettingsLang
}): NarrativeDescription {
  const lang = input.lang ?? 'zh'
  const s = (key: SettingsStringKey, vars?: Record<string, string | number>) => settingsString(lang, key, vars)
  const pref = input.preferenceMode
  const n = normalizeNarrative(input.narrative)
  const selectionModeText = pref === 'auto' ? s('actual.selectionAuto') : pref === 'full' ? s('actual.selectionFull') : s('actual.selectionLight')
  const messageThinking = thinkingView(undefined, input.modelMessage, lang)
  if (!n) {
    const autoNote = pref === 'auto' ? s('auto.noEvidence') : null
    return {
      source: 'selection', effective: pref === 'auto' ? 'auto' : pref, modeText: selectionModeText,
      detail: autoNote ?? s('actual.selectionOnly'), autoNote,
      thinking: messageThinking.text, thinkingRaw: messageThinking.raw, thinkingSource: messageThinking.source,
      outputText: null, degraded: false, degradedNote: null, autoReason: null, requested: null, level: null,
      fallbackReason: null, selectedMode: pref,
    }
  }
  const effectiveRaw = tokenOf(n.effective)
  const effective = effectiveRaw === 'light' ? 'light' : effectiveRaw === 'full' ? 'full' : 'unknown'
  const requestedRaw = tokenOf(n.requested)
  const requested = isSummaryMode(requestedRaw) ? requestedRaw : null
  const level = intOf(n.level)
  const levelValid = level !== undefined && level >= 1 ? level : null
  if (effective === 'unknown') {
    const autoNote = pref === 'auto' ? s('auto.noEvidence') : null
    return {
      source: 'selection', effective: pref === 'auto' ? 'auto' : pref, modeText: selectionModeText,
      detail: autoNote ?? s('actual.selectionOnly'), autoNote,
      thinking: messageThinking.text, thinkingRaw: messageThinking.raw, thinkingSource: messageThinking.source,
      outputText: null, degraded: false, degradedNote: null, autoReason: null, requested, level: levelValid,
      fallbackReason: null, selectedMode: pref,
    }
  }
  const modeLabel = effective === 'light' ? s('mode.light') : s('mode.full')
  let modeText = levelValid !== null ? s('actual.modeWithLevel', { mode: modeLabel, level: levelValid }) : modeLabel
  const autoReason = textOf(n.autoReason) ?? null
  // `light-capability-levelN` is also emitted for explicit light before any
  // evidence exists (then always Level 1). Only call it "verified capability"
  // when the attached evidence is actually fresh and verified.
  const capForMode = input.currentCapability!==undefined?input.currentCapability:normalizeCapability(n.capability)
  const capabilityFreshVerified = currentBasicProof(capForMode,levelValid,input.scopeLength??'balanced',n.promptVersion,input.now)
  const claimedAuto=effective==='light'&&(requested==='auto'||(!requested&&pref==='auto')||autoReason==='auto-verified-light')
  let detail: string
  const runtimeScope=recordOf(recordOf(n)?.planScope)
  const phase=runtimeScope?.phase,len=runtimeScope?.length
  const planScope=(phase==='live'||phase==='closeout'||phase==='backfill')&&(len==='concise'||len==='balanced'||len==='detailed')?{phase,length:len} as NonNullable<NarrativeDescription['planScope']>:undefined
  const matchedAuto=capabilityFreshVerified&&planScope?.phase==='live'&&planScope.length===capForMode?.scope?.length&&typeof n.promptVersion==='string'&&n.promptVersion===capForMode.scope.promptVersion
  if(claimedAuto&&!matchedAuto){const report=describeUnverifiedHostLight(lang,levelValid);modeText=report.modeText;detail=report.detail}
  else if ((autoReason === 'light-capability-level1' || autoReason === 'light-capability-level2') && !capabilityFreshVerified) {
    detail = levelValid===1?s('auto.lightExplicitLevel1'):s('r12.manualScopeUnknown')
  } else if(autoReason==='auto-verified-light' || autoReason==='auto-scope-untested'){
    detail=autoReason==='auto-scope-untested'?(effective==='full'?proofText[lang].unmeasured:describeUnverifiedHostLight(lang,levelValid).detail)
      :effective==='light'&&capabilityFreshVerified?proofText[lang].auto:s('auto.genericFull')
  } else if (autoReason && AUTO_REASON_KEYS[autoReason]) {
    detail = s(AUTO_REASON_KEYS[autoReason])
  } else if (requested === 'auto') {
    detail = s(effective === 'light' ? 'auto.genericLight' : 'auto.genericFull')
  } else if (requested === 'full') {
    detail = s('auto.fullExplicit')
  } else if (requested === 'light') {
    detail = s('auto.lightExplicit')
  } else {
    detail = s(effective === 'light' ? 'auto.genericLight' : 'auto.genericFull')
  }
  if (requested && requested !== 'auto' && requested !== effective) {
    const requestedLabel = s(SUMMARY_MODE_LABEL_KEYS[requested])
    const effectiveLabel = s(SUMMARY_MODE_LABEL_KEYS[effective])
    detail += ' ' + s('auto.requestedDiff', { requested: requestedLabel, effective: effectiveLabel })
  }
  const degraded = n.degradedToFull === true || autoReason === 'auto-light-fallback'
  const fallbackReason = textOf(n.fallbackReason) ?? null
  let degradedNote: string | null = null
  if (degraded) {
    degradedNote = autoReason === 'auto-evidence-stale' ? s('degraded.evidenceStale')
      : autoReason === 'auto-evidence-unverified' ? s('degraded.evidenceUnverified')
      : s('degraded.note')
    // `auto-light-fallback` is already fully described by degraded.note; map
    // the other stable fallback codes to plain language (never show raw codes
    // as the explanation, and never leak dynamic Chinese in EN).
    if (fallbackReason && fallbackReason !== 'auto-light-fallback') {
      const reasonKey = FALLBACK_REASON_KEYS[fallbackReason]
      if (reasonKey) degradedNote += ' ' + s('degraded.reason', { reason: s(reasonKey) })
    }
  }
  const thinking = thinkingView(n.thinking, input.modelMessage, lang)
  const outputText = (() => {
    const parts: string[] = []
    const visible = intOf(n.visibleTargetTokens)
    if (visible !== undefined) {
      parts.push(effective === 'light' ? s('actual.lightTarget', { n: grouped(visible) }) : s('actual.visibleTarget', { n: grouped(visible) }))
    }
    const budgetState = tokenOf(n.budgetState)
    if (amountOf(n.outputBudget) !== undefined) {
      parts.push(s('actual.outputBudget', { n: grouped(amountOf(n.outputBudget)!) }))
    } else if (n.outputBudget === null) {
      parts.push(budgetState === 'unknown-hard-cap' ? s('actual.outputUnknownHard')
        : budgetState === 'no-room' ? s('actual.outputNoRoom')
        : budgetState === 'soft' ? s('actual.outputSoft')
        : s('actual.outputNoHard'))
    }
    return parts.length ? parts.join(s('actual.outputJoin')) : null
  })()
  return {
    source: 'narrative', effective, modeText, detail, autoNote: detail, ...(planScope?{planScope}:{}), ...(claimedAuto?{autoLightProof:matchedAuto?'matched' as const:'unverified' as const}:{}),
    thinking: thinking.text, thinkingRaw: thinking.raw, thinkingSource: thinking.source,
    outputText, degraded, degradedNote, autoReason, requested, level: levelValid,
    fallbackReason, selectedMode: pref,
  }
}
