/**
 * Pure state machine + copy helpers for the two destructive cache-clear
 * actions (B3) and the truthful diagnostics/clipboard toasts (B4), extended for
 * the §9.4 D preview scope lock:
 *
 *   GET /clear-preview → preview + previewToken (+ expiresAt)
 *   explicit user confirm → POST /clear-cache {scope, sessionId?, previewToken}
 *   409 scope-expanded  → replace the preview with the fresh token/counts from
 *                         the error body, stay 'ready', show a re-confirm notice,
 *                         never auto-retry the POST
 *   409 clear-preview-invalid → drop the dead token, show the invalid notice,
 *                         trigger exactly one fresh GET; the user must confirm
 *                         the refreshed preview explicitly (never POST without
 *                         a token, never fall back to 'all', never reuse old)
 *
 * The real ProcessSidebar wires this reducer to /clear-preview, /clear-cache
 * and /diagnostics. Keeping the transitions/selectors DOM-free lets node:test
 * pin generation/session guards, token binding, busy double-submit protection,
 * Esc/cancel behavior and exact result wording without touching a real user
 * store. This module stays pure (type-only import from api.ts) so harnesses
 * that stub the API module keep working.
 */
import type { ClearCacheResult, ClearPreviewResponse, ClearScope } from './api.ts'
import type { DownloadOutcome } from './runtime.ts'

export type Translate = (key: string) => string

export type ClearDialogPhase = 'loading' | 'ready' | 'confirming' | 'done' | 'error'

/** Where the current preview came from: the initial open, a refresh after an
 * invalid 409, or a 409 scope-expanded body. */
export type ClearPreviewSource = 'initial' | 'refreshed' | 'expanded'

/** Visible re-confirmation notice; survives until the user confirms again. */
export type ClearNotice = 'scope-expanded' | 'preview-invalid'

export interface ClearDialogState {
  open: boolean
  scope: ClearScope
  /** Session that opened the dialog; late preview/clear responses for another session are dropped. */
  sessionId: string
  /** Monotonic request token bumped on every open/retry/close/session switch. */
  generation: number
  phase: ClearDialogPhase
  preview: ClearPreviewResponse | null
  previewError: string | null
  result: ClearCacheResult | null
  confirmError: string | null
  /** Token of the only usable preview; null while loading/error/after done/dismiss. */
  previewToken: string | null
  /** Epoch ms when the current preview token expires (host clock), when provided. */
  previewExpiresAt: number | null
  /** Provenance of the current preview (initial / refreshed after invalid / expanded from 409). */
  previewSource: ClearPreviewSource | null
  /** Number of fresh GET previews issued as refreshes after an invalid 409. */
  previewRefreshCount: number
  /** True while the current preview was replaced by a 409 scope-expanded body. */
  scopeChanged: boolean
  /** True whenever the visible notice asks the user to confirm the current preview again. */
  reconfirm: boolean
  /** Visible re-confirmation notice (never shown together with a dead token). */
  notice: ClearNotice | null
  /** Tokens already burned by a 409 / invalid refresh; a late preview reusing one is rejected. */
  voidedTokens: string[]
}

export const initialClearDialog: ClearDialogState = {
  open: false,
  scope: 'session',
  sessionId: '',
  generation: 0,
  phase: 'loading',
  preview: null,
  previewError: null,
  result: null,
  confirmError: null,
  previewToken: null,
  previewExpiresAt: null,
  previewSource: null,
  previewRefreshCount: 0,
  scopeChanged: false,
  reconfirm: false,
  notice: null,
  voidedTokens: [],
}

export type ClearDialogAction =
  | { type: 'open'; generation: number; scope: ClearScope; sessionId: string }
  | { type: 'retry-preview'; generation: number }
  | { type: 'preview-loaded'; generation: number; sessionId: string; preview: ClearPreviewResponse }
  | { type: 'preview-failed'; generation: number; sessionId: string; error: string }
  | { type: 'confirm-start'; generation: number; sessionId: string }
  | { type: 'confirm-success'; generation: number; sessionId: string; result: ClearCacheResult }
  | { type: 'confirm-failure'; generation: number; sessionId: string; error: string }
  | { type: 'scope-expanded'; generation: number; sessionId: string; preview: ClearPreviewResponse }
  | { type: 'preview-invalid'; generation: number; sessionId: string }
  | { type: 'dismiss'; generation: number }
  | { type: 'session-changed'; generation: number; sessionId: string }

function isCurrent(state: ClearDialogState, generation: number, sessionId: string): boolean {
  return state.open && state.generation === generation && state.sessionId === sessionId
}

function previewTokenOf(preview: ClearPreviewResponse | null | undefined): string | null {
  if (!preview || typeof preview !== 'object') return null
  if (preview.ok !== true) return null
  return typeof preview.previewToken === 'string' && preview.previewToken.trim() !== '' ? preview.previewToken : null
}

function previewExpiryOf(preview: ClearPreviewResponse | null | undefined): number | null {
  if (!preview || typeof preview !== 'object') return null
  const n = preview.expiresAt
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null
}

function voidToken(voided: string[], token: string | null): string[] {
  if (typeof token !== 'string' || token === '' || voided.includes(token)) return voided
  const next = [...voided, token]
  return next.length > 8 ? next.slice(next.length - 8) : next
}

/**
 * A preview is usable only when it is ok, belongs to the requested scope and
 * session, and carries a non-empty string token. Counts/empty/cost are read
 * as-is (never invented).
 */
function usablePreview(preview: ClearPreviewResponse | null | undefined, scope: ClearScope, sessionId: string): boolean {
  if (!preview || typeof preview !== 'object' || preview.ok !== true) return false
  if (preview.scope !== scope) return false
  if (scope === 'session' && typeof preview.sessionId === 'string' && preview.sessionId !== sessionId) return false
  if (scope === 'session') {
    // A single runtime identity and a single stored key cannot represent two sessions.
    // Reject contradictory mock/older-server counts, not the genuine process or cache.
    for (const n of [preview.runtimeSessions, preview.storedSessions, preview.affectedSessions]) {
      if (n !== undefined && n !== 0 && n !== 1) return false
    }
  }
  return previewTokenOf(preview) !== null
}

export interface ClearFailure {
  kind: 'expanded' | 'invalid' | 'error'
  message: string
  status?: number
  preview?: ClearPreviewResponse
}

/**
 * Duck-type a clear rejection (so harnesses bundling api.ts separately and
 * stubbing it keep working): a 409 `scope-expanded` with a usable replacement
 * preview is recoverable by re-confirming it; an `invalid` 409 (or an expanded
 * body whose preview is malformed) requires one fresh preview GET; anything
 * else is a generic retryable failure.
 */
export function classifyClearFailure(error: unknown, scope: ClearScope, sessionId: string): ClearFailure {
  const e = error && typeof error === 'object'
    ? error as { message?: unknown; status?: unknown; code?: unknown; preview?: unknown }
    : undefined
  const message = error instanceof Error && error.message
    ? error.message
    : (typeof e?.message === 'string' && e.message ? e.message : (String(error ?? '') || 'unknown-error'))
  const status = typeof e?.status === 'number' ? e.status : undefined
  const code = typeof e?.code === 'string' ? e.code : undefined
  if (status === 409 && code === 'scope-expanded') {
    const raw = e?.preview as ClearPreviewResponse | undefined
    if (raw && typeof raw === 'object' && usablePreview(raw, scope, sessionId)) {
      return { kind: 'expanded', message, status, preview: raw }
    }
    return { kind: 'invalid', message, status }
  }
  if (status === 409 && code === 'clear-preview-invalid') return { kind: 'invalid', message, status }
  return { kind: 'error', message, status }
}

/** Open the confirmation dialog in loading state; the caller fetches the preview next. */
export function openClearPreview(state: ClearDialogState, scope: ClearScope, sessionId: string, generation: number): ClearDialogState {
  return { ...initialClearDialog, open: true, scope, sessionId, generation, phase: 'loading' }
}

/** Retry a failed preview. Only valid from the in-dialog error phase. */
export function retryClearPreview(state: ClearDialogState, generation: number): ClearDialogState {
  if (!state.open || state.phase !== 'error') return state
  const refreshed = state.previewSource === 'refreshed' || state.notice === 'preview-invalid'
  return {
    ...state,
    generation,
    phase: 'loading',
    preview: null,
    previewToken: null,
    previewExpiresAt: null,
    previewError: null,
    confirmError: null,
    result: null,
    previewSource: refreshed ? 'refreshed' : 'initial',
    previewRefreshCount: refreshed ? state.previewRefreshCount + 1 : state.previewRefreshCount,
    scopeChanged: false,
    reconfirm: state.notice === 'preview-invalid',
  }
}

/** Store a preview only if it still belongs to the open dialog generation/session. */
export function loadClearPreview(state: ClearDialogState, generation: number, sessionId: string, preview: ClearPreviewResponse): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'loading') return state
  const token = previewTokenOf(preview)
  if (token !== null && state.voidedTokens.includes(token)) {
    // A late/old preview reusing a token burned by a 409 must never revive the dialog.
    return {
      ...state, phase: 'error', preview: null, previewToken: null, previewExpiresAt: null,
      previewError: 'invalid-preview', confirmError: null, result: null,
      reconfirm: state.notice === 'preview-invalid',
    }
  }
  if (!usablePreview(preview, state.scope, state.sessionId)) {
    return {
      ...state, phase: 'error', preview: null, previewToken: null, previewExpiresAt: null,
      previewError: 'invalid-preview', confirmError: null, result: null,
      reconfirm: state.notice === 'preview-invalid',
    }
  }
  const invalidFlow = state.notice === 'preview-invalid' || state.previewSource === 'refreshed'
  return {
    ...state,
    phase: 'ready',
    preview,
    previewToken: previewTokenOf(preview),
    previewExpiresAt: previewExpiryOf(preview),
    previewError: null,
    confirmError: null,
    result: null,
    previewSource: invalidFlow ? 'refreshed' : 'initial',
    notice: state.notice === 'preview-invalid' ? 'preview-invalid' : null,
    scopeChanged: false,
    reconfirm: state.notice === 'preview-invalid',
  }
}

export function failClearPreview(state: ClearDialogState, generation: number, sessionId: string, error: string): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'loading') return state
  return {
    ...state, phase: 'error', preview: null, previewToken: null, previewExpiresAt: null,
    previewError: error || 'unknown-error', confirmError: null, result: null,
    reconfirm: state.notice === 'preview-invalid',
  }
}

/**
 * Enter the busy/confirming phase. Only allowed from a ready, non-empty
 * preview carrying a live token that matches the preview object; repeated
 * calls while confirming are ignored (double-click guard is also enforced by
 * the caller's synchronous ref before the network call).
 */
export function confirmClear(state: ClearDialogState, generation: number, sessionId: string): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'ready') return state
  const preview = state.preview
  const token = state.previewToken
  if (!preview || preview.empty === true || state.previewError) return state
  if (typeof token !== 'string' || token.trim() === '') return state
  if (previewTokenOf(preview) !== token) return state
  return { ...state, phase: 'confirming', confirmError: null, result: null, notice: null, reconfirm: false }
}

/** Apply the real server result only to the still-confirming generation/session. */
export function finishClear(state: ClearDialogState, generation: number, sessionId: string, result: ClearCacheResult): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'confirming') return state
  if (!result || typeof result !== 'object' || result.ok === false || typeof result.removed !== 'number' || !Number.isFinite(result.removed)) {
    return { ...state, phase: 'ready', confirmError: 'invalid-result', result: null, notice: null, reconfirm: false }
  }
  // The token was consumed by this commit; never offer it for a second POST.
  return {
    ...state, phase: 'done', preview: state.preview, previewToken: null, previewExpiresAt: null,
    result, confirmError: null, notice: null, reconfirm: false,
  }
}

/** Server/network failure keeps the dialog open and ready for one explicit retry. */
export function failClear(state: ClearDialogState, generation: number, sessionId: string, error: string): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'confirming') return state
  return { ...state, phase: 'ready', confirmError: error || 'unknown-error', result: null, notice: null, reconfirm: false }
}

/**
 * 409 `scope-expanded`: the host consumed the old token and cleared nothing.
 * Replace the preview with the fresh one embedded in the 409 body (new token,
 * counts, empty, cost), stay 'ready' and require another explicit confirm.
 * A malformed replacement preview is ignored here; the caller must route that
 * to `beginPreviewInvalid` instead of showing bogus counts/token.
 */
export function applyScopeExpanded(state: ClearDialogState, generation: number, sessionId: string, preview: ClearPreviewResponse): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'confirming') return state
  if (!usablePreview(preview, state.scope, state.sessionId)) return state
  return {
    ...state,
    phase: 'ready',
    preview,
    previewToken: previewTokenOf(preview),
    previewExpiresAt: previewExpiryOf(preview),
    previewError: null,
    confirmError: null,
    result: null,
    previewSource: 'expanded',
    scopeChanged: true,
    reconfirm: true,
    notice: 'scope-expanded',
    voidedTokens: voidToken(state.voidedTokens, state.previewToken),
  }
}

/**
 * 409 `clear-preview-invalid`: nothing was cleared and the old token is dead.
 * Drop the preview/token and enter loading; the caller issues exactly one
 * fresh GET. The invalid notice stays visible across the refresh until the
 * user confirms the new preview.
 */
export function beginPreviewInvalid(state: ClearDialogState, generation: number, sessionId: string): ClearDialogState {
  if (!isCurrent(state, generation, sessionId) || state.phase !== 'confirming') return state
  return {
    ...state,
    phase: 'loading',
    preview: null,
    previewToken: null,
    previewExpiresAt: null,
    previewError: null,
    confirmError: null,
    result: null,
    previewSource: 'refreshed',
    previewRefreshCount: state.previewRefreshCount + 1,
    scopeChanged: false,
    reconfirm: true,
    notice: 'preview-invalid',
    voidedTokens: voidToken(state.voidedTokens, state.previewToken),
  }
}

/** Cancel / close X / Esc / Done. Refuses while a clear request is in flight. */
export function dismissClear(state: ClearDialogState, generation: number): ClearDialogState {
  if (!state.open || state.phase === 'confirming') return state
  return { ...initialClearDialog, sessionId: state.sessionId, generation }
}

/** Switching the bound session force-closes (even while busy) and invalidates late responses. */
export function switchClearSession(state: ClearDialogState, generation: number, sessionId: string): ClearDialogState {
  return { ...initialClearDialog, sessionId, generation }
}

export function clearDialogReducer(state: ClearDialogState, action: ClearDialogAction): ClearDialogState {
  switch (action.type) {
    case 'open': return openClearPreview(state, action.scope, action.sessionId, action.generation)
    case 'retry-preview': return retryClearPreview(state, action.generation)
    case 'preview-loaded': return loadClearPreview(state, action.generation, action.sessionId, action.preview)
    case 'preview-failed': return failClearPreview(state, action.generation, action.sessionId, action.error)
    case 'confirm-start': return confirmClear(state, action.generation, action.sessionId)
    case 'confirm-success': return finishClear(state, action.generation, action.sessionId, action.result)
    case 'confirm-failure': return failClear(state, action.generation, action.sessionId, action.error)
    case 'scope-expanded': return applyScopeExpanded(state, action.generation, action.sessionId, action.preview)
    case 'preview-invalid': return beginPreviewInvalid(state, action.generation, action.sessionId)
    case 'dismiss': return dismissClear(state, action.generation)
    case 'session-changed': return switchClearSession(state, action.generation, action.sessionId)
    default: return state
  }
}

export function isClearBusy(state: ClearDialogState): boolean {
  return state.open && state.phase === 'confirming'
}

export function canDismissClear(state: ClearDialogState): boolean {
  return state.open && state.phase !== 'confirming'
}

export function isClearDismissDisabled(state: ClearDialogState): boolean {
  return !canDismissClear(state)
}

/** The only token a confirm may use: the live preview's own token, never a stale one. */
export function clearPreviewToken(state: ClearDialogState): string | null {
  if (!state.open || !state.preview || !state.previewToken) return null
  return previewTokenOf(state.preview) === state.previewToken ? state.previewToken : null
}

export function canConfirmClear(state: ClearDialogState): boolean {
  return state.open
    && state.phase === 'ready'
    && !!state.preview
    && state.preview.empty !== true
    && !state.previewError
    && clearPreviewToken(state) !== null
}

export function isClearConfirmDisabled(state: ClearDialogState): boolean {
  return !canConfirmClear(state)
}

/** True when a visible notice is asking the user to confirm the current preview again. */
export function needsClearReconfirm(state: ClearDialogState): boolean {
  return state.open && state.reconfirm === true && state.notice !== null
}

/** True only if a response token still belongs to the open dialog and its session. */
export function isCurrentClearResponse(state: ClearDialogState, generation: number, sessionId: string): boolean {
  return isCurrent(state, generation, sessionId)
}

export function clearPreviewErrorText(error: string | null | undefined, t: Translate, refreshed = false): string {
  if (error === 'invalid-preview' || error === 'scope-mismatch') return t('clear.preview.invalid')
  const key = refreshed ? 'clear.preview.refreshFailed' : 'clear.preview.failed'
  return formatClearMessage(t(key), { error: error ?? '' })
}

/** Visible re-confirmation sentence for a 409 notice (empty string when none). */
export function clearNoticeMessage(state: ClearDialogState, t: Translate): string {
  if (state.notice === 'scope-expanded') return t('clear.notice.expanded')
  if (state.notice === 'preview-invalid') return t('clear.notice.invalid')
  return ''
}

export function formatClearMessage(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (params[key] !== undefined ? String(params[key]) : match))
}

export function clearPreviewAffected(preview: ClearPreviewResponse | null | undefined): number {
  if (!preview) return 0
  const n = Number(preview.affectedSessions)
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0
}

function nonNegInt(value: unknown): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null
}

export interface ClearResultSummary {
  kind: 'cleared' | 'clearedReduced' | 'runtimeOnly' | 'empty'
  removed: number
  clearedRuntime: number
  /** Exact affected-session count only when the server fields allow it (non-reduced cleared); null otherwise. */
  affectedSessions: number | null
  plannedSessions: number | null
  previewAffectedSessions: number | null
  scopeReduced: boolean
  messageKey:
    | 'clear.result.cleared'
    | 'clear.result.clearedNoSessions'
    | 'clear.result.clearedReduced'
    | 'clear.result.clearedReducedNoRuntime'
    | 'clear.result.runtimeOnly'
    | 'clear.result.empty'
  params: Record<string, string | number>
}

/**
 * Derive the result sentence strictly from the server's clear response:
 * - removed>0: affected sessions come from the consumed preview's
 *   `previewAffectedSessions` (authoritative, includes runtime-only sessions),
 *   falling back to the in-dialog preview when the old host omitted it, and
 *   never less than the distinct removedSessionIds / cleared runtime count.
 *   The two numbers are shown as-is when they differ; affected is never assumed
 *   to equal removed.
 * - removed>0 && scopeReduced: some originally previewed sessions were already
 *   cleared elsewhere. The original preview count must NOT be presented as
 *   "N sessions cleared"; the sentence says only the still-affected part was
 *   cleared and the detail gives the real removed/runtime/planned numbers.
 * - removed===0 && clearedRuntimeSessions>0: an actual cleanup of in-memory
 *   runtimes (no stored cache entries) — never "没有可清理的缓存".
 * - removed===0 && runtime===0: no cache to clear (old message preserved).
 */
export function clearResultSummary(result: ClearCacheResult, preview?: ClearPreviewResponse | null): ClearResultSummary {
  const rawRemoved = Number(result?.removed)
  const removed = Number.isFinite(rawRemoved) ? Math.max(0, Math.trunc(rawRemoved)) : 0
  const clearedRuntime = nonNegInt(result?.clearedRuntimeSessions) ?? 0
  const plannedSessions = nonNegInt(result?.plannedSessions)
  const resultPreviewAffected = nonNegInt(result?.previewAffectedSessions)
  const scopeReduced = result?.scopeReduced === true
  const base = { removed, clearedRuntime, plannedSessions, previewAffectedSessions: resultPreviewAffected, scopeReduced }

  if (removed === 0 && clearedRuntime === 0) {
    return { ...base, kind: 'empty', affectedSessions: null, messageKey: 'clear.result.empty', params: { removed: 0 } }
  }
  if (removed === 0) {
    return { ...base, kind: 'runtimeOnly', affectedSessions: null, messageKey: 'clear.result.runtimeOnly', params: { runtime: clearedRuntime } }
  }
  if (scopeReduced) {
    const withRuntime = clearedRuntime > 0
    return {
      ...base,
      kind: 'clearedReduced',
      affectedSessions: null,
      messageKey: withRuntime ? 'clear.result.clearedReduced' : 'clear.result.clearedReducedNoRuntime',
      params: withRuntime ? { removed, runtime: clearedRuntime } : { removed },
    }
  }
  let previewAffected = 0
  if (resultPreviewAffected !== null) {
    previewAffected = resultPreviewAffected
  } else if (preview && Number.isFinite(Number(preview.affectedSessions)) && Number(preview.affectedSessions) > 0) {
    const sameScope = result.scope !== undefined && preview.scope === result.scope
    const sameSession = !result.sessionId || !preview.sessionId || preview.sessionId === result.sessionId
    if (sameScope && sameSession) previewAffected = Math.trunc(Number(preview.affectedSessions))
  }
  let idsAffected: number | null = null
  if (Array.isArray(result.removedSessionIds)) {
    const unique = new Set(result.removedSessionIds.filter((id): id is string => typeof id === 'string' && id.trim() !== ''))
    idsAffected = unique.size
  }
  const lower = Math.max(idsAffected ?? 0, clearedRuntime)
  let affected: number | null = null
  if (previewAffected > 0) affected = Math.max(previewAffected, lower)
  else if (lower > 0) affected = lower
  if (affected !== null && affected > 0) {
    return {
      ...base, kind: 'cleared', affectedSessions: affected,
      messageKey: 'clear.result.cleared', params: { removed, affected },
    }
  }
  return { ...base, kind: 'cleared', affectedSessions: null, messageKey: 'clear.result.clearedNoSessions', params: { removed } }
}

/** Localized main result sentence, with real numbers only. */
export function clearResultMessage(result: ClearCacheResult, preview: ClearPreviewResponse | null | undefined, t: Translate): string {
  const summary = clearResultSummary(result, preview)
  return formatClearMessage(t(summary.messageKey), summary.params)
}

/**
 * Optional truthful details: scope-reduced note with real numbers, runtime
 * cleared alongside cache entries, and the legacy "preview saw cache, server
 * removed 0" explanation (only when the scope was not reduced).
 */
export function clearResultDetail(result: ClearCacheResult, preview: ClearPreviewResponse | null | undefined, t: Translate): string {
  const summary = clearResultSummary(result, preview)
  const parts: string[] = []
  if (summary.scopeReduced) {
    const planned = summary.plannedSessions ?? summary.previewAffectedSessions
    const previewAffected = summary.previewAffectedSessions ?? summary.plannedSessions
    if (planned !== null && previewAffected !== null) {
      parts.push(formatClearMessage(t('clear.result.scopeReduced'), {
        planned, previewAffected, removed: summary.removed, runtime: summary.clearedRuntime,
      }))
    } else {
      parts.push(formatClearMessage(t('clear.result.scopeReducedNoPlan'), {
        removed: summary.removed, runtime: summary.clearedRuntime,
      }))
    }
  }
  if (summary.kind === 'cleared' && summary.clearedRuntime > 0 && !summary.scopeReduced) {
    parts.push(formatClearMessage(t('clear.result.runtimeAlso'), { runtime: summary.clearedRuntime }))
  }
  if (summary.kind === 'empty' && !summary.scopeReduced) {
    const previewAffected = clearPreviewAffected(preview)
    if (previewAffected > 0) parts.push(formatClearMessage(t('clear.result.emptyDetail'), { n: previewAffected }))
  }
  return parts.join(' ')
}

/**
 * Locale-aware toast text for a diagnostics export attempt. Only a completed
 * anchor click yields "已请求导出…"; blocked/failed never claim the file was
 * saved or exported.
 */
export function diagnosticsToastMessage(outcome: DownloadOutcome, t: Translate): string {
  if (outcome.status === 'requested') return t('diagnostics.requested')
  const base = t(outcome.status === 'blocked' ? 'diagnostics.blocked' : 'diagnostics.failed')
  const reason = outcome.reason
  if (!reason) return base
  const mappedKey = `diagnostics.reason.${reason}`
  const mapped = t(mappedKey)
  const detail = mapped !== mappedKey ? mapped : reason
  return formatClearMessage(t('diagnostics.withReason'), { base, reason: detail })
}
