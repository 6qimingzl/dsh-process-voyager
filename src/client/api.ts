import {readLiveSemanticSnapshot} from '../core/summarizer/semanticRequest.ts'
import {commandClock,rememberCommandFeed} from './commandReceipt.ts'
import {BUILD_ID,validBuildIdentity} from '../core/buildIdentity.ts'
import type {
  EvidenceResponse, PluginPreferences, SnapshotResponse, SessionPreferencePatch, SessionPreferenceView, DefaultPreferenceView, SummaryModelSelection, SummaryModelStatus, SummaryModelCatalog,
} from '../core/types.ts'
import {redactSecrets} from '../core/redact.ts'
import {SESSION_PREFERENCE_KEYS, type SessionPreferenceKey} from '../core/types.ts'
import { downloadJsonFile, type DownloadOutcome } from './runtime.ts'
import type { NarrativeCapabilityView, NarrativeStatus } from './summaryMode.ts'

export const API_BASE = '/dsh-process-voyager/api'

/**
 * Structured HTTP failure. `message` stays human-readable (the server's
 * `error` string when present); `status`, optional `code` and the parsed
 * `body` survive so callers such as the clear flow can react to a 409
 * `scope-expanded` payload instead of flattening it to a generic error.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly body?: unknown
  constructor(message: string, status: number, code?: string, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.body = body
  }
}

const modernPreferenceRoute=(path:string)=>/^\/(?:health|budget|models\/(?:list|check|trial|resume)|preferences\/(?:defaults|session(?:\/reset)?))(?:\?|$)/.test(path)
const mismatch='插件界面与正在运行的 DSH 宿主的接口不一致。请先完成手头任务，再正常退出并重新打开 DSH。'
const versionMismatch=(host:unknown)=>new ApiError(validBuildIdentity(host)
  ?'插件界面和正在运行的 DSH 不是同一构建。请先完成手头任务，再正常退出并重新打开 DSH。'
  :'正在运行的 DSH 没有报告可核对的构建版本。请先完成手头任务，再正常退出并重新打开 DSH。',
  409,'host-interface-unavailable',{buildMismatch:true,hostBuildId:validBuildIdentity(host)?host:undefined})
const dict=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const knownConflict:Record<string,string>={
  'preferences-conflict':'这些设置已被另一个窗口更改。本次没有覆盖，请重新读取后再决定。',
  'participation-confirmation-stale':'模型路线、范围或额度已变化，未保存本次设置。请重新读取后确认。',
  'participation-route-unknown':'还无法确认此会话跟随的 DSH 模型。请等待模型信息出现，或在设置中选择概括模型。本次未改设置，也未发起模型调用。',
  'preferences-read-required':'本次设置缺少已读取的原值。请重新读取后再保存。',
  'profile-writer-busy':'此配置正在由另一个窗口写入。本次没有覆盖，请稍后重新读取。',
}
function safePublicMessage(value:unknown):string|undefined{
  if(typeof value!=='string'||value.length>1200||/[<>\x00-\x08\x0c\x0e-\x1f]/.test(value)||/\bat\s+(?:[A-Za-z_$]+\.|file:|node:)|^\s*[\[{]/.test(value))return
  // Only short plain user-facing explanations, never stack, URL query/authority, file path,
  // token, opaque identifier, or arbitrary embedded JSON. Keep separate control codes.
  const x=redactSecrets(value).replace(/.{0,2}…\[REDACTED\]/g,'[REDACTED]').replace(/\b(?:https?|file):\/\/[^\s，。；]+/gi,'[地址已省略]')
    .replace(/(?:[A-Za-z]:[\\/]|\\\\|\/(?:home|Users|tmp|var)\/)[^\s，。；]+/g,'[路径已省略]')
    .replace(/\b[A-Za-z0-9_./+=-]{36,}\b/g,'[标识已省略]').replace(/\s+/g,' ').trim()
  return x?Array.from(x).slice(0,220).join(''):undefined
}
function safeCode(v:unknown):string|undefined{return typeof v==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(v)&&redactSecrets(v)===v?v:undefined}
async function boundedFailure(res:Response):Promise<string>{
  if(Number(res.headers?.get?.('content-length')??0)>65536){void res.body?.cancel?.().catch(()=>{});return ''}
  const reader=res.body?.getReader?.()
  if(!reader)return (await res.text()).slice(0,65536)
  const dec=new TextDecoder();let out='',n=0
  try{for(;;){const x=await reader.read();if(x.done)return out+dec.decode();n+=x.value.byteLength;if(n>65536){await reader.cancel();return ''}out+=dec.decode(x.value,{stream:true})}}finally{reader.releaseLock()}
}
async function requestJson<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  const method=(init.method??'GET').toUpperCase()
  // A fresh host capability read precedes every mutation, activation or model trial.
  // POST directory/check are observational and never dispatch on this contract.
  if(method!=='GET'&&method!=='HEAD'&&path!=='/models/list'&&path!=='/models/check'&&path!=='/panel/leave')await getPreferenceHostCapabilities(signal)
  const res = await fetch(`${API_BASE}${path}`, {
    ...init, credentials: 'same-origin', signal,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
  })
  const text = res.ok?await res.text():await boundedFailure(res)
  let data: unknown = undefined
  try { data = text && (res.ok||text.length<=65536) ? JSON.parse(text) : undefined } catch { /* Never surface raw HTML or transport stacks. */ }
  if (!res.ok) {
    const rec=dict(data)?data:{}, code=safeCode(rec.code), describe=[rec.message,rec.reason,rec.error].map(safePublicMessage).filter((v):v is string=>!!v)
    const missing=res.status===404&&modernPreferenceRoute(path)&&(!code||['not-found','unknown-route','route-not-found'].includes(code))
    const fallback=res.status===403?'此操作限当前配置的所有者使用，宿主未授权本次请求。':res.status===401?'当前宿主会话尚未通过身份验证，请从 DSH 正常打开。':res.status===409?'宿主拒绝了本次变更，请重新读取状态后再处理。':`HTTP ${res.status}`
    const publicCode=missing?'host-interface-unavailable':code
    const human=describe.find(v=>!/^HTTP \d{3}$|^(?:forbidden|conflict|unauthorized|error|not found)$/i.test(v))
    const message=missing?mismatch:code&&Object.hasOwn(knownConflict,code)?knownConflict[code]:human??fallback
    const body:Record<string,unknown>={error:message,...(publicCode?{code:publicCode}:{})}
    // Stable reason codes only; never carry arbitrary server text or records
    // into a localized control when a budget changes after its last snapshot.
    if(path==='/re-summary'&&method==='POST'&&res.status===409&&code==='summary-budget-stopped'){
      const reason=rec.budgetReason==='unverified-child-root'?'unverified-session':rec.budgetReason
      if(typeof reason==='string'&&['output-limit','unknown-request-limit','interrupted-unsettled','storage-unavailable','unverified-session','profile-writer-unavailable'].includes(reason))body.budgetReason=reason
    }
    // Only the clear preview's existing, one-operation token/contract may cross this
    // error boundary. A peer, API key, debug record or settings from a different scope never does.
    if(path==='/clear-cache'&&code==='scope-expanded'&&res.status===409&&dict(rec.preview)&&
      (rec.preview.scope==='session'||rec.preview.scope==='all')&&isClearPreviewResponse(rec.preview,rec.preview.scope)){
      const v=rec.preview, preview:Record<string,unknown>={}
      for(const key of ['ok','scope','sessionId','runtimeSessions','storedSessions','affectedSessions','affectedSessionIds','empty','willDelete','mayResumeCost','previewToken','expiresAt'])if(Object.hasOwn(v,key))preview[key]=v[key]
      body.preview=preview
    }
    throw new ApiError(message,res.status,publicCode,body)
  }
  return data as T
}

// The polling hook owns the lifetime of each displayed snapshot. An HTTP
// request in flight is not itself a revocation of the current short grant.
export async function getSnapshot(sessionId:string,panelOpen:boolean,signal?:AbortSignal,interacted=false):Promise<SnapshotResponse>{
  // An old passive snapshot may still mix in unverified AI annotations. Do not even fetch
  // it here: no stale summaries, new lease or writes. We cannot cancel a pre-existing
  // lease in a different (legacy) process; it will follow that host's own lifetime rules.
  const commandStart=commandClock()
  const cap=await getPreferenceHostCapabilities(signal)
  // No active invitation before a matching host can issue the native read grant.
  // A successful legacy health response is not permission to fall back to its
  // unscoped panelOpen=1 route.
  if(panelOpen&&validBuildIdentity(BUILD_ID)&&cap.sessionSemanticOnce!==1)throw new ApiError(mismatch,409,'host-interface-unavailable')
  const useSemantic=panelOpen&&cap.sessionSemanticOnce===1&&cap.buildId===BUILD_ID&&validBuildIdentity(cap.buildId)
  const snapshot=useSemantic?await readLiveSemanticSnapshot(sessionId,BUILD_ID,signal,()=>!signal?.aborted,undefined,interacted):await requestJson<SnapshotResponse>(`/snapshot?sessionId=${encodeURIComponent(sessionId)}&panelOpen=${panelOpen?'1':'0'}`,panelOpen&&cap.buildId===BUILD_ID&&validBuildIdentity(cap.buildId)?{headers:{'x-dsv-command-view':BUILD_ID,...(interacted?{'x-dsv-panel-intent':'interact'}:{})}}:{},signal)
  // Scoped note witnesses are consumed by the authenticated reader only; never retain an ambient copy.
  delete snapshot.semanticNoteProof
  delete snapshot.localReadingNoteProof
  delete snapshot.localReadingDelivery
  if(!useSemantic){if(snapshot.journey)delete snapshot.journey.semanticNarrative;delete snapshot.semanticDelivery;delete snapshot.semanticTrialOnce}
  if(panelOpen&&!signal?.aborted)rememberCommandFeed(snapshot,sessionId,cap.buildId,commandStart)
  return Object.assign(snapshot,{hostBuildId:cap.buildId,participationCapability:cap.aiParticipation})
}

export async function getEvidence(sessionId: string, unitId: string, signal?: AbortSignal): Promise<EvidenceResponse> {
  await getPreferenceHostCapabilities(signal)
  return requestJson<EvidenceResponse>(`/evidence?sessionId=${encodeURIComponent(sessionId)}&unitId=${encodeURIComponent(unitId)}`, {}, signal)
}

// Keep old call sites type-compatible while failing closed: no canonical or fallback write to /preferences.
export async function postPreferences(_patch:Partial<PluginPreferences>,_signal?:AbortSignal):Promise<{preferences:PluginPreferences}>{
  throw new ApiError(knownConflict['preferences-read-required'],409,'preferences-read-required')
}

export function ackCatchUp(sessionId: string, toSeq: number, signal?: AbortSignal): Promise<{ ok: boolean }> {
  return requestJson(`/catchup/ack`, { method: 'POST', body: JSON.stringify({ sessionId, toSeq }) }, signal)
}

export type ReSummaryResult = { accepted: boolean; reason?: string }

export function requestReSummary(sessionId: string, signal?: AbortSignal): Promise<ReSummaryResult> {
  return requestJson(`/re-summary`, { method: 'POST', body: JSON.stringify({ sessionId }) }, signal)
}

export function postPanelLeave(sessionId: string, signal?:AbortSignal): Promise<{ ok: boolean }> {
  return requestJson(`/panel/leave`, { method: 'POST', body: JSON.stringify({ sessionId }) },signal)
}

export type ClearScope = 'all' | 'session'

/** GET /clear-preview response (b1 host contract). */
export interface ClearPreviewResponse {
  ok: boolean
  scope: ClearScope
  sessionId?: string
  runtimeSessions: number
  storedSessions: number
  affectedSessions: number
  affectedSessionIds?: string[]
  empty: boolean
  willDelete: string
  mayResumeCost: boolean
  /** Single-use random token bound to this preview's exact target set. */
  previewToken: string
  /** Epoch ms after which the preview/token is rejected by the host. */
  expiresAt?: number
}

/** POST /clear-cache response; extended fields are optional for older hosts. */
export interface ClearCacheResult {
  ok: boolean
  removed: number
  scope?: ClearScope
  sessionId?: string
  removedSessionIds?: string[]
  empty?: boolean
  /** Runtimes actually aborted/dropped by this commit (within the previewed plan). */
  clearedRuntimeSessions?: number
  /** Size of the exact target set stored in the previewed plan. */
  plannedSessions?: number
  /** `affectedSessions` reported by the preview that issued the confirmed token. */
  previewAffectedSessions?: number
  /** True when part of the originally previewed scope was already gone at commit time. */
  scopeReduced?: boolean
}

/** A 409 from /clear-cache: keeps status/code/message and the fresh expanded preview. */
export class ClearScopeError extends ApiError {
  readonly preview?: ClearPreviewResponse
  constructor(message: string, status: number, code: string | undefined, body: unknown, preview?: ClearPreviewResponse) {
    super(message, status, code, body)
    this.name = 'ClearScopeError'
    this.preview = preview
  }
}

/**
 * Validate the parts of a clear preview the UI depends on: `ok: true`, the
 * scope actually requested, and a non-empty string `previewToken`. Counts are
 * sanitized by the copy helpers, never invented here.
 */
export function isClearPreviewResponse(value: unknown, scope: ClearScope): value is ClearPreviewResponse {
  if (!value || typeof value !== 'object') return false
  const p = value as Partial<ClearPreviewResponse>
  if (p.ok !== true) return false
  if (p.scope !== scope) return false
  if (typeof p.previewToken !== 'string' || p.previewToken.trim() === '') return false
  return true
}

/**
 * Read what a clear would affect (scope, counts, what is deleted, whether model
 * costs may recur) WITHOUT deleting anything. Session scope binds sessionId.
 */
export function getClearPreview(scope: ClearScope, sessionId?: string, signal?: AbortSignal): Promise<ClearPreviewResponse> {
  const query = [`scope=${encodeURIComponent(scope)}`]
  if (sessionId) query.push(`sessionId=${encodeURIComponent(sessionId)}`)
  return requestJson<ClearPreviewResponse>(`/clear-preview?${query.join('&')}`, {}, signal).then((data) => {
    const raw: unknown = data
    if (isClearPreviewResponse(raw, scope)) return raw
    const rec = raw && typeof raw === 'object' ? raw as { ok?: unknown; scope?: unknown } : undefined
    if (rec && rec.ok === true && rec.scope !== undefined && rec.scope !== scope) {
      throw new ApiError('清理预览范围不一致', 200, undefined, raw)
    }
    throw new ApiError('清理预览无效', 200, undefined, raw)
  })
}

/**
 * Execute a real clear. Validates the response envelope so callers never show
 * a success result or count from a malformed body. The request is only sent
 * when the user explicitly confirms in the dialog AND presents the preview
 * token issued for the current preview. A missing token never falls back to a
 * token-less (old) or all-scope request; the body always carries the token.
 */
export async function clearCache(scope: ClearScope, sessionId: string | undefined, previewToken: string, signal?: AbortSignal): Promise<ClearCacheResult> {
  if (typeof previewToken !== 'string' || previewToken.trim() === '') {
    throw new ApiError('previewToken required', 0)
  }
  if (scope === 'session' && (typeof sessionId !== 'string' || sessionId === '')) {
    throw new ApiError('sessionId required', 0)
  }
  const body: Record<string, unknown> = { scope }
  if (scope === 'session') body.sessionId = sessionId
  body.previewToken = previewToken
  let data: ClearCacheResult
  try {
    data = await requestJson<ClearCacheResult>(`/clear-cache`, { method: 'POST', body: JSON.stringify(body) }, signal)
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    let preview: ClearPreviewResponse | undefined
    const rawPreview = e.body && typeof e.body === 'object' ? (e.body as { preview?: unknown }).preview : undefined
    if (e.status === 409 && e.code === 'scope-expanded' && isClearPreviewResponse(rawPreview, scope)) preview = rawPreview
    throw new ClearScopeError(e.message, e.status, e.code, e.body, preview)
  }
  if (!data || typeof data !== 'object' || data.ok !== true) {
    const errBody = data as unknown as { error?: unknown } | null | undefined
    const message = errBody && typeof errBody.error === 'string' ? errBody.error : '清理结果无效'
    throw new ApiError(message, 200, undefined, data)
  }
  if (typeof data.removed !== 'number' || !Number.isFinite(data.removed)) throw new ApiError('清理结果无效', 200, undefined, data)
  return data
}

/**
 * Fetch the redacted diagnostics document and ask the browser to download it.
 * Always returns a truthful outcome: requested (anchor click only — the user
 * must confirm the file in Downloads), blocked (no download capability) or
 * failed (request/empty/invalid/serialization/objectURL/click error).
 * Nothing is downloaded when the response is empty or the request fails.
 */
export async function downloadDiagnostics(signal?:AbortSignal, sourceSurface?:HTMLElement|null): Promise<DownloadOutcome> {
  let data: unknown
  try {
    data = await requestJson<unknown>(`/diagnostics`,{},signal)
    if(signal?.aborted)return {status:'failed',reason:'cancelled'}
  } catch (e) {
    const message = e instanceof Error && e.message ? e.message : 'request-failed'
    return { status: 'failed', reason: message }
  }
  if (data === null || data === undefined || (typeof data === 'string' && data.trim() === '')) {
    return { status: 'failed', reason: 'empty-diagnostics' }
  }
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { status: 'failed', reason: 'invalid-diagnostics' }
  }
  if (Object.keys(data as Record<string, unknown>).length === 0) {
    return { status: 'failed', reason: 'empty-diagnostics' }
  }
  let text: string | undefined
  try {
    text = JSON.stringify(data, null, 2)
  } catch {
    return { status: 'failed', reason: 'serialize-failed' }
  }
  if (typeof text !== 'string' || text.length === 0) return { status: 'failed', reason: 'invalid-diagnostics' }
  let filename = 'dsh-process-voyager-diagnostics.json'
  try {
    filename = `dsh-process-voyager-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  } catch { /* keep fallback */ }
  if(signal?.aborted)return {status:'failed',reason:'cancelled'}
  return downloadJsonFile(filename, text, sourceSurface)
}

/** Model discovery and connection checks are explicit and never generate text. */
export function listSummaryModels(sessionId: string | undefined, selection: SummaryModelSelection, signal?: AbortSignal, providerFilter?: string): Promise<SummaryModelCatalog> {
  return requestJson('/models/list', { method: 'POST', body: JSON.stringify({ sessionId, selection, ...(providerFilter === undefined ? {} : {providerFilter}) }) }, signal)
}
export function checkSummaryModel(sessionId: string | undefined, selection: SummaryModelSelection, signal?: AbortSignal): Promise<SummaryModelStatus> {
  return requestJson('/models/check', { method: 'POST', body: JSON.stringify({ sessionId, selection }) }, signal)
}
export type TrialMode = 'protocol'|'quality'|'capability'
export type TrialModelStatus = SummaryModelStatus & {
  sample?: string
  quality?:{status:string;structure:string;facts:string;useful:boolean;reasonCodes:string[]}
  /** Capability evidence (mode 'capability'); older hosts omit it. */
  capability?: NarrativeCapabilityView
  /** Effective narrative after the trial, when the host reports it. */
  narrative?: NarrativeStatus
}
export function trialSummaryModel(sessionId: string, selection: SummaryModelSelection, signal?: AbortSignal, mode: TrialMode = 'protocol'): Promise<TrialModelStatus> {
  if(signal?.aborted)return Promise.reject(new DOMException('Trial cancelled','AbortError'))
  const trialId=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
  // Some host bridges detach browser cancellation from the running inference.
  // Cancel precisely this operation; an old tab cannot cancel a later trial.
  const cancel=()=>{void requestJson('/models/trial/cancel',{method:'POST',keepalive:true,body:JSON.stringify({sessionId,trialId})}).catch(()=>{})}
  signal?.addEventListener('abort',cancel,{once:true})
  return requestJson<TrialModelStatus>('/models/trial',{method:'POST',body:JSON.stringify({sessionId,selection,mode,confirmed:true,trialId})},signal)
    .finally(()=>signal?.removeEventListener('abort',cancel))
}
export function resumeSummaryRoute(sessionId: string, selection: SummaryModelSelection, protocol: 'summary'|'child-selection'|'self-check', signal?: AbortSignal): Promise<{ok: boolean}> {
  return requestJson('/models/resume', { method: 'POST', body: JSON.stringify({ sessionId, selection, protocol, confirmed: true }) }, signal)
}
export function setOutputBudget(sessionId: string, outputLimit: number | null, signal?: AbortSignal): Promise<{ok: boolean}> {
  return requestJson('/budget', { method: 'POST', body: JSON.stringify({ sessionId, outputLimit }) }, signal)
}
// Explicitly separate profile defaults and per-conversation controls. These requests never open a summary panel.
export type DefaultPreferenceExpected=Partial<Record<keyof PluginPreferences,unknown>>
export type SessionPreferenceExpected=Partial<Record<SessionPreferenceKey,{override:unknown;effective:unknown}>>
export interface PreferenceHostCapabilities {aiParticipation?:1;sessionSemanticOnce?:1;scopedPreferencesCAS:1;profileWriter:1;wireRevision?:'r11.2';buildId?:string}
/** Read-only, always consult the currently running host rather than a client/package version. */
export async function getPreferenceHostCapabilities(signal?:AbortSignal):Promise<PreferenceHostCapabilities>{
  const h=await requestJson<unknown>('/health',{},signal)
  // Check the running host, not the package on disk. The real production build
  // identity is required even if an older host implements all preference APIs.
  // Keep actual network errors/HTTP denial distinct from a valid but mismatched host.
  if(dict(h)&&h.ok===true&&validBuildIdentity(BUILD_ID)&&(!validBuildIdentity(h.buildId)||h.buildId!==BUILD_ID))throw versionMismatch(h.buildId)
  if(!dict(h)||h.ok!==true||!dict(h.capabilities)||h.capabilities.scopedPreferencesCAS!==1||h.capabilities.profileWriter!==1)
    throw new ApiError(mismatch,409,'host-interface-unavailable')
  return {scopedPreferencesCAS:1,profileWriter:1,...(h.capabilities.aiParticipation===1?{aiParticipation:1 as const}:{}),...(h.capabilities.sessionSemanticOnce===1?{sessionSemanticOnce:1 as const}:{}),...(validBuildIdentity(h.buildId)?{buildId:h.buildId}:{}),...(h.wireRevision==='r11.2'?{wireRevision:'r11.2' as const}:{})}
}
/** A read-only confirmation receipt. Keep the exact CAS baseline/patch used
 * to prepare it; confirmation never fetches a replacement token at commit. */
export type PreparedPreferenceConfirmation={
 scope:'session'|'profile';sessionId?:string;patch?:SessionPreferencePatch|Partial<PluginPreferences>;expected:SessionPreferenceExpected|DefaultPreferenceExpected;reset?:true;
 rememberScope?:string;confirmationScope:string;expiresAt:number;route:{selection:SummaryModelSelection;actualProvider?:string;actualModel?:string};budget:{outputLimit:number|null;spent?:number;stopped?:boolean;scope:'root'|'per-session'};participation?:string
}
export async function preparePreferenceConfirmation(input:{scope:'session'|'profile';sessionId?:string;patch?:SessionPreferencePatch|Partial<PluginPreferences>;expected:SessionPreferenceExpected|DefaultPreferenceExpected;reset?:true},signal?:AbortSignal):Promise<PreparedPreferenceConfirmation>{
 const started=Date.now()
 const v=await requestJson<unknown>('/preferences/confirmation',{method:'POST',body:JSON.stringify(input)},signal)
 if(!dict(v)||v.ok!==true||v.scope!==input.scope||(input.scope==='session'&&v.sessionId!==input.sessionId)||typeof v.confirmationScope!=='string'||!/^[a-f0-9]{64}$/.test(v.confirmationScope)||typeof v.expiresInMs!=='number'||!Number.isFinite(v.expiresInMs)||v.expiresInMs<=0||v.expiresInMs>60000||!dict(v.route)||!dict(v.route.selection)||!['follow','configured','local'].includes(String(v.route.selection.mode))||!dict(v.budget)||!['root','per-session'].includes(String(v.budget.scope))||!(v.budget.outputLimit===null||typeof v.budget.outputLimit==='number'&&Number.isSafeInteger(v.budget.outputLimit)&&v.budget.outputLimit>0))throw new ApiError(knownConflict['participation-confirmation-stale'],409,'participation-confirmation-stale')
 return {...input,rememberScope:typeof v.rememberScope==="string"&&/^[a-f0-9]{64}$/.test(v.rememberScope)?v.rememberScope:undefined,confirmationScope:v.confirmationScope,expiresAt:started+v.expiresInMs,route:v.route as PreparedPreferenceConfirmation['route'],budget:v.budget as PreparedPreferenceConfirmation['budget'],participation:typeof v.participation==='string'?v.participation:undefined}
}

function realExpected(raw:unknown,keys:readonly string[],session:boolean):Record<string,unknown>{
  if(!dict(raw)||typeof raw.addEventListener==='function'||keys.length===0||Object.keys(raw).length!==keys.length||
    !keys.every(k=>Object.hasOwn(raw,k)&&raw[k]!==undefined&&(!session||(dict(raw[k])&&Object.hasOwn(raw[k],'override')&&Object.hasOwn(raw[k],'effective')&&raw[k].override!==undefined&&raw[k].effective!==undefined))))
    throw new ApiError(knownConflict['preferences-read-required'],409,'preferences-read-required')
  return raw
}
export async function getDefaultPreferences(signal?:AbortSignal):Promise<DefaultPreferenceView>{
  const view=await requestJson<DefaultPreferenceView>('/preferences/defaults',{},signal)
  if(!dict(view)||view.scope!=='profile'||!dict(view.preferences))throw new ApiError(mismatch,409,'host-interface-unavailable')
  return view
}
export async function patchDefaultPreferences(patch:Partial<PluginPreferences>,expected?:DefaultPreferenceExpected|AbortSignal,signal?:AbortSignal,confirmed=false,confirmationScope?:string):Promise<DefaultPreferenceView>{
  if(Object.hasOwn(patch,'cacheRetention'))throw new ApiError('更改缓存保留策略须单独再次确认，未更改设置。',409,'retention-confirmation-required')
  const prior=realExpected(expected,Object.keys(patch),false)
  return requestJson('/preferences/defaults',{method:'POST',body:JSON.stringify({patch,expected:prior,...(confirmed?{confirmed:true,...(confirmationScope?{confirmationScope}:{})}:{})})},signal)
}
/** Only the UI's separate confirmed-retention action may call this; never mix with another preference. */
export async function patchCacheRetention(next:PluginPreferences['cacheRetention'],expected:PluginPreferences['cacheRetention'],signal?:AbortSignal):Promise<DefaultPreferenceView>{
  // Do not invent an unknown mode. The host validates the actual fixed contract and the read value again.
  if(!['follow_session','ttl_count','memory_only'].includes(next)||!['follow_session','ttl_count','memory_only'].includes(expected))
    throw new ApiError(knownConflict['preferences-read-required'],409,'preferences-read-required')
  return requestJson('/preferences/defaults',{method:'POST',body:JSON.stringify({patch:{cacheRetention:next},expected:{cacheRetention:expected},confirmed:true})},signal)
}
export async function getSessionPreferences(sessionId:string,signal?:AbortSignal):Promise<SessionPreferenceView>{
  const view=await requestJson<SessionPreferenceView>('/preferences/session?sessionId='+encodeURIComponent(sessionId),{},signal)
  if(!dict(view)||view.scope!=='session'||view.sessionId!==sessionId||!dict(view.preferences)||!dict(view.overrides))throw new ApiError(mismatch,409,'host-interface-unavailable')
  return view
}
export async function patchSessionPreferences(sessionId:string,patch:SessionPreferencePatch,expected?:SessionPreferenceExpected|AbortSignal,signal?:AbortSignal,confirmed=false,confirmationScope?:string):Promise<SessionPreferenceView>{
  const prior=realExpected(expected,Object.keys(patch),true)
  return requestJson('/preferences/session',{method:'POST',body:JSON.stringify({sessionId,patch,expected:prior,...(confirmed?{confirmed:true,...(confirmationScope?{confirmationScope}:{})}:{})})},signal)
}
export async function resetSessionPreferences(sessionId:string,expected?:SessionPreferenceExpected|AbortSignal,signal?:AbortSignal,confirmationScope?:string):Promise<SessionPreferenceView>{
  const prior=realExpected(expected,SESSION_PREFERENCE_KEYS,true)
  return requestJson('/preferences/session/reset',{method:'POST',body:JSON.stringify({sessionId,confirmed:true,expected:prior,...(confirmationScope?{confirmationScope}:{})})},signal)
}
