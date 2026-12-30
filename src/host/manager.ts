import {TurnAudit,auditPrompt,parseAudit} from './storyAudit.ts'
import {readingReplay,rememberReading,retainedReadings,mergeReadingArchive} from './readingCache.ts'
import {planStoryLive,nativeStoryTargets,nativeStoryBase} from './storyLive.ts'
import type {StoryFrame} from '../core/story/authorSources.ts'
import {CommandRead,parseCommandScope,maskLegacyCommandField} from './commandRead.ts'
import {BUILD_ID} from '../core/buildIdentity.ts'
import {STORY_READING_DEV} from '../core/story/flag.ts'
import {indexStory as reviewedStoryIndex} from '../core/story/stages.ts'
import {exportReviewedStory,hasReviewedStory} from '../core/story/authorDelivery.ts'
import {snapshotStoryEvidence} from '../core/story/stageEvidence.ts'
import {isolateGenerationReferences,REQUEST_REFERENCE_PROTOCOL} from '../core/summarizer/requestAlias.ts'
import {trialRequiredCoverage} from './capabilityRubric.ts'
import {LaneReadError,LaneViewGate} from './laneRead.ts'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes,createHash } from 'node:crypto'
import {SemanticSessionTrial,type TrialScope} from './semanticSessionTrial.ts'
import {safeSemanticText} from '../core/summarizer/semanticTypes.ts'
import {buildSemanticRequest,exportSemanticDelivery,revokeSemanticRequest} from '../core/summarizer/semanticRequest.ts'
import type {SemanticReadingProtocol,ReadingBlock} from '../core/semanticOnceView.ts'
import {planSemanticReading,planP026SemanticReading,exportP026LocalReading,publicReadingSuffices,readingNoteRefs} from '../core/summarizer/semanticReadingPlan.ts'
import {buildScopedNoteProof} from '../core/semanticNoteProof.ts'
import {participationValue} from '../core/summarizer/p027ValueGate.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  AiSummaryPatch, EvidenceResponse, EvidenceTool, NarrativeCapabilityView, NarrativeLastRun,
  NarrativeStatus, PluginPreferences, ProcessAlert, SessionJourney, SnapshotResponse, SummaryNarrativeMode,
} from '../core/types.ts'
import { DEFAULT_PREFERENCES, PROMPT_VERSION } from '../core/types.ts'
import { JourneyBuilder, seqSignature } from '../core/journey.ts'
import { formatDuration } from '../core/facts.ts'
import {confirmedOperationReceipt,operationFailureOf} from '../core/summarizer/receiptFacts.ts'
import { computeCatchUp } from '../core/catchup.ts'
import { buildDiagnostics } from '../core/diagnostics.ts'
import { GENERATION_PROMPT_VERSION,LIGHT_GENERATION_PROFILES,LIGHT_LEVEL2_GENERATION_PROMPT_VERSION,buildGenerationRequest, lightPromptVersion, p028PromptVersion, resolveOutputBudget, type GenerationRequest } from '../core/summarizer/prompts.ts'
import {
  narrativeBindingKey, evidenceFromTrials, resolveNarrativePlan, BASIC_TRIAL_METHOD, TRIAL_RUBRIC_VERSION, type TrialLength,
  type NarrativeCapabilityEvidence, type NarrativeModePlanResult, type NarrativeTrialOutcome, type ModelCapabilities,
} from '../core/modelCapabilities.ts'
import { CommittedProgress,GenerationCoverage } from '../core/summarizer/scheduler.ts'
import { usageReport, type UsageKind,type UsageMeta,type UsageReceipt,type UsageOutcome } from '../core/usageLedger.ts'
import { UsageStore } from './usageStore.ts'
import {createProfilePaidPrefs,trustedProfileKey} from './profileScope.ts'
import {ProfileWriteLease,LegacyAccountFence} from './writeLease.ts'
import {ConversationPreferences,PreferenceConflict,checkedPreferencePatch,meaningfulPreference,settingSame} from './sessionPreferences.ts'
import {SESSION_PREFERENCE_KEYS,type SessionPreferenceKey} from '../core/types.ts'
import {resolveSummaryModel,listSummaryModels,checkSummaryModel,normalizeSummaryModel,TRIAL_SYSTEM,TRIAL_USER} from './modelRoutes.ts'
import {SubagentCoordinator, type ChildSubmit} from './subagents.ts'
import {RouteControl,routeId,planWireBudget,redundantReview,AdmissionBlocked,type WireProtocol,type BudgetAdmission} from './routeControl.ts'
import { assessGenerationResponse, SummaryParseError, type GenerationQuality, type ParseAllowed } from '../core/summarizer/parser.ts'
import { MIN_MERGE_MS, SummaryScheduler, intervalMsOf, estimateTokensFromChars } from '../core/summarizer/scheduler.ts'
import { redactSecrets, sanitizeBrief } from '../core/redact.ts'
import { computeAlerts, pickPrimaryAlert } from '../core/alerts.ts'
import { PluginStorage, mergePreferences } from './storage.ts'
import { callSummaryModel, type LlmLike, type SummaryCallResult } from './llm.ts'
import {loopbackBase} from './localModel.ts'
import {LocalControlRejection,type LocalControlCode} from './localControl.ts'

export const PLUGIN_VERSION = '0.1.0-beta.6'
export const API_PREFIX = '/dsh-process-voyager/api'
export const PANEL_ACTIVE_TTL_MS = 5_000
/** Deprecated compatibility constant; never measures private content. */
export const RECENT_REASONING_MIN_CHARS = 400
/** Maximum real attempts for one historical turn + reply/coverage version. */
export const BACKFILL_MAX_ATTEMPTS = 3
/** Per-version retry backoff after transient failures (attempt 1, 2, 3). */
export const BACKFILL_RETRY_BACKOFF_MS = [10_000, 30_000, 90_000] as const
/** User-facing description of what clearing the plugin cache does (and does not) delete. */
export const CLEAR_PREVIEW_WILL_DELETE = '将删除本插件为这些会话保存的 AI 摘要/补充历史概括/用量缓存与内存运行态；不会删除聊天记录、会话日志或设置；再次打开可能重新发起 AI 概括（可能产生模型费用）'
/** Lifetime of an in-memory clear preview plan/token (5 minutes). */
export const CLEAR_PREVIEW_TTL_MS = 5 * 60_000
/** Upper bound of outstanding clear preview plans; oldest entries are evicted first. */
export const CLEAR_PREVIEW_MAX_PLANS = 128
/** 409 code for a missing, expired, reused or scope/session-mismatched token. */
export const CLEAR_PREVIEW_INVALID_CODE = 'clear-preview-invalid'
/** 409 code when live affected sessions grew beyond the previewed plan. */
export const CLEAR_PREVIEW_EXPANDED_CODE = 'scope-expanded'
export const CLEAR_PREVIEW_INVALID_MESSAGE = '清理预览已失效，请重新确认范围'
export const CLEAR_PREVIEW_EXPANDED_MESSAGE = '清理范围已变化，请重新确认'

/** One reply/coverage version of a historical backfill target, keyed by `${turnId}:${version}`. */
interface BackfillAttempt {
  attempts: number
  version: string
  lastAt: number
  /** Earliest `now` at which this version may be retried after a transient failure. */
  nextAt?: number
  /** True once a response actually wrote the target turn's summary for this version. */
  succeeded?: boolean
}

interface BackfillTarget {
  turn: SessionJourney['turns'][number]
  key: string
  version: string
  targetSeq: number
}

type ClearScope = 'all' | 'session'

interface ClearResult {
  ok: true
  removed: number
  scope: ClearScope
  sessionId?: string
  removedSessionIds: string[]
  empty: boolean
  /** Runtimes actually aborted and dropped by this commit (within the plan). */
  clearedRuntimeSessions: number
  /** Size of the exact target set stored in the previewed plan. */
  plannedSessions: number
  /** affectedSessions reported by the preview that issued the confirmed token. */
  previewAffectedSessions: number
  /** True when some previewed affected sessions were already gone at commit time. */
  scopeReduced: boolean
}

interface ClearPreviewResult {
  ok: true
  scope: ClearScope
  sessionId?: string
  runtimeSessions: number
  storedSessions: number
  affectedSessions: number
  affectedSessionIds: string[]
  empty: boolean
  willDelete: string
  mayResumeCost: boolean
  /** Random single-use token binding this preview's exact target set. */
  previewToken: string
  /** Epoch ms after which the token is rejected (host clock). */
  expiresAt: number
}

/** Server-only preview plan. The target set never leaves host memory. */
interface ClearPlan {
  scope: ClearScope
  sessionId?: string
  targetIds: Set<string>
  affectedSessions: number
  empty: boolean
  createdAt: number
  expiresAt: number
}

type ClearOutcome =
  | { kind: 'ok'; result: ClearResult }
  | { kind: 'expanded'; preview: ClearPreviewResult }
  | { kind: 'storage-failed' }
  | { kind: 'invalid' }

/** Missing/empty scope keeps the historical "session" default; anything else is invalid. */
function parseClearScope(raw: unknown): ClearScope | undefined {
  if (raw === undefined || raw === null || raw === '') return 'session'
  return raw === 'all' || raw === 'session' ? raw : undefined
}

// Generation is owned by the authorized turn. A UI peer is needed to start
// it, not to keep it alive. No presentation tickets or raw commands live here.
interface TurnTask {
  turn:string
  epoch:number
  native:unknown
  route:string
  signal:AbortSignal
  permit?:Runtime['successfulTrial']
  destination?:string
}
interface Runtime {
  audit?:{queue:TurnAudit;ready:number;send:(signal:AbortSignal,items:import('./storyAudit.ts').Candidate[],valid:()=>boolean)=>Promise<ReturnType<typeof parseAudit>>}

  // An incomplete history read must not erase the durable archive.
  // Only projections verified for this runtime may reach a panel or model.
  readings?:import('../core/types.ts').SavedReading[]
  turnTask?:TurnTask
  requestTask?:TurnTask
  storyArchive?:{epoch:number;turn:string;id:string;life:AbortController;observed:boolean;sent:boolean;pendingFrom?:number}
  /** Negotiated by the current checked-build active owner reader only. No grant or persistence. */
  p026Reader?:AbortSignal
  sessionId: string
  builder: JourneyBuilder
  hydrated: boolean
  hydrating?: Promise<void>
  pendingEvents: any[]
  // Only a cursor, never a buffered protected event. Checked against the
  // authoritative sessionQuery before a newly loaded panel can be published.
  hydrationThrough?: number
  panelVisible: boolean
  lastPanelPollAt: number
  interactionAt?: number
  competingAt?: number
  // Only the displaced live reader can bounce straight back on a near-simultaneous
  // poll. This timestamp is not a lease and never extends a ticket or permission.
  passiveHandoff?: { displaced: AbortSignal; at: number }
  scheduler: SummaryScheduler
  summaryBaseSeq: number
  abort?: AbortController
  eventTimeline: Array<{ seq: number; type: string; time: number }>
  pendingCatchUp: SessionJourney['catchUp']
  lastPersistedSeenSeq: number
  lastPersistedAt: number
  cooldownUntil: number
  consecutiveFailures: number
  /** Start time of the last historical backfill; live-call cadence stays in scheduler.lastCallAt. */
  lastBackfillAt: number
  /**
   * Historical-backfill attempts in this runtime, keyed by
   * `${turnId}:${replyVersion}`. A new late reply / delayed result / coverage
   * seq is a new version with a fresh (bounded) retry budget; a succeeded
   * version that still covers the reply is never selected again.
   */
  backfillAttempts: Map<string, BackfillAttempt>
  /** Kind of the in-flight summary request, so backfill can yield to live work. */
  requestKind?: 'live' | 'backfill' | 'trial'
  committedProgress:CommittedProgress
  lastAttempts:Map<string,number>
  identityConflict?:boolean
  serverHeader?:{id?:string;origin?:string;delegationDepth?:number}
  successfulTrial?:{dest:string;peerSignal:AbortSignal;controlRoute?:string}
  generation: GenerationCoverage
  lastCoalesced?:string
  modelStatus?:SnapshotResponse['modelStatus']
  peer?:any
  revokePeer?:()=>void
  admission?:BudgetAdmission
  accepted:Map<string,string>
  deferred:Set<string>
  lastAttemptSeq?:number
  reviewedKey?:string
  lastEffective?:PluginPreferences
  epoch:number
  suppressedThrough?:number
  /** R4: last actual eligible stage, independent of polling/base coverage. */
  participationSentThrough?:number
  participationStage?:string
  participationReason?:string
  /** Attested by the current resolved route, never inferred from old summary/cache. */
  displayRoute?:{selection:string;provider:string;model:string;destination:string;wireDestination:string;peer:AbortSignal}
  /** R11.4.8 runtime-only capability evidence + the route it was measured on. */
  narrativeEvidence?: NarrativeCapabilityEvidence
  narrativeCapabilityView?: NarrativeCapabilityView
  narrativeBinding?: string
  narrativeCaps?: ModelCapabilities
  lastBindingProbe?:number
  bindingProbeBusy?:boolean
  activeTrial?:{id:string;peer:AbortSignal;ctl:AbortController}
  cancelledTrials?:Map<string,{peer:AbortSignal;at:number}>
  narrativeThinking?: NarrativeStatus['thinking']
  narrativeLastRun?: NarrativeLastRun
  narrativeBudget?: { mode: 'light' | 'full'; level: 1 | 2 | 3; phase?:'live'|'closeout'|'backfill';length?:TrialLength; visibleTargetTokens: number; maxTokens?: number; state?: string }
  /** One forced re-summary after an actual mode/level change or auto fallback. */
  narrativeForce?: boolean
  autoLightFailures: number
}

type NarrativeRuntimePlan = NarrativeModePlanResult & { promptVersion: string }

interface HostContext {
  on(event: string, listener: (...args: any[]) => any): (() => void) | unknown
  effect?(callback: () => (() => void) | void, label?: string): unknown
  inject?(names: string[], callback: (scoped: any) => any): unknown
  get(name: string): any
}

function owner(peer:any):boolean{return peer?.principal?.kind==='owner'&&!!peer.signal&&peer.signal.aborted===false}
function safePreferences(p:PluginPreferences,peer:any):PluginPreferences {if(owner(peer))return {...p};const out={...p};if(out.summaryModel&&out.summaryModel.mode!=='follow')delete out.summaryModel;return out}
function makeRuntime(sessionId: string, now: number): Runtime {
  return {
    sessionId, builder: new JourneyBuilder(sessionId, now), hydrated: false, pendingEvents: [],
    panelVisible: false, lastPanelPollAt: 0, scheduler: new SummaryScheduler(), summaryBaseSeq: 0,
    eventTimeline: [], pendingCatchUp: null,
    lastPersistedSeenSeq: 0, lastPersistedAt: now,
    cooldownUntil: 0, consecutiveFailures: 0, lastBackfillAt: 0,
    backfillAttempts: new Map(), generation:new GenerationCoverage(),committedProgress:new CommittedProgress(),lastAttempts:new Map(),accepted:new Map(),deferred:new Set(),epoch:0,
    autoLightFailures:0,
  }
}

/** Coverage a backfill of `turn` must reach: its last unit, existing waypoint and verified final reply seq. */
function backfillTargetSeq(turn: SessionJourney['turns'][number]): number {
  const lastUnitEnd = turn.units[turn.units.length - 1]?.seqRange[1] ?? turn.waypoint?.coveredSeq ?? 0
  return Math.max(lastUnitEnd, turn.waypoint?.coveredSeq ?? 0, turn.finalAnswer?.seq ?? 0)
}

/**
 * Reply/coverage version of one historical backfill target. Any new late
 * reply seq (present/hasReply/answerCovered), changed coverage anchor, target
 * seq or stale state produces a new key so the turn can be backfilled again;
 * unchanged retries share one key and its attempt budget.
 */
function backfillReplyVersion(turn: SessionJourney['turns'][number], targetSeq: number): string {
  const fa = turn.finalAnswer
  const wp = turn.waypoint
  const present = fa?.present === true ? 1 : 0
  const hasReply = (fa?.hasReply ?? fa?.present) === true ? 1 : 0
  const answerCovered = fa?.answerCovered === true ? 1 : 0
  const stale = wp?.stale === true ? 1 : 0
  const ai = wp?.isAiGenerated === true ? 1 : 0
  return `p${present}-r${hasReply}-s${fa?.seq ?? 0}-ac${answerCovered}-w${wp?.coveredSeq ?? 0}-st${stale}-ai${ai}-t${targetSeq}`
}

/** True when an AI waypoint already covers everything the backfill would cover and is not stale. */
function backfillCovered(turn: SessionJourney['turns'][number], targetSeq: number): boolean {
  const wp = turn.waypoint
  return wp?.isAiGenerated === true && wp.stale !== true && (wp.coveredSeq ?? 0) >= targetSeq
}

/** Backoff after the Nth failed attempt of one version (last value repeats if the cap grows). */
function backfillBackoffMs(attempts: number): number {
  const index = Math.min(Math.max(attempts, 1), BACKFILL_RETRY_BACKOFF_MS.length) - 1
  return BACKFILL_RETRY_BACKOFF_MS[index]
}

function readDshVersion(): string | undefined {
  try {
    const anchor = process.env.DSH_INSTALL_DIR
    if (!anchor) return undefined
    const manifest = JSON.parse(fs.readFileSync(path.join(anchor, 'package.json'), 'utf8')) as { version?: string }
    return manifest.version
  } catch { return undefined }
}

const CRITICAL_EVENT_TYPES = new Set(['turn/end', 'approval/asked', 'approval/decided', 'llm/retry'])
const CONTROL_QUALITY_MESSAGE='此本机模型须先在本对话明确试生成真实概括；当前没有生成。'
class HistoryUnavailable extends Error {}
class QualityRequired extends AdmissionBlocked {}
class FollowModelNotKnown extends PreferenceConflict {}
const EXPECTED_ABORT_RE = /gate-closed|plugin-disposed|runtime-rebuild|session-disposed|panel-left|user-cancel|backfill-preempted|sleep-gap|aborted/i

import {bindAuxiliaryCatalog,markAuxiliary} from './auxiliaryCatalog.ts'
export class VoyagerHost {
  private auxiliarySlot?:ReturnType<typeof bindAuxiliaryCatalog>
  private readonly profileKey?:string
  private readonly scopes:ConversationPreferences
  private readonly writer?:ProfileWriteLease
  private readonly fence?:LegacyAccountFence
  private readonly verifyLiveProfile:boolean
  private readonly paidPrefs?:ReturnType<typeof createProfilePaidPrefs>
  readonly routes:RouteControl
  readonly usageBook:UsageStore
  private readonly semanticOnce:SemanticSessionTrial
  private existingPublicAnswer(rt:Runtime,j:SessionJourney){
    const t=j.turns.at(-1),note=t?.finalAnswer
    if(!this.currentScope()||!j.turnActive||!t||!note?.excerpt||!note.seq||typeof note.chars!=='number'||note.chars>144)return false
    // Avoid rebuilding the generation plan for the common case where the
    // last public statement was an earlier intention, not a current update.
    if(t.units.some(u=>u.tools?.some(v=>(v.resultSeq??v.seq)>note.seq!)))return false
    const base=this.buildRequest(rt,j,'live',j.latestSeq,false,t.turnId)
    return publicReadingSuffices(j,base,{publicNote:id=>rt.builder.semanticPublicNoteForUnit(id),publicNotes:id=>rt.builder.semanticPublicNotesForUnit(id)})
  }
  private localReadingOutcome(rt:Runtime,j:SessionJourney,armed:boolean){
    if(!this.currentScope()||!j.turnActive||!j.turns.length)return false
    const base=this.buildRequest(rt,j,'live',j.latestSeq,false,j.turns.at(-1)!.turnId)
    if(!base.shouldSend)return false
    const sources={publicNote:(id:string)=>rt.builder.semanticPublicNoteForUnit(id),publicNotes:(id:string)=>rt.builder.semanticPublicNotesForUnit(id)}
    const f=planP026SemanticReading(j,base,{...sources,now:this.now(),nonce:randomBytes(6).toString('hex')})
    if(f.state==='request'){revokeSemanticRequest(f.candidate);return false}
    // A legacy/general summary can do different work from a single reading.
    // Don't suppress it just because this bounded planner cannot cover the input.
    return f.state==='sufficient'&&(f.reason==='deterministic-equivalent'||f.reason==='public-note-sufficient'||f.reason==='repeated-public-question'||f.reason==='already-visible-and-still-waiting'||armed&&f.reason==='no-cross-source-gain')
  }
  // Read-only, locally knowable blockers only. A selected model name does not
  // prove availability; do not probe a service, spend tokens, or open a grant.
  private readingBlock(rt:Runtime):ReadingBlock|undefined{
    const b=this.budget(rt);if(b.stopped)return b.reason==='output-limit'?'output-limit':b.reason==='unknown-request-limit'||b.reason==='interrupted-unsettled'?'unknown-usage':'budget-protection'
    const choice=this.forSession(rt).summaryModel
    if(choice?.mode!=='local'&&typeof this.ctx.get('llm')?.stream!=='function')return 'provider-unavailable'
    for(const semantic of [false,true]){const r=this.choiceRoute(rt,choice,'summary',semantic);if(r&&this.routes.state(r,'summary').paused)return 'route-paused'}
  }
  private trialScope(rt:Runtime,peer:any,ticket:string,now:number):TrialScope|undefined{
    if(!this.currentScope()||!owner(peer)||!this.gateOpen(rt,now)||rt.peer?.signal!==peer.signal||!rt.hydrated||this.disposed||rt.identityConflict||!this.writer||!this.laneViews.validTicket(rt.sessionId,ticket,peer)||!rt.builder.state.turnActive||this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader))return
    const root=this.ctx.get('sessions')?.get?.(rt.sessionId),turn=rt.builder.state.turns.at(-1)
    if(!root||root.id!==rt.sessionId||root.header?.id!==rt.sessionId||root.header?.isSeeded!==false||root.inheritedEventCount!==0||!turn||!Number.isSafeInteger(turn.turnIndex)||turn.turnIndex<0||turn.endedAt!==undefined||turn.endRecorded===true)return
    const anchor=rt.builder.semanticTurnStartForTrial()
    if(!anchor||anchor.turn!==turn.turnIndex||root.isOwnSeq?.(anchor.seq)!==true||typeof root.readEvents!=='function')return
    const c=this.forSession(rt).summaryModel,mode=c?.mode??'follow',current=c&&c.mode!=='follow'?c:rt.builder.modelInfo
    const model=current?.model,prov=current&&'provider' in current?current.provider:undefined
    const safe=(id:unknown)=>typeof id==='string'&&id.length<=100&&/^[a-zA-Z0-9_][a-zA-Z0-9_.:/-]{0,99}$/.test(id)&&!id.includes('..')&&!id.includes('//')&&!!safeSemanticText(id,100)
    if(!safe(model)||mode!=='local'&&!safe(prov))return
    const dest=this.destKey(rt);if(!dest)return
    let endpoint:string|undefined
    if(c?.mode==='local'){try{endpoint=loopbackBase(c.protocol,c.baseUrl)+(c.protocol==='ollama'?'/api/chat':'/chat/completions')}catch{return}}
    return {root,signal:peer.signal,session:rt.sessionId,turn:turn.turnId,ordinal:anchor.turn,start:anchor.seq,at:anchor.at,endpoint,ticket,epoch:rt.epoch,dest,mode,label:mode==='local'?model!:prov+' / '+model}
  }
  private async verifyTrialAnchor(s:TrialScope):Promise<boolean>{
    const root=s.root as any;let cleanup=()=>{}
    try{
      // Inspect only the bounded cursor metadata. Never inspect an adjacent
      // message body, tool args or outputs; never expose the cursor to the client.
      const rows=await Promise.race([root.readEvents(Math.max(0,s.start-1),s.start+1),new Promise<undefined>(resolve=>{const t=setTimeout(()=>resolve(undefined),1200);cleanup=()=>clearTimeout(t)})])
      if(!Array.isArray(rows)||rows.length<1||rows.length>2||s.signal.aborted||root.isOwnSeq?.(s.start)!==true)return false
      const found=rows.filter(x=>x?.seq===s.start);if(found.length!==1)return false
      const e=found[0];return e.type==='turn/start'&&e.time===s.at&&e.data?.turn===s.ordinal&&(e.surfaceOp===undefined||e.surfaceOp==='append')&&[e,e.data].every(v=>v.hidden!==true&&v.visibility===undefined&&v.inherited!==true&&v.partial!==true&&v.truncated!==true)
    }catch{return false}finally{cleanup()}
  }
  private readonly laneViews:LaneViewGate
  private readonly commandRead?:CommandRead
  private commandHeartbeat=0
  /** The latest admitted active GET per session, only until its hydration completes.
   * A leave or newer owner invalidates the pending token without stopping another window. */
  private pendingPanelPolls=new Map<string,{mark:number;signal:AbortSignal;intent:boolean;at:number}>()
  private readonly storyGrants=new WeakMap<Runtime,()=>StoryFrame|undefined>()
  private readonly goalEpochs=new WeakMap<object,{rt:Runtime;epoch:number;tag:string}>()
  readonly children:SubagentCoordinator
  private trialBusy = new Set<string>()
  readonly ctx: HostContext
  readonly store: PluginStorage
  private runtimes = new Map<string, Runtime>()
  /** In-memory clear preview plans keyed by random token; never persisted or logged. */
  private clearPlans = new Map<string, ClearPlan>()
  /** One-time, 30s, owner-bound confirmation of the exact proposed paid-scope patch. */
  private fullConfirmations=new Map<string,{sibling?:string;remember?:boolean;peer:AbortSignal;sid?:string;request:string;witness:string;context:string;routes:readonly string[];expiresAt:number}>()
  private readonly now: () => number
  private tickTimer?: ReturnType<typeof setInterval>
  private lastOrphanCheck = 0
  private lastTickAt = 0
  private orphanCleanupRunning = false
  readonly errors: string[] = []
  readonly dshVersion?: string
  private disposed = false

  constructor(ctx: HostContext, store:PluginStorage|undefined=undefined, options: { now?: () => number; profileKey?:string; requireProfileConsent?:boolean } = {}) {
    this.ctx = ctx
    this.laneViews=new LaneViewGate(ctx,()=>this.currentScope()&&!this.disposed,()=>this.now())
    store??=new PluginStorage(undefined,{deferLoad:options.requireProfileConsent===true})
    this.store = store
    if(options.requireProfileConsent){
      this.profileKey=options.profileKey??trustedProfileKey(ctx)
      this.writer=new ProfileWriteLease(store.dataDir,this.profileKey)
      const safeDir=this.writer.directoryTrusted?this.writer.dir:undefined
      this.fence=new LegacyAccountFence(store.dataDir,safeDir,this.writer)
      store.bindProfile(safeDir,()=>this.writable(),()=>this.writer?.dispose())
      this.paidPrefs=createProfilePaidPrefs(store.dataDir,safeDir?this.profileKey:undefined)
    }
    this.semanticOnce=new SemanticSessionTrial(this.writer?.directoryTrusted?this.writer.dir:undefined,()=>this.currentScope()&&this.writable())
    this.verifyLiveProfile=options.requireProfileConsent===true&&!options.profileKey
    this.scopes=new ConversationPreferences(store.dataDir,this.writer&&!this.writer.directoryTrusted?undefined:this.profileKey,this.writer?()=>this.writable():undefined)
    const guard=this.writer?{dir:this.fence?.dir||undefined,admit:()=>this.writable(),settle:()=>this.writer!.canSettle}:undefined
    this.usageBook=new UsageStore(store,this.paidPrefs?(this.writer?.directoryTrusted?this.profileKey??null:null):undefined,guard)
    this.routes=new RouteControl(!this.paidPrefs||this.writer?.directoryTrusted?path.dirname(this.usageBook.file):undefined,guard)
    this.children=new SubagentCoordinator(ctx,{ now:()=>this.now(), submit:(root,turn,req)=>this.runChildBatch(root,turn,req) })
    this.now = options.now ?? (() => Date.now())
    this.dshVersion = readDshVersion()
    if(options.requireProfileConsent)this.commandRead=new CommandRead({now:()=>this.now(),eligible:(sid,peer,ticket)=>{
      const rt=this.runtimes.get(sid);if(!rt||!rt.hydrated||this.disposed||!this.writer||!this.currentScope()||!owner(peer)||rt.peer?.signal!==peer.signal||!rt.panelVisible||this.now()<rt.lastPanelPollAt||this.now()-rt.lastPanelPollAt>PANEL_ACTIVE_TTL_MS||rt.identityConflict||!this.laneViews.validTicket(sid,ticket,peer))return
      const p=this.forSession(rt);if(!p.firstRunNoticeAck||p.paused||!this.trustedSession(rt)||this.children.unverifiedDelegated(sid,rt.serverHeader))return
      const root=this.ctx.get('sessions')?.get?.(sid);if(!root||root.id!==sid||root.header?.id!==sid||root.header?.isSeeded!==false||root.inheritedEventCount!==0)return
      return {profile:this.writer,runtime:rt,root,epoch:rt.epoch,j:rt.builder.state}
    }})
  }

  private writable():boolean{return !this.writer||this.writer.admitting&&!!this.fence?.consistent()}
  private writerStatus():{readOnly:boolean;readOnlyReason?:string;legacyCachePreserved?:boolean}{
    const legacy=this.store.legacyCachePreserved?{legacyCachePreserved:true}:{}
    return this.writable()?{...legacy,readOnly:false}:{...legacy,readOnly:true,readOnlyReason:this.writer?.reason??(!this.writer?.admitting?'当前写入宿主已关闭；请重新打开插件。':'旧版账本发生变化、存在归属未明的历史预算或保护记录不可用。仅显示事实；请先关闭并行旧版并核对预算。')}
  }
  private get legacyDefaults():PluginPreferences{return this.paidPrefs?{...this.store.preferences,...this.paidPrefs.load()}:this.store.preferences}
  private currentScope():boolean{return (!this.writer||this.writer.directoryTrusted)&&typeof this.profileKey==='string'&&/^[a-f0-9]{64}$/.test(this.profileKey)&&(!this.verifyLiveProfile||trustedProfileKey(this.ctx)===this.profileKey)}
  private get prefs():PluginPreferences {return this.paidPrefs?this.scopes.view(this.legacyDefaults).prefs:this.store.preferences}
  private forSession(rt:Runtime):PluginPreferences{return this.paidPrefs?this.scopes.view(this.legacyDefaults,rt.sessionId).prefs:this.store.preferences}
  private cutoff(rt:Runtime):number {return Math.max(this.store.summaryChangedAt,this.paidPrefs?this.scopes.view(this.legacyDefaults,rt.sessionId).cutoff:0)}
  /** Settings do not hydrate a conversation, read its event bodies or acquire a visible panel lease. */
  private async verifiedForSettings(id:string,signal:AbortSignal):Promise<boolean>{
    if(!id||id.length>256||/[\x00-\x1f\x7f]/.test(id)||signal.aborted||!this.currentScope())return false
    const rt=this.runtimes.get(id);if(rt?.identityConflict)return false
    const ok=(h:any)=>h?.id===id&&(h.origin===undefined||typeof h.origin==='string')&&(h.delegationDepth===undefined||Number.isSafeInteger(h.delegationDepth)&&h.delegationDepth>=0)&&!this.children.unverifiedDelegated(id,h)
    try{
      const live=this.ctx.get('sessions')?.get?.(id)
      if(live)return live.id===id&&ok(live.header)
      const query=this.ctx.get('sessionQuery')
      if(typeof query?.listSessions==='function'){
        const list=await query.listSessions(signal)
        if(!Array.isArray(list)||signal.aborted||!this.currentScope())return false
        const matches=list.filter((row:any)=>row?.header?.id===id)
        return matches.length===1&&ok(matches[0].header)
      }
      return !!rt&&this.trustedSession(rt)&&ok(rt.serverHeader)
    }catch{return false}
  }

  start(): () => void {
    this.disposed = false
    // rc.1 can start the plugin before the auxiliary service is ready.
    // Scope binding and cleanup to the service lifetime, never to a request.
    try {
      this.ctx.inject?.(['auxiliaryModel'], scoped=>{
        const slot=bindAuxiliaryCatalog(scoped)
        if(slot)scoped.effect(()=>{
          this.auxiliarySlot=slot
          return ()=>{if(this.auxiliarySlot===slot)this.auxiliarySlot=undefined}
        },'process-voyager auxiliary catalog')
      })
    } catch { /* optional on pre-0.4 hosts */ }
    const disposers: Array<() => void> = []
    try {
      const offEvent = this.ctx.on('session/event', (session: any, event: any) => this.onSessionEvent(session, event, true))
      if (typeof offEvent === 'function') disposers.push(offEvent as () => void)
    } catch (e) { this.noteError('subscribe session/event', e) }
    try {
      const offStream = this.ctx.on('agent/assistant-stream', (payload: any) => this.onAssistantStream(payload))
      if (typeof offStream === 'function') disposers.push(offStream as () => void)
    } catch (e) { this.noteError('subscribe agent/assistant-stream', e) }
    for (const name of ['session/disposed', 'api-session/removed', 'session/created'] as const) {
      try {
        const off = this.ctx.on(name, (payload: any) => this.onSessionLifecycle(name, payload))
        if (typeof off === 'function') disposers.push(off as () => void)
      } catch (e) { this.noteError(`subscribe ${name}`, e) }
    }
    disposers.push(()=>this.children.stop())
    this.tickTimer = setInterval(() => this.tick(), 1000)
    const t = this.tickTimer as unknown as { unref?: () => void }
    t.unref?.()
    return () => {
      this.disposed = true
      this.auditRunning?.abort()
      this.commandRead?.clear()
      if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = undefined }
      for (const d of disposers) { try { d() } catch { /* ignore */ } }
      for (const rt of this.runtimes.values()) { rt.revokePeer?.();try { rt.abort?.abort(new Error('plugin-disposed')) } catch { /* ignore */ } }
      this.clearPlans.clear();this.pendingPanelPolls.clear();this.fullConfirmations.clear()
      this.store.dispose()
    }
  }

  private noteError(where: string, error: unknown): void {
    const msg = `${where}: ${error instanceof Error ? error.message : String(error)}`
    this.errors.unshift(redactSecrets(msg).slice(0, 300))
    if (this.errors.length > 20) this.errors.length = 20
  }

  /** Drop derived state when a session leaves the registry or is recreated/forked. */
  private onSessionLifecycle(name: string, payload: any): void {
    if (this.disposed) return
    const id = typeof payload === 'string' ? payload : (typeof payload?.id === 'string' ? payload.id : typeof payload?.sessionId === 'string' ? payload.sessionId : '')
    if (!id) return
    this.pendingPanelPolls.delete(id)
    const rt = this.runtimes.get(id)
    if (!rt) return
    try { rt.abort?.abort(new Error(name === 'session/created' ? 'runtime-rebuild' : 'session-disposed')) } catch { /* ignore */ }
    this.commandRead?.clear(id)
    rt.revokePeer?.();this.runtimes.delete(id)
  }

  onSessionEvent(session: any, event: any, fromCurrentSubscription=false): void {
    if (this.disposed) return
    const sessionId = typeof session?.id === 'string' ? session.id : ''
    if (!sessionId || !event || typeof event !== 'object') return
    const rt = this.runtimes.get(sessionId)
    if (!rt) return // not hydrated -> we will read the full log on first snapshot; background unseen sessions cost nothing
    const guarded=event.type==='deliverables/presented'||event.type==='subagent/catalog'||event.type==='agent/inbox/spliced'||event.type==='tool/call'||event.type==='tool/result'||event.type==='user/message'||event.type==='assistant/message'
    if(guarded){
      // An id from a callback or client is not the registered root object. Do not
      // retain raw protected events while hydration/ownership remains uncertain.
      const native=this.ctx.get('sessions')?.get?.(sessionId)
      if(!fromCurrentSubscription||rt.identityConflict||!native||native!==session||native.header?.id!==sessionId)return
      if (!rt.hydrated) {
        if (Number.isSafeInteger(event.seq) && event.seq >= 0 && native.isOwnSeq?.(event.seq) === true)
          rt.hydrationThrough = Math.max(rt.hydrationThrough ?? -1, event.seq)
        return
      }
      if (native.isOwnSeq?.(event.seq) !== true) return
    }
    if (!rt.hydrated) { rt.pendingEvents.push(event); return }
    const seq = typeof event.seq === 'number' ? event.seq : undefined
    if (seq !== undefined && seq <= rt.builder.state.latestSeq) {
      // Duplicate publish or a rewind/replace in this session: drop the derived runtime and re-read the authoritative log.
      this.dropRuntime(sessionId)
      return
    }
    try {
      const before=JSON.stringify(rt.builder.modelInfo)
      if(!rt.builder.apply(event, Date.now()))return
      if(fromCurrentSubscription&&event?.type==='tool/call'&&rt.builder.ownsLiveCommandStep(event.data?.turn,event.data?.step))this.commandRead?.observed(session,event)
      if((this.forSession(rt).summaryModel?.mode??'follow')==='follow' && before!==JSON.stringify(rt.builder.modelInfo)){
        rt.epoch++;rt.modelStatus=undefined;rt.displayRoute=undefined;rt.admission=undefined;rt.accepted.clear();rt.deferred.clear();rt.reviewedKey=undefined;rt.abort?.abort(new Error('model-changed'));this.children.close(rt.sessionId)
        rt.narrativeCaps=undefined;rt.narrativeBinding=undefined;rt.narrativeThinking=undefined;rt.autoLightFailures=0
      }
      this.pushTimeline(rt, event)
      this.tickSession(rt, Date.now())
    } catch (e) { this.noteError('apply session event', e) }
  }

  onAssistantStream(payload: any): void {
    if (this.disposed) return
    const sessionId = typeof payload?.agent?.id === 'string' ? payload.agent.id : ''
    if (!sessionId) return
    const rt = this.runtimes.get(sessionId)
    if (!rt || !rt.hydrated) return
    try { rt.builder.noteAssistantStream(payload, Date.now()) } catch (e) { this.noteError('assistant stream', e) }
  }

  private pushTimeline(rt: Runtime, event: any): void {
    if (typeof event?.seq !== 'number' || typeof event?.type !== 'string') return
    rt.committedProgress.observe(event)
    rt.eventTimeline.push({ seq: event.seq, type: event.type, time: typeof event.time === 'number' ? event.time : Date.now() })
    if (rt.eventTimeline.length > 600) rt.eventTimeline.splice(0, rt.eventTimeline.length - 600)
  }

  private dropRuntime(sessionId: string): void {
    const rt = this.runtimes.get(sessionId)
    if (!rt) return
    try { rt.abort?.abort(new Error('runtime-rebuild')) } catch { /* ignore */ }
    this.commandRead?.clear(sessionId)
    rt.revokePeer?.();this.runtimes.delete(sessionId)
  }

  async ensureRuntime(sessionId: string, now = Date.now()): Promise<Runtime> {
    let rt = this.runtimes.get(sessionId)
    if (rt?.hydrated) return rt
    if (rt?.hydrating) { await rt.hydrating; return rt }
    if (!rt) { rt = makeRuntime(sessionId, now); this.runtimes.set(sessionId, rt) }
    const target = rt
    target.hydrating = this.hydrateRuntime(target, now).finally(() => { target.hydrating = undefined })
    await target.hydrating
    return target
  }

  private async hydrateRuntime(rt: Runtime, now: number, catchUp = false): Promise<void> {
    const sid = rt.sessionId
    const builder = new JourneyBuilder(sid, now)
    const originalCache=this.store.get(sid)
    const cacheSeq=originalCache?(originalCache.lastSeqHashSeq??seqHashAnchor(originalCache.lastSeqHash)??0):0
    let replayFactAnchor:string|undefined
    const replayProofs=builder.prepareCacheProofs(originalCache)
    const replay=readingReplay(originalCache,sid)
    const capture=(seq:unknown)=>{replay.capture(seq,()=>builder.legacyReadingWitness(),()=>builder.readingWitness());if(originalCache&&seq===cacheSeq)replayFactAnchor=builder.cacheFactWitness();replayProofs.capture(seq)}
    let logEvents: any[] = []
    let ownFrom:number|undefined
    try {
      const query = this.ctx.get('sessionQuery')
      if (query && typeof query.readSession === 'function') {
        const rootBeforeRead = this.ctx.get('sessions')?.get?.(sid)
        const snapshot = await query.readSession(sid)
        if (this.disposed || this.runtimes.get(sid) !== rt) throw new HistoryUnavailable()
        if (rt.hydrationThrough !== undefined &&
            rootBeforeRead !== this.ctx.get('sessions')?.get?.(sid)) throw new HistoryUnavailable()
        // Official rc.2 uses .session; allow the older .header contract only when its identity agrees.
        const official=snapshot?.session,legacy=snapshot?.header,h=official??legacy
        if(h){
          const valid=h.id===sid&&(h.origin===undefined||typeof h.origin==='string')&&(h.delegationDepth===undefined||Number.isSafeInteger(h.delegationDepth)&&h.delegationDepth>=0)
          const agrees=!official||!legacy||official.id===legacy.id&&official.origin===legacy.origin&&official.delegationDepth===legacy.delegationDepth
          if(valid&&agrees){const {id,origin,delegationDepth}=h;rt.serverHeader={id,origin,delegationDepth}}
          else rt.identityConflict=true
        }
        if (!rt.identityConflict&&Array.isArray(snapshot?.events)) {
          // A valid callback may arrive after readSession captured its prefix.
          // Recheck the log once, before mutating the builder or capturing any
          // witnesses. A busy stream cannot cause unbounded reads per poll.
          const through = rt.hydrationThrough
          if (through !== undefined) {
            if (snapshot.events.some((e: any) => e?.seq === through)) {
              rt.hydrationThrough = undefined
            } else if (!catchUp) {
              return this.hydrateRuntime(rt, now, true)
            }
          }
          logEvents = snapshot.events.slice()
          // The official read is scoped to this session, and identifies the
          // inherited prefix. A legacy header alone cannot authorize a body.
          if(official?.id===sid&&Number.isSafeInteger(snapshot.inheritedEventCount)&&snapshot.inheritedEventCount>=0&&snapshot.inheritedEventCount<=logEvents.length)ownFrom=snapshot.inheritedEventCount
          else {const native=this.ctx.get('sessions')?.get?.(sid);if(h?.id===sid&&native?.id===sid&&native.header?.id===sid&&native.header?.isSeeded===false&&native.inheritedEventCount===0)ownFrom=0}
        }
      }
    } catch {
      // A failed read is not proof of an empty conversation. Let the next
      // panel poll retry from the authoritative log. Never persist this shell.
      if(this.runtimes.get(sid)===rt)this.runtimes.delete(sid)
      throw new HistoryUnavailable()
    }
    // Session disposal/recreation may have invalidated the read while awaited.
    if(this.disposed||this.runtimes.get(sid)!==rt)throw new HistoryUnavailable()
    const registered=this.ctx.get('sessions')?.get?.(sid)
    if(!rt.identityConflict&&ownFrom===0&&registered?.id===sid&&registered.header?.id===sid&&registered.header.isSeeded===false&&registered.inheritedEventCount===0)
      builder.bindReceiptRoot(Object.getOwnPropertyDescriptor(registered.header,'cwd')?.value)
    builder.beginHistoricalReplay()
    try {
    logEvents.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))
    for (const event of logEvents) {
      const protectedRow=event?.type==='deliverables/presented'||event?.type==='subagent/catalog'||event?.type==='agent/inbox/spliced'||event?.type==='tool/call'||event?.type==='tool/result'||event?.type==='user/message'||event?.type==='assistant/message'
      if(ownFrom!==undefined&&event?.seq<ownFrom||protectedRow&&(ownFrom===undefined||!Number.isSafeInteger(event?.seq)))continue
      try { const accepted=builder.apply(event, now);capture(event?.seq);if(!accepted)continue } catch (e) { this.noteError('replay event', e);continue }
      rt.committedProgress.observe(event)
      if (typeof event?.seq === 'number' && typeof event?.type === 'string') {
        rt.eventTimeline.push({ seq: event.seq, type: event.type, time: typeof event.time === 'number' ? event.time : now })
      }
    }
    // Apply any live events that arrived while we were waiting for the read.
    const lastReplayed = builder.state.latestSeq
    for (const event of rt.pendingEvents.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
      if (typeof event?.seq === 'number' && event.seq > lastReplayed) {
        try { const accepted=builder.apply(event, now);capture(event?.seq);if(!accepted)continue } catch (e) { this.noteError('apply pending event', e);continue }
        rt.committedProgress.observe(event)
        if (typeof event?.type === 'string') rt.eventTimeline.push({ seq: event.seq, type: event.type, time: typeof event.time === 'number' ? event.time : now })
      }
    }
    } finally {
      builder.finishHistoricalReplay()
    }
    rt.pendingEvents = []
    if (rt.eventTimeline.length > 600) rt.eventTimeline.splice(0, rt.eventTimeline.length - 600)

    const live = !!this.ctx.get('agents')?.get?.(sid)
    builder.setLive(live)
    if (!live) builder.markHistoricalInactive(now)
    let cached = originalCache
    if (cached) {
      // A persisted cache is reusable only while the log prefix it described is
      // unchanged. `lastSeqHash` covers first/last seq, event count and the last
      // five events up to its anchor (`lastSeqHashSeq`, the latest applied event
      // when written; this can be ahead of `lastSeenSeq` after a catch-up ack or
      // a backfill). Rewinds/retracts/forks change it; tail appends beyond the
      // anchor keep the prefix valid so cached AI is reused.
      if (cached.sessionId !== sid) cached = undefined
      else if (cached.promptVersion && cached.promptVersion !== PROMPT_VERSION) cached = undefined
      // Old shape-only caches cannot prove a tool target/outcome. Keep their
      // disk data, show freshly replayed facts, never infer a new paid request.
      else if (!cached.cacheFactAnchor || !replayFactAnchor || cached.cacheFactAnchor!==replayFactAnchor) cached=undefined
      else if (cached.lastSeqHash) {
        const anchorSeq = cached.lastSeqHashSeq ?? seqHashAnchor(cached.lastSeqHash) ?? cached.lastSeenSeq ?? 0
        const expected = this.signatureUpTo(logEvents, anchorSeq)
        if (!expected || expected !== cached.lastSeqHash) cached = undefined
      }
    }
    const safe=cached?builder.adoptCache(cached,replayProofs):false
    const hadOldInterpretation=!!originalCache&&((originalCache.coveredSeq??0)>0||originalCache.turns?.some(t=>t.waypoint?.isAiGenerated||t.units.some(u=>!!u.ai)))
    if(hadOldInterpretation&&!safe)builder.guardHistoricalPrefix(builder.state.latestSeq)
    if(cached?.cacheReadOnlyThrough)builder.guardHistoricalPrefix(cached.cacheReadOnlyThrough)
    if (!cached || typeof cached.lastSeenSeq !== 'number') {
      builder.state.lastSeenSeq = builder.state.latestSeq
      builder.state.lastSeenAt = now
    }
    rt.readings=replay.restore(builder.state)
    if(originalCache?.readings?.length&&rt.readings.length===originalCache.readings.length&&
       rt.readings.every((r,i)=>r.lines.length===originalCache.readings?.[i]?.lines.length)){
      // Upgrade an intact legacy archive only after all sources match.
      originalCache.readings=rt.readings
    }
    rt.builder = builder
    rt.summaryBaseSeq = Math.max(0, builder.state.coveredSeq,builder.historicalReadOnlyThrough)
    const cutoff=this.cutoff(rt)
    if(cutoff && logEvents.every(e=>typeof e?.time==='number'&&e.time<=cutoff)){
      rt.summaryBaseSeq=builder.state.latestSeq;rt.suppressedThrough=rt.summaryBaseSeq
    }
    rt.lastPersistedSeenSeq = builder.state.lastSeenSeq
    rt.lastPersistedAt = now
    rt.lastEffective=this.forSession(rt)
    rt.hydrated = true
    // Offline mode/level change: old-contract cached AI must not be accepted as
    // current coverage. Queue one regeneration even when no new event arrives.
    if(this.forSession(rt).aiParticipation===undefined&&this.requestedSummaryMode(rt)!=='auto'&&this.narrativeCoverageMismatch(rt))rt.narrativeForce=true
    rt.builder.afterHydration(now)
    // A second read can race a newer append too. Do not keep a stale
    // runtime alive, issue a lease, or generate from an incomplete prefix.
    if (rt.hydrationThrough !== undefined) this.dropRuntime(sid)
  }

  private signatureUpTo(logEvents: any[], upToSeq: number): string | undefined {
    let first: number | undefined
    let last = 0
    let count = 0
    const recent: string[] = []
    for (const e of logEvents) {
      if (typeof e?.seq !== 'number' || typeof e?.type !== 'string' || e.type === 'session') continue
      if (e.seq > upToSeq) break
      count += 1
      if (first === undefined || e.seq < first) first = e.seq
      if (e.seq > last) last = e.seq
      recent.push(`${e.seq}:${e.type}`)
      if (recent.length > 5) recent.shift()
    }
    if (first === undefined || count === 0) return undefined
    return seqSignature(first, last, count, recent)
  }

  // The session owns adopted text. A panel owns only its current read ticket.
  private storyArchive(rt:Runtime,turn:string):NonNullable<Runtime['storyArchive']> {
    const old=rt.storyArchive
    if(old&&old.epoch===rt.epoch&&old.turn===turn)return old
    old?.life.abort()
    return rt.storyArchive={epoch:rt.epoch,turn,id:randomBytes(24).toString('hex'),life:new AbortController(),observed:false,sent:false}
  }

  private readingRoute(rt:Runtime){
    const p=this.forSession(rt),key=this.fullRouteFingerprint(p,rt)
    return key?this.confirmationDigest(['story-cache-v1',key,p.aiParticipation]):''
  }

  private startTurnTask(rt:Runtime) {
    const j=rt.builder.state,t=j.turns.at(-1)
    if(!STORY_READING_DEV||!t||!j.turnActive||!rt.peer?.signal||rt.p026Reader!==rt.peer.signal||
       this.forSession(rt).aiParticipation!=='full'||!this.currentScope()||!this.trustedSession(rt)||
       rt.identityConflict||this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader))return
    const native=this.ctx.get('sessions')?.get?.(rt.sessionId)
    const route=this.readingRoute(rt)
    if(!native||native.header?.id!==rt.sessionId||!route)return
    const archive=this.storyArchive(rt,t.turnId)
    if(rt.turnTask?.signal!==archive.life.signal){
      // Require a real, freshly verified owner view before activating this turn.
      if(this.storyGrants?.get(rt)?.()?.index.turnId!==t.turnId)return
      rt.turnTask={turn:t.turnId,epoch:rt.epoch,native,route,signal:archive.life.signal}
      archive.observed=true
    }
    if(rt.successfulTrial?.peerSignal===rt.peer.signal)rt.turnTask.permit=rt.successfulTrial
  }
  private currentTask(rt:Runtime):TurnTask|undefined{
    const task=rt.turnTask
    if(!task||task.signal.aborted||rt.epoch!==task.epoch||this.disposed||!rt.hydrated||
       rt.identityConflict||this.runtimes.get(rt.sessionId)!==rt||
       this.ctx.get('sessions')?.get?.(rt.sessionId)!==task.native||
       !this.writable()||!this.currentScope()||!this.trustedSession(rt))return
    const t=rt.builder.state.turns.at(-1),p=this.forSession(rt)
    if(t?.turnId!==task.turn||(!rt.builder.state.turnActive&&(!t.endRecorded||t.endReason!=='completed'))||
       p.aiParticipation!=='full'||!this.preferencesPermit(p)||!this.fullRoutePermitted(rt)||
       this.readingRoute(rt)!==task.route||this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)||
       (this.rootId(rt)!==rt.sessionId&&!this.preferencesPermit(this.preferencesForId(this.rootId(rt)))))return
    return task
  }
  private taskFrame(rt:Runtime,task:TurnTask):StoryFrame|undefined{
    const m=rt.modelStatus,destination=task.destination,archive=rt.storyArchive
    if(this.currentTask(rt)!==task||!m?.ok||!destination||!archive||archive.life.signal!==task.signal)return
    const now=this.now(),journey=rt.builder.snapshot(now),preferences=this.forSession(rt)
    const evidence=snapshotStoryEvidence(journey),index=reviewedStoryIndex(journey,task.turn,{evidence})
    if(!index)return
    const scope=JSON.stringify([BUILD_ID,archive.id,rt.sessionId,'full',preferences.summaryModel?.mode??'follow',m.provider,m.model,destination])
    return {snapshot:{journey,preferences,serverNow:now,panelActive:false,storyEvidence:evidence,modelStatus:m},
      index,archiveId:archive.id,wholeGoal:rt.builder.generationGoalForTurn(task.turn,true),
      generationNotes:id=>rt.builder.storyNotesForUnit(id),
      taskScope:()=>this.currentTask(rt)===task&&task.destination===destination?scope:undefined,
      coveredSources:new Set((rt.readings??[])
        .filter(r=>r.turnId===task.turn&&r.route===task.route&&r.goalSeq===index.currentGoal)
        .flatMap(r=>r.lines.flatMap(line=>line.sourceRefs?.map(ref=>ref.seq)??[])))}
  }
  private requestOwner(rt:Runtime,signal:AbortSignal){
    const task=rt.abort?.signal===signal?rt.requestTask:undefined
    const peer=rt.peer?.signal
    return {task,valid:()=>task?this.currentTask(rt)===task:rt.peer?.signal===peer&&this.gateOpen(rt,this.now())}
  }
  private releasePanel(rt:Runtime){
    rt.panelVisible=false
    if(this.auditRunning&&!this.auditValid?.())this.auditRunning.abort()
    if(!this.currentTask(rt))rt.scheduler.clearPending()
    if(!rt.requestTask)rt.abort?.abort(new Error('panel-left'))
    this.children.close(rt.sessionId)
  }
  private storyReader(rt:Runtime):boolean {
    const p=this.forSession(rt)
    return STORY_READING_DEV&&!!rt.peer?.signal&&rt.p026Reader===rt.peer.signal&&
      (p.aiParticipation==='full'||p.aiParticipation==='smart')
  }
  private preferencesPermit(p:PluginPreferences):boolean {return !!p.firstRunNoticeAck&&!p.factsOnly&&!p.paused&&p.aiParticipation!=='local-only'}
  private fullRouteFingerprint(p:PluginPreferences,rt?:Runtime,r?:Awaited<ReturnType<typeof resolveSummaryModel>>):string|undefined{
    const s=normalizeSummaryModel(p.summaryModel??{mode:'follow'})
    const info=s.mode==='follow'?rt?.builder.modelInfo:s
    const provider=s.mode==='local'?'local-'+s.protocol:info&&'provider' in info?info.provider:undefined,model=info?.model
    if(!provider||!model)return
    const destination=s.mode==='local'?s.baseUrl:'DSH:'+provider
    if(r&&(r.source!==s.mode||r.provider!==provider||r.model!==model||r.destination!==destination))return
    return this.confirmationDigest([this.profileKey,s.mode,provider,model,destination])
  }
  private fullRoutePermitted(rt:Runtime,r?:Awaited<ReturnType<typeof resolveSummaryModel>>,sid=rt.sessionId,p=this.preferencesForId(sid)):boolean{
    // Only the old unscoped harness has no versioned profile scope.
    if(!this.paidPrefs||p.aiParticipation!=='full')return true
    try{const key=this.fullRouteFingerprint(p,rt,r);return !!key&&this.scopes.fullRouteApprovals(this.legacyDefaults,sid).includes(key)}catch{return false}
  }
  private canRememberRoute(rt:Runtime,p:PluginPreferences){
    if(p.aiParticipation!=='full'||!p.firstRunNoticeAck||!rt.hydrated||!this.trustedSession(rt))return false
    const route=this.fullRouteFingerprint(p,rt)
    if(!route||normalizeSummaryModel(p.summaryModel??{mode:'follow'}).mode!=='follow')return false
    const {defaults,overrides}=this.scopes.view(this.legacyDefaults,rt.sessionId)
    return defaults.aiParticipation==='full'&&overrides.summaryModel===undefined&&!this.scopes.fullRouteApprovals(this.legacyDefaults).includes(route)
  }
  private suppressionOnNewFullGrant(rt:Runtime){
    rt.scheduler.clearPending();rt.summaryBaseSeq=rt.builder.state.latestSeq;rt.suppressedThrough=rt.summaryBaseSeq
    rt.participationSentThrough=Math.max(rt.participationSentThrough??0,rt.summaryBaseSeq);rt.narrativeForce=false;rt.participationReason='no-new-evidence'
  }
  private preferencesForId(id:string):PluginPreferences{return this.paidPrefs?this.scopes.view(this.legacyDefaults,id).prefs:this.store.preferences}
  private childPolicyAllows(rt:Runtime,id:string):boolean{
    const parent=this.forSession(rt),child=this.preferencesForId(id)
    return this.preferencesPermit(parent)&&this.preferencesPermit(child)&&parent.childSummaryMode==='auto'&&child.childSummaryMode==='auto'&&settingSame(parent.summaryModel??{mode:'follow'},child.summaryModel??{mode:'follow'})&&this.fullRoutePermitted(rt)&&this.fullRoutePermitted(rt,undefined,id,child)
  }
  private gateOpen(rt: Runtime, now: number): boolean {
    return this.readingAllowed(rt,now)&&this.fullRoutePermitted(rt)
  }
  private readingAllowed(rt: Runtime, now: number): boolean {
    const p = this.forSession(rt)
    return this.writable() && (!this.verifyLiveProfile||this.currentScope()) && owner(rt.peer) && rt.hydrated && rt.panelVisible && now - rt.lastPanelPollAt <= PANEL_ACTIVE_TTL_MS &&
      this.preferencesPermit(p) && (this.rootId(rt)===rt.sessionId || this.preferencesPermit(this.preferencesForId(this.rootId(rt))))
  }

  private auditRunning?:AbortController
  private auditValid?:()=>boolean
  private auditItems(rt:Runtime){
    const a=rt.audit?.queue,turn=rt.builder.state.turns.at(-1)
    if(!a||a.epoch!==rt.epoch||a.turn!==turn?.turnId||a.route!==this.readingRoute(rt))return []
    const saved=rt.readings?.find(r=>r.route===a.route&&r.turnId===a.turn&&r.goalSeq===turn.publicUserGoal?.seq)
    const notes=new Map<string,Map<number,string>>()
    return a.select(saved?.lines??[],(id,seq)=>{
      if(!notes.has(id))notes.set(id,new Map(rt.builder.storyNotesForUnit(id).map(n=>[n.seq,n.text])))
      return notes.get(id)?.get(seq)
    })
  }
  private auditIdle(){
    return ![...this.runtimes.values()].some(r=>r.scheduler.inFlight||r.scheduler.pendingAt!==undefined||
      r.builder.state.turnActive&&(r.panelVisible||r.turnTask))
  }
  private tickAudit(now:number){
    if(this.auditRunning){
      if(!this.auditValid?.())this.auditRunning.abort()
      return
    }
    if(!this.auditIdle())return
    for(const rt of this.runtimes.values()){
      const work=rt.audit
      if(!work||work.ready>now||this.trialBusy?.has(this.rootId(rt)))continue
      const q=work.queue,peer=rt.peer?.signal
      const valid=()=>{
        const t=rt.builder.state.turns.at(-1),p=this.forSession(rt)
        return !this.disposed&&rt.audit===work&&rt.epoch===q.epoch&&t?.turnId===q.turn&&
         !!t.endRecorded&&t.endReason==='completed'&&!rt.builder.state.turnActive&&
         p.aiParticipation==='full'&&p.semanticAudit!==false&&this.readingRoute(rt)===q.route&&
         !!peer&&!peer.aborted&&rt.peer?.signal===peer&&this.storyReader(rt)&&this.gateOpen(rt,this.now())&&
         this.budget(rt).outputLimit==null&&!this.budget(rt).stopped&&this.auditIdle()
      }
      if(!peer||!valid()||this.usageBook.get(this.rootId(rt)).active)continue
      const batch=q.batch(this.auditItems(rt))
      if(!batch.length){work.ready=Infinity;continue}
      const ctl=this.auditRunning=new AbortController()
      this.auditValid=valid
      const cancel=()=>ctl.abort()
      peer.addEventListener('abort',cancel,{once:true})
      const run=async()=>{
        try{
          const result=await work.send(ctl.signal,batch,()=>valid()&&!ctl.signal.aborted)
          q.settle(batch,valid()&&!ctl.signal.aborted?result:undefined)
        }catch{
          // Audit failures never touch narrative failure counters or retries.
          q.settle(batch)
        }finally{
          peer.removeEventListener('abort',cancel)
          this.auditValid=undefined
          this.auditRunning=undefined
          work.ready=this.now()+3000
        }
      }
      void run()
      return
    }
  }
  private tick(): void {
    if (this.disposed) return
    const now = Date.now()
    this.handlePossibleSleepGap(now)
    this.lastTickAt = now
    this.commandRead?.prune()
    for (const rt of Array.from(this.runtimes.values())) {
      if (rt.panelVisible && now - rt.lastPanelPollAt > PANEL_ACTIVE_TTL_MS) this.releasePanel(rt)
      try { this.tickSession(rt, now) } catch (e) { this.noteError('tick', e) }
    }
    this.children.tick()
    try{this.tickAudit(now)}catch(e){this.noteError("audit",e)}
    if (!this.orphanCleanupRunning && now - this.lastOrphanCheck > 10 * 60_000) {
      this.lastOrphanCheck = now
      void this.cleanupOrphans()
    }
  }

  /** A tick gap > 30s means the machine likely slept; do not turn that into "stuck". */
  private handlePossibleSleepGap(now: number): void {
    if (this.lastTickAt > 0 && now - this.lastTickAt > 30_000) {
      const gap = now - this.lastTickAt
      for (const rt of this.runtimes.values()) {
        if (!rt.hydrated) continue
        try { rt.builder.noteSystemWake(now, gap) } catch (e) { this.noteError('wake-gap', e) }
        // A request that was in flight across a suspend is stale: cancel it as
        // a gate cancellation (never a model failure) and drop waiting timers.
        // runSummary restores the pre-request base, so the first post-wake
        // tick/poll may retry the still-uncovered range once under the normal
        // gate; a backfill cancellation refunds its versioned attempt.
        rt.scheduler.clearPending()
        if (rt.abort && !rt.abort.signal.aborted) {
          try { rt.abort.abort(new Error('sleep-gap')) } catch { /* ignore */ }
        }
      }
    }
  }

  async cleanupOrphans(): Promise<void> {
    if (!this.writable() || this.orphanCleanupRunning || this.prefs.cacheRetention === 'memory_only') return
    this.orphanCleanupRunning = true
    try {
      // A query listing may be live-only, or omit unreadable headers.
      // Only a successful point lookup against the same durable backend
      // can establish absence. Runtime eviction belongs to session events.
      const disk=this.ctx.get('sessionPersistence'),live=this.ctx.get('sessions')
      if(typeof disk?.stat!=='function'||typeof live?.get!=='function')return
      const store=this.store
      const valid=()=>!this.disposed&&this.store===store&&this.writable()&&
        (!this.verifyLiveProfile||this.currentScope())&&this.prefs.cacheRetention!=='memory_only'&&
        this.ctx.get('sessionPersistence')===disk&&this.ctx.get('sessions')===live
      for(const id of store.sessionIds()){
        if(!valid())return
        const original=store.get(id)
        if(!original||live.get(id)||this.runtimes.has(id))continue
        let record
        try{record=await disk.stat(id)}catch{continue}
        if(!valid())return
        if(record===undefined&&store.get(id)===original&&!live.get(id)&&!this.runtimes.has(id))
          store.remove(id)
      }
    } catch (e) { this.noteError('cleanupOrphans', e) } finally { this.orphanCleanupRunning = false }
  }

  private criticalSince(rt: Runtime, baseSeq: number): boolean {
    const state = rt.builder.state
    if (state.pendingConfirmation) return true
    for (let i = rt.eventTimeline.length - 1; i >= 0; i -= 1) {
      const e = rt.eventTimeline[i]
      if (e.seq <= baseSeq) break
      if (CRITICAL_EVENT_TYPES.has(e.type)) return true
      if (e.type === 'tool/result') {
        // Meaningful beats: an error, or the end of a *parallel* batch (≥2
        // calls in the same step). A lone ordinary tool result is not critical
        // and must wait for the normal throttle interval.
        for (const turn of state.turns) for (const unit of turn.units) {
          const tools = unit.tools ?? []
          for (const tool of tools) {
            if (tool.resultSeq !== e.seq) continue
            if (tool.isError === true) return true
            const batch = tools.filter((t) => t.batchId === tool.batchId)
            if (batch.length >= 2 && batch.every((t) => t.endedAt !== undefined)) return true
          }
        }
      }
    }
    return false
  }

  private tickSession(rt: Runtime, now: number): void {
    if (!rt.hydrated) return
    if(this.paidPrefs&&rt.lastEffective){const next=this.forSession(rt);if(!settingSame(next,rt.lastEffective))this.afterPreferenceChange(rt,rt.lastEffective,next,true)}
    if(rt.audit&&(rt.audit.queue.epoch!==rt.epoch||rt.audit.queue.turn!==rt.builder.state.turns.at(-1)?.turnId))rt.audit=undefined
    const visible=this.gateOpen(rt,now)
    if(visible&&rt.turnTask?.turn!==rt.builder.state.turns.at(-1)?.turnId)this.startTurnTask(rt)
    const task=this.currentTask(rt)
    const gate=visible||!!task
    if(rt.requestTask&&rt.requestTask!==task)rt.abort?.abort(new Error('gate-closed'))
    if (!gate) {
      if (rt.abort && !rt.abort.signal.aborted) rt.abort.abort(new Error('gate-closed'))
      rt.scheduler.clearPending()
      rt.participationReason=this.forSession(rt).aiParticipation==='local-only'?'local-only':!this.fullRoutePermitted(rt)?'full-route-confirmation-required':'gate-closed'
      return
    }
    if(this.budget(rt).stopped || this.usageBook.broken){rt.participationReason='budget-stopped';rt.scheduler.clearPending();return}
    if (rt.cooldownUntil > now) {
      // Back off after a failed summary attempt: no retry storm while the same
      // error persists. Pending content stays covered by the deterministic skeleton.
      rt.scheduler.clearPending()
      return
    }
    // A backfill is strictly low priority: if the live turn gains pending work
    // (new events, a new turn, or a unit still lacking AI) while a backfill
    // request is in flight, cancel it so the current turn is never blocked.
    if (rt.requestKind === 'backfill' && rt.abort && !rt.abort.signal.aborted) {
      const s = rt.builder.state
      // Backfill may run while a turn is still active, but only in an idle gap:
      // any uncovered live event preempts it so the current turn is never blocked.
      const needsLive = s.latestSeq > Math.max(s.coveredSeq, rt.summaryBaseSeq)
      if (needsLive) rt.abort.abort(new Error('backfill-preempted'))
    }
    const latest = rt.builder.state.latestSeq
    const turn=rt.builder.state.turns.at(-1)
    if(task&&turn?.endRecorded&&!rt.scheduler.inFlight&&rt.storyArchive?.sent){
      rt.turnTask=undefined
      rt.scheduler.clearPending()
      return
    }
    if(turn&&(task||this.storyReader(rt))&&rt.builder.state.turnActive)this.storyArchive(rt,turn.turnId).observed=true
    // A pending mode/level change (or auto fallback) re-summarizes existing
    // content once even without a new event; the force flag clears on dispatch.
    if(rt.narrativeForce&&latest>0&&rt.scheduler.pendingAt===undefined&&!rt.scheduler.inFlight)rt.scheduler.noteNewContent(now,{critical:true,seq:latest})
    const covered = task||this.storyReader(rt)?rt.summaryBaseSeq:Math.max(rt.builder.state.coveredSeq, rt.summaryBaseSeq)
    if (latest > rt.summaryBaseSeq) {
      const critical = !!(task&&turn?.endRecorded)||this.criticalSince(rt, rt.summaryBaseSeq)
      if (critical) rt.scheduler.noteNewContent(now, { critical: true, seq: latest })
      else if (rt.scheduler.pendingAt === undefined && !rt.scheduler.inFlight) {
        // Schedule only newly committed public text or a new tool receipt.
        // Hidden deltas and hidden-only assistant messages never qualify.
        const state = rt.builder.state
        // A late public receipt belonging to an earlier turn is still new
        // evidence in this same session. Live must cover its seq before the
        // old turn's version can be backfilled.
        const hasToolEvidence=state.turns.some(turn=>turn.units.some(u=>u.tools?.some(t=>t.endedAt!==undefined&&(t.resultSeq??-1)>covered)))
        const publicAppend=state.turns.some(turn=>rt.committedProgress.since(turn.turnIndex,covered))
        // A closed native step is also a fact, but an arbitrary assistant message is not.
        const newStep=rt.eventTimeline.some(e=>e.seq>covered&&e.type==='step/end')
        const storyStart=(task||this.storyReader(rt))&&this.forSession(rt).aiParticipation==='full'&&
          nativeStoryTargets(state,covered,id=>rt.builder.storyNotesForUnit(id)).length>0
        const meaningful=publicAppend||hasToolEvidence||newStep||storyStart
        if (meaningful) rt.scheduler.noteNewContent(now, { critical: false, seq: latest })
      }
    }
    const decision = rt.scheduler.decide(now, gate, intervalMsOf(this.forSession(rt).refreshIntervalSec))
    if (decision === 'call') {
      // Current readers receive public updates immediately. Give the first burst
      // of committed operations the same 3s merge floor as critical events before
      // buying an ordinary slot or consuming an explicitly registered reading.
      // Fixed from the FIRST event; continuous activity cannot starve generation.
      // No new timer, no additional slot, no delay to manual requests / old readers.
      if((task||rt.peer&&rt.p026Reader===rt.peer.signal)&&rt.scheduler.pendingAt!==undefined&&now-Math.max(rt.scheduler.pendingAt,rt.scheduler.lastCallAt??0)<MIN_MERGE_MS)return
      // A paid child batch and the main request share one root slot; wait one tick for
      // the preempted receipt rather than treating that slot as a failed model call.
      if(this.children.preempt(this.rootId(rt)) || this.usageBook.get(this.rootId(rt)).active)return
      void this.runSummary(rt, now)
      return
    }
    // Idle-time historical backfill only when there is no pending/in-flight
    // current-turn request and the scheduler would otherwise skip.
    if (!task && decision === 'skip' && rt.scheduler.pendingAt === undefined && !rt.scheduler.inFlight) {
      this.maybeStartBackfill(rt, now)
    }
  }

  private summaryAllowedIds(journey: SessionJourney): { unitIds: Set<string>; attachUnitIds: Set<string>; groupPrevByUnit: Record<string, string | undefined> } {
    const unitIds = new Set<string>()
    const attach = new Set<string>()
    const groupPrevByUnit: Record<string, string | undefined> = {}
    for (const turn of journey.turns) {
      let prev: string | undefined
      for (const unit of turn.units) {
        unitIds.add(unit.unitId)
        groupPrevByUnit[unit.unitId] = prev
        if (!unit.ai || unit.ai.role === 'spine' || unit.ai.role === 'unclassified') attach.add(unit.unitId)
        prev = unit.unitId
      }
    }
    return { unitIds, attachUnitIds: attach, groupPrevByUnit }
  }


  private trustedSession(rt:Runtime):boolean {
    if(rt.identityConflict)return false
    try {const s=this.ctx.get('sessions')?.get?.(rt.sessionId)
      if(s?.id===rt.sessionId && s.header?.id===rt.sessionId)return true
    }catch{/* readSession header remains a separate authoritative source */}
    return rt.serverHeader?.id===rt.sessionId
  }
  private modelDestination(r:Awaited<ReturnType<typeof resolveSummaryModel>>):string{
    return r.source==='local'?r.provider+':'+r.destination:r.destination+(this.profileKey?' · profile:'+this.profileKey.slice(0,16):' · current host')
  }
  private displayRouteSelection(rt:Runtime):string{
    const selection=this.forSession(rt).summaryModel??{mode:'follow'}
    return JSON.stringify([this.profileKey,selection,selection.mode==='follow'?rt.builder.modelInfo??null:null])
  }
  private currentDisplayDestination(rt:Runtime,p:PluginPreferences,peer:any,now:number):string|undefined{
    const d=rt.displayRoute,status=rt.modelStatus
    // Pause preserves an already-authorized display. Disconnected, revoked,
    // local-only, facts-only, route-changed, and stale-owner views cannot attest it.
    if(!d||!status||!status.ok||!owner(peer)||d.peer!==peer.signal||rt.peer?.signal!==peer.signal||!rt.panelVisible||now<rt.lastPanelPollAt||now-rt.lastPanelPollAt>PANEL_ACTIVE_TTL_MS||!p.firstRunNoticeAck||p.factsOnly||p.aiParticipation==='local-only'||!this.trustedSession(rt)||!this.writable()||this.verifyLiveProfile&&!this.currentScope()||d.selection!==this.displayRouteSelection(rt)||d.provider!==status.provider||d.model!==status.model||d.wireDestination!==status.destination)return
    const root=this.rootId(rt),parent=root===rt.sessionId?p:this.preferencesForId(root)
    if(!parent.firstRunNoticeAck||parent.factsOnly||parent.aiParticipation==='local-only')return
    return d.destination
  }
  private rootId(rt:Runtime):string { return this.children.rootOf(rt.sessionId)??rt.sessionId }
  private legacy(rt:Runtime){ const root=this.rootId(rt);return root===rt.sessionId?rt.builder.state.usage:this.store.get(root)?.usage }
  private budget(rt:Runtime){
    const b=usageReport(this.usageBook.get(this.rootId(rt),this.legacy(rt))).budget
    if(!this.writable())return {...b,stopped:true,reason:'profile-writer-unavailable'}
    if(this.usageBook.broken)return {...b,stopped:true,reason:'storage-unavailable'}
    if(!this.trustedSession(rt))return {...b,stopped:true,reason:'unverified-session'}
    if(this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader))return {...b,stopped:true,reason:'unverified-child-root'}
    return b
  }
  private requestedSummaryMode(rt:Runtime):SummaryNarrativeMode{
    const v=this.forSession(rt).summaryMode
    return v==='full'||v==='light'?v:'auto'
  }
  private narrativeThinking(r:Awaited<ReturnType<typeof resolveSummaryModel>>):NarrativeStatus['thinking']{
    const tc=r.capabilities.thinkingControl
    if(tc==='verified-template-off')return 'off-verified'
    if(tc==='generic-off')return 'off'
    if(r.capabilities.reasoning===false)return 'off'
    if(r.capabilities.reasoning===true)return 'on'
    const caps=r.modelCapabilities??r.capabilityProfile
    return caps?.thinking==='not-supported'?'not-supported':'unknown'
  }
  /** Opaque binding of everything that makes a capability measurement valid:
   * route, model, endpoint, thinking control/template, digest and context. */
  private narrativeBinding(r:Awaited<ReturnType<typeof resolveSummaryModel>>,length:TrialLength='balanced',selection?:ReturnType<typeof normalizeSummaryModel>,outputLimit:number|null=null):string{
    const caps=r.modelCapabilities??r.capabilityProfile
    const think=(r as {think?:unknown}).think
    return narrativeBindingKey({
      source:r.source,provider:r.provider,model:r.model,destination:r.destination,
      protocol:caps?.protocol??r.source,
      ...(r.source==='local'?{baseUrl:r.destination}:{}),
      thinkingControl:r.capabilities.thinkingControl??'',
      ...(think!==undefined?{think:String(think)}:{}),
      templateDigest:r.controlDigest??'',
      digest:r.metadata?.digest??'',
      contextWindow:r.qaContextWindow??r.metadata?.contextWindow??caps?.contextWindow,
      effectiveLightContext:caps?.protocol==='ollama'?Math.min(4096,r.metadata?.contextWindow??4096):caps?.contextWindow??'provider-managed',
      format:caps?.protocol==='ollama'?'json':'text',temperature:r.source==='local'?0.2:'provider-managed',
      outputBudgetProtocol:'plan-wire-v1/'+REQUEST_REFERENCE_PROTOCOL,configuredOutputLimit:outputLimit,routeCapabilities:r.capabilities,
      keepAlive:selection?.mode==='local'?selection.keepAliveMinutes??'default':'provider-managed',
      length,prompt:lightPromptVersion(1),rubric:TRIAL_RUBRIC_VERSION,scope:'live-l1',
    })
  }
  private planNarrative(requested:SummaryNarrativeMode,binding:string|undefined,caps:ModelCapabilities|undefined,evidence:NarrativeCapabilityEvidence|undefined,failures:number,phase:'live'|'closeout'|'backfill'='live',length:TrialLength='balanced'):NarrativeRuntimePlan{
    // Evidence keys use narrativeBindingKey; bind the plan's caps to the same key
    // so narrativeLevel() matches the measured route rather than a second scheme.
    const bound=caps&&binding?{...caps,modelKey:binding}:undefined
    const p=resolveNarrativePlan({requested,binding,evidence:evidence??null,now:this.now(),staleAfterMs:7*24*60*60*1000,phase,length,promptVersion:lightPromptVersion(1),autoLightFailures:failures,...(bound?{caps:bound}:{})})
    return {...p,promptVersion:p.effective==='light'?lightPromptVersion(p.level):GENERATION_PROMPT_VERSION}
  }
  private narrativePlanFor(rt:Runtime,phase:'live'|'closeout'|'backfill'=rt.builder.state.turns.at(-1)?.endedAt!==undefined?'closeout':'live'):NarrativeRuntimePlan{
    const plan=this.planNarrative(this.requestedSummaryMode(rt),rt.narrativeBinding,rt.narrativeCaps,rt.narrativeEvidence,rt.autoLightFailures,phase,this.forSession(rt).generationLength??'balanced')
    const p=this.forSession(rt).aiParticipation!==undefined?{...plan,promptVersion:p028PromptVersion(plan.effective,plan.level)}:plan
    return !rt.narrativeEvidence&&rt.narrativeCapabilityView?.stale===true&&p.requested==='auto'?{...p,autoReason:'auto-evidence-stale',capabilityStale:true,degradedToFull:rt.narrativeCapabilityView.verified===true,fallbackReason:'evidence-binding-mismatch'}:p
  }
  private narrativeSettingsSig(rt:Runtime):string{
    const p=this.forSession(rt)
    return JSON.stringify([p.summaryModel??{mode:'follow'},p.generationLength??'balanced',p.summaryMode??'auto',rt.builder.modelInfo??null])
  }
  /** Output length is a next-request preference, not revocation of an already-sent request. */
  private authorizationKey(rt:Runtime):string{const p=this.forSession(rt);return JSON.stringify([this.profileKey,p.summaryModel??{mode:'follow'},rt.builder.modelInfo,p.summaryMode??'auto',p.aiParticipation??'smart'])}
  private destKey(rt:Runtime):string{
    const sel=this.forSession(rt).summaryModel??{mode:'follow'}
    const model=sel.mode==='follow'?rt.builder.modelInfo:sel
    if(!model||!('model' in model)||!model.model)return ''
    const plan=this.narrativePlanFor(rt)
    return JSON.stringify([this.profileKey??'current host',sel.mode,sel.mode==='local'?sel.protocol:'',sel.mode==='local'?sel.baseUrl:('provider' in model?model.provider:''),model.model,this.forSession(rt).generationLength??'balanced','zh',plan.promptVersion,this.requestedSummaryMode(rt),plan.effective,plan.level,'children-facts-v1'])
  }
  /** Cached AI from another narrative contract (mode/level/prompt version) is
   * not coverage for the current plan. Checked once at hydration so an offline
   * mode change regenerates the current content once, while a same-mode restart
   * still pays nothing. */
  private narrativeCoverageMismatch(rt:Runtime):boolean{
    const plan=this.narrativePlanFor(rt),turn=rt.builder.state.turns.at(-1)
    if(!turn)return false
    const contract=(p:{promptVersion?:string;narrativeMode?:'light'|'full';narrativeLevel?:1|2|3}|undefined):string|undefined=>{
      if(!p)return undefined
      const version=p.promptVersion??''
      const mode=p.narrativeMode??(/^r(?:1148|1149|12)-light/.test(version)?'light':'full')
      const level=p.narrativeLevel??(mode==='light'?([LIGHT_LEVEL2_GENERATION_PROMPT_VERSION,'r1148-light2-v1','r1149-light2-v1'].includes(version)?2:1):3)
      return version+'|'+mode+'|'+level
    }
    const want=plan.promptVersion+'|'+plan.effective+'|'+plan.level
    for(const u of turn.units){
      const ai=u.ai;if(!ai||(ai.coveredSeq??0)<u.seqRange[1])continue
      const c=contract(ai.provenance??{promptVersion:ai.promptVersion})
      if(c&&c!==want)return true
    }
    const wp=turn.waypoint
    if(wp?.isAiGenerated){
      const c=contract(wp.provenance)
      if(c&&c!==want)return true
    }
    return false
  }
  /** Do not let a changed artifact come back to life if a mutable tag changes back. */
  private invalidateMeasurement(rt:Runtime):void{
    rt.narrativeEvidence=undefined
    if(rt.narrativeCapabilityView)rt.narrativeCapabilityView={...rt.narrativeCapabilityView,stale:true}
    rt.narrativeBinding=undefined;rt.narrativeCaps=undefined;rt.narrativeThinking=undefined;rt.successfulTrial=undefined
    rt.autoLightFailures=0
  }
  /** Once a panel has acquired evidence, periodically recheck metadata only. Polling,
   * switching panes and changing display density never authorizes an inference request. */
  private pollMeasurement(rt:Runtime,peer:any,now:number):void{
    if(!this.gateOpen(rt,now)||!rt.narrativeEvidence || rt.bindingProbeBusy || rt.scheduler.inFlight || now-(rt.lastBindingProbe??-Infinity)<15_000)return
    const binding=rt.narrativeBinding,sig=this.narrativeSettingsSig(rt),epoch=rt.epoch,evidence=rt.narrativeEvidence
    if(!binding||!owner(peer))return
    const selection=this.forSession(rt).summaryModel??{mode:'follow'} as const
    rt.lastBindingProbe=now;rt.bindingProbeBusy=true
    const current=()=>!this.disposed&&rt.narrativeEvidence===evidence&&rt.epoch===epoch&&this.runtimes.get(rt.sessionId)===rt&&rt.peer?.signal===peer.signal&&owner(peer)&&this.narrativeSettingsSig(rt)===sig
    const invalidate=()=>{if(!current())return;this.invalidateMeasurement(rt);rt.modelStatus={ok:false,state:'quality-required',message:'模型版本或设置已变化，请重新测试。'}}
    void this.inspectModel(this.ctx.get('llm'),selection,rt.builder.modelInfo??{},AbortSignal.any([peer.signal,AbortSignal.timeout(3000)]),{probeCapabilities:true})
      .then(r=>{if(this.narrativeBinding(r,this.forSession(rt).generationLength??'balanced',selection,this.budget(rt).outputLimit)!==binding)invalidate()},invalidate)
      .finally(()=>{rt.bindingProbeBusy=false})
  }
  private readonly inspectModel=resolveSummaryModel
  private controlRoute(r:{provider:string;model:string;destination:string}){return JSON.stringify([r.provider,r.model,r.destination])}
  private permitKey(r:Awaited<ReturnType<typeof resolveSummaryModel>>,selection:ReturnType<typeof normalizeSummaryModel>|undefined){
    const tc=r.capabilities.thinkingControl
    if(tc!==undefined){
      if(tc==='verified-template-off'&&(!r.controlDigest||!/^[a-f0-9]{64}$/.test(r.controlDigest)))return
      return JSON.stringify([tc,normalizeSummaryModel(selection),this.controlRoute(r),r.controlDigest??'',r.metadata?.digest??'',r.capabilities])
    }
    return r.manual?JSON.stringify(normalizeSummaryModel(selection)):undefined
  }
  private permitCurrent(rt:Runtime,r:Awaited<ReturnType<typeof resolveSummaryModel>>,selection:ReturnType<typeof normalizeSummaryModel>|undefined,task?:TurnTask){
    if(!r.manual&&r.capabilities.thinkingControl===undefined)return true
    const key=this.permitKey(r,selection)
    if(task)return !!key&&task.permit?.dest===key
    return !!key&&rt.successfulTrial?.dest===key&&rt.successfulTrial.peerSignal===rt.peer?.signal&&owner(rt.peer)
  }
  private revokeControlPermits(route:string){for(const v of this.runtimes.values()){if(v.successfulTrial?.controlRoute===route)v.successfulTrial=undefined;if(v.turnTask?.permit?.controlRoute===route)v.turnTask.permit=undefined}}
  private async resolve(rt:Runtime,signal:AbortSignal,selection=this.forSession(rt).summaryModel,trial=false){
    const auth=this.requestOwner(rt,signal)
    if(!auth.valid())throw new AdmissionBlocked('当前会话不允许模型调用')
    const epoch=rt.epoch
    const current=rt.builder.modelInfo??{}
    const useCurrent=JSON.stringify(selection??{mode:'follow'})===JSON.stringify(this.forSession(rt).summaryModel??{mode:'follow'})
    const sig=this.narrativeSettingsSig(rt)
    try{
      // Production resolves through the adapter's generic capability probe;
      // direct API/test callers keep their default (opt-in) behaviour.
      const r=await this.inspectModel(this.ctx.get('llm'),selection,current,signal,{probeCapabilities:true})
      if(signal.aborted||this.runtimes.get(rt.sessionId)!==rt||this.narrativeSettingsSig(rt)!==sig||rt.epoch!==epoch||!auth.valid())throw new Error('aborted')
      if(useCurrent){
        const nextBinding=this.narrativeBinding(r,this.forSession(rt).generationLength??'balanced',selection,this.budget(rt).outputLimit)
        if(rt.narrativeBinding&&rt.narrativeBinding!==nextBinding)this.invalidateMeasurement(rt)
        rt.narrativeBinding=nextBinding
        rt.narrativeCaps=r.modelCapabilities??r.capabilityProfile
        rt.narrativeThinking=this.narrativeThinking(r)
      }
      if(useCurrent&&!this.fullRoutePermitted(rt,r))throw new AdmissionBlocked('当前AI 主导的模型路线尚未重新确认')
      const permitted=this.permitCurrent(rt,r,selection,auth.task)
      if(auth.task&&permitted)auth.task.destination=this.modelDestination(r)
      if(useCurrent)rt.displayRoute=permitted&&rt.peer?.signal?{selection:this.displayRouteSelection(rt),provider:r.provider,model:r.model,destination:this.modelDestination(r),wireDestination:r.destination,peer:rt.peer.signal}:undefined
      if(useCurrent)rt.modelStatus={ok:permitted,state:permitted?'ready':'quality-required',message:permitted?'模型路由已解析':r.manual?'此本机服务无模型目录，请先显式试生成验证这个模型。':CONTROL_QUALITY_MESSAGE,provider:r.provider,model:r.model,destination:r.destination}
      if(!trial&&!permitted){if(r.capabilities.thinkingControl!==undefined)rt.successfulTrial=undefined;throw new QualityRequired(r.manual?'此本机服务无模型目录，请先显式试生成验证这个模型':CONTROL_QUALITY_MESSAGE)}
      return {...r,settingsKey:this.authorizationKey(rt)}
    }catch(e){
      if(!signal.aborted&&useCurrent&&!(e instanceof QualityRequired))rt.modelStatus={ok:false,state:'unavailable',message:e instanceof Error?redactSecrets(e.message).slice(0,160):'模型不可用'}
      throw e
    }
  }
  private usageMeta(rt:Runtime,r:Awaited<ReturnType<typeof resolveSummaryModel>>,kind:UsageKind,turn:string|undefined,retry:boolean,estimateInput:number):UsageMeta {
    return {model:r.source+':'+r.provider+'/'+r.model+' @ '+this.modelDestination(r),kind,turn:turn??rt.sessionId,scope:kind==='child-batch'||this.rootId(rt)!==rt.sessionId?'children':'main',retry,estimateInput}
  }
  // Capture the PUBLIC note texts and semantic cursors synchronously with the Journey.
  // Capability discovery is async: an append in that gap belongs to a later request,
  // not to this request's earlier coverage/receipt. Never retain raw events or send extra data.
  private generationBasis(rt:Runtime,j:SessionJourney,phase:'live'|'closeout'|'backfill',seq:number,turn:string|undefined,force:boolean,selected:PluginPreferences){
    const focus=turn===undefined?j.turns.at(-1):j.turns.find(t=>t.turnId===turn)
    const notes=new Map<string,string>()
    const transitions=new Map<string,{seq:number;text:string}>()
    const lastUpdate=new Map<string,{seq:number;text:string}>()
    if(phase!=='backfill')for(const u of focus?.units??[]){
      const updates=selected.aiParticipation!==undefined?rt.builder.generationNotesForUnit(u.unitId,phase==='live').filter(n=>n.seq<=seq):[]
      const text=selected.aiParticipation!==undefined?updates.map(n=>n.text).join('\n'):rt.builder.committedVisibleProgressForUnit(u.unitId,seq)
      // Full participation can recognize a fresh, source-owned progress update
      // between two completed operations within a single long-running unit.
      const update=updates.at(-1)
      if(phase==='live'&&update)lastUpdate.set(u.unitId,{seq:update.seq,text:update.text})
      if(phase==='live'&&update&&u.tools?.length&&u.tools.every(t=>t.endedAt!==undefined&&t.intentCategory!=='subagent')){
        const before=u.tools.filter(t=>t.resultSeq&&t.resultSeq>t.seq&&t.resultSeq<update.seq&&t.stepId!==update.stepId)
        const after=u.tools.some(t=>t.seq>update.seq&&t.resultSeq&&t.resultSeq>t.seq&&t.resultSeq<=seq)
        const prior=updates.at(-2)
        // A second distinct public observation following a different completed
        // operation need not wait for a third call. No timers or partial tokens.
        const advanced=!!prior&&prior.seq<update.seq&&prior.stepId!==update.stepId&&
          !updates.slice(0,-1).some(n=>n.text===update.text)&&before.some(t=>t.seq>prior.seq)&&
          (new Set(before.map(t=>t.targetPath).filter(Boolean)).size>=2||
           selected.aiParticipation==='full'&&new Set(before.filter(t=>t.intentCategory==='command').map(t=>t.stepId)).size>=2)
        if(before.length&&(after&&selected.aiParticipation==='full'||advanced))
          transitions.set(u.unitId,{seq:update.seq,text:update.text})
      }
      if(text)notes.set(u.unitId,text)
    }
    const forceNow=force||rt.narrativeForce===true
    const stageSession=createHash('sha256').update(rt.sessionId).digest('hex')
    const persisted=this.usageBook.get(this.rootId(rt),this.legacy(rt)).stageThrough?.[stageSession]
    const participationSinceSeq=selected.aiParticipation!==undefined&&!forceNow?Math.max(rt.participationSentThrough??0,persisted?.through??0,rt.suppressedThrough??0,rt.builder.historicalReadOnlyThrough):undefined
    const opts={phase,...(phase==='live'&&selected.aiParticipation!==undefined?{lastUpdate,wholeGoal:rt.builder.generationGoalForTurn(focus?.turnId)}:{}),publicSource:'committed-human-append' as const,generationLength:selected.generationLength??'balanced',coveredSeq:seq,focusTurnId:turn,previousCoverage:rt.generation.previousCoverage(),previousKey:rt.generation.previousKey,acceptedCoverage:Object.fromEntries(rt.accepted),reviewedSemanticKey:rt.reviewedKey,committedUpdates:rt.committedProgress.count(focus?.turnIndex??0),force:forceNow,participation:selected.aiParticipation,participationSinceSeq}
    return {transitions,publicNote:(id:string)=>notes.get(id)??'',opts,deferred:[...rt.deferred]}
  }
  private buildRequest(rt:Runtime,j:SessionJourney,phase:'live'|'closeout'|'backfill',seq:number,small:boolean,turn?:string,force=false,selected=this.forSession(rt),basis=this.generationBasis(rt,j,phase,seq,turn,force,selected)){
    const plan=this.narrativePlanFor(rt,phase),opts={...basis.opts,smallModel:small,narrativeMode:plan.effective,narrativeLevel:plan.level}
    const normal=buildGenerationRequest(j,basis.publicNote,opts)
    if(!basis.deferred.length||!normal.shouldSend||!opts.force&&normal.semanticKey===opts.previousKey)return normal
    // A newly meaningful event or explicit rerun may revisit missed targets without buying identical polls.
    const coverage={...opts.previousCoverage}
    for(const id of basis.deferred)delete coverage[id]
    return buildGenerationRequest(j,basis.publicNote,{...opts,previousCoverage:coverage})
  }
  private source(r:Awaited<ReturnType<typeof resolveSummaryModel>>,p:GenerationRequest,seq:number){
    const base={source:r.source,provider:r.provider,model:r.model,destination:this.modelDestination(r),language:'zh' as const,length:p.generationLength,promptVersion:p.promptVersion,coveredSeq:seq}
    // full keeps the historical provenance shape (mode/level implicit); light
    // records the actual contract so caches/coverage can never mix the two.
    return p.narrativeMode==='light'?{...base,narrativeMode:'light' as const,narrativeLevel:(p.narrativeLevel??1) as 1|2|3}:base
  }
  private choiceRoute(rt:Runtime,sel:ReturnType<typeof normalizeSummaryModel>|undefined,protocol:WireProtocol,semantic=false){
    const selection=sel??{mode:'follow'},info=selection.mode==='follow'?rt.builder.modelInfo:selection
    if(!info?.model)return
    const provider=selection.mode==='local'?'local-'+selection.protocol:('provider' in info?info.provider:undefined)
    if(!provider)return
    return routeId(provider,info.model,(selection.mode==='local'?selection.baseUrl:'DSH:'+provider)+(semantic?'|session-reading-p025':''),protocol)
  }
  private acceptWatermarks(rt:Runtime,p:GenerationRequest,q:GenerationQuality){
    for(const id of q.coveredUnitIds){const tag=p.fingerprintByUnit[id];if(tag){rt.accepted.delete(id);rt.accepted.set(id,tag)}rt.deferred.delete(id)}
    for(const id of q.deferredUnitIds){rt.deferred.add(id);rt.accepted.delete(id)}
    if(q.globalCovered)rt.reviewedKey=p.semanticKey
    while(rt.accepted.size>256)rt.accepted.delete(rt.accepted.keys().next().value!)
    while(rt.deferred.size>256)rt.deferred.delete(rt.deferred.keys().next().value!)
  }
  private async execute(rt:Runtime,r:Awaited<ReturnType<typeof resolveSummaryModel>>&{settingsKey:string},prompt:{system:string;user:string;outputBudget:GenerationRequest['outputBudget'];stage?:UsageMeta['stage'];minOutputTokens?:number;story?:boolean;semanticTrialCap?:512;semanticContract?:SemanticReadingProtocol;semanticReceipt?:(receipt:UsageReceipt)=>void;canDispatch?:()=>boolean;onDispatched?:()=>void},kind:UsageKind,turn:string|undefined,signal:AbortSignal,retry:boolean,apply:(r:SummaryCallResult)=>{status:'adopted'|'partial'|'unchanged'|'rejected';structure:'valid'|'invalid';facts:'pass'|'partial'|'fail'|'not-assessed';reasonCodes?:readonly string[]},onReviewedRejection?:()=>void):Promise<boolean>{
    let ticket:ReturnType<UsageStore['dispatch']>|undefined,routeTicket:ReturnType<RouteControl['reserve']>|undefined,receipt:UsageReceipt&{controlCode?:LocalControlCode;nativeFinishKind?:string;hardCapExceeded?:boolean}={},outcome:UsageOutcome='failed',undo:(()=>void)|undefined,wireCap:number|undefined
    const root=this.rootId(rt),meta=this.usageMeta(rt,r,kind,turn,retry,estimateTokensFromChars(prompt.system+prompt.user))
    if(prompt.stage)meta.stage=prompt.stage
    const protocol:WireProtocol=kind==='child-batch'?'child-selection':kind==='trial'||kind==='quality-trial'&&'narrativeMode' in prompt&&prompt.narrativeMode==='light'?'self-check':'summary',rid=routeId(r.provider,r.model,kind==='semantic-audit'?r.destination+'|audit-v1':prompt.semanticTrialCap?r.destination+(prompt.semanticContract?'|session-reading-p025':'|session-semantic-v1'):r.destination,protocol)
    const sem='semanticKey' in prompt?String(prompt.semanticKey):'coverageKey' in prompt?String(prompt.coverageKey):''
    const attemptKey=sem?JSON.stringify([r.provider,r.destination,r.model,sem]):''
    const trial=kind==='trial'||kind==='quality-trial'
    const epoch=rt.epoch
    const auth=this.requestOwner(rt,signal)
    const stillAuthorized=()=>rt.epoch===epoch&&auth.valid()&&this.fullRoutePermitted(rt,r)&&this.authorizationKey(rt)===r.settingsKey&&(trial||this.permitCurrent(rt,r,this.forSession(rt).summaryModel,auth.task)) && (kind!=='child-batch'||!prompt.canDispatch||prompt.canDispatch())
    const narrativePrompt=prompt as Partial<GenerationRequest>
    const admission=()=>{const rootBudget=this.budget(rt),budget=prompt.semanticTrialCap?{...rootBudget,outputLimit:Math.min(rootBudget.outputLimit??Infinity,rootBudget.spent+prompt.semanticTrialCap)}:rootBudget
      const b=planWireBudget(prompt.outputBudget,r.capabilities,budget,prompt.minOutputTokens,prompt.story);if(prompt.semanticTrialCap&&(b.state!=='hard'||b.maxTokens===undefined||b.maxTokens>prompt.semanticTrialCap))throw new AdmissionBlocked('本次试用没有可核实的输出上限或剩余额度，未派发');if(kind!=='semantic-audit')rt.admission=b
      if(narrativePrompt.narrativeMode==='light'||narrativePrompt.narrativeMode==='full')rt.narrativeBudget={mode:narrativePrompt.narrativeMode,level:narrativePrompt.narrativeLevel??(narrativePrompt.narrativeMode==='light'?1:3),phase:narrativePrompt.phase,length:narrativePrompt.generationLength,visibleTargetTokens:prompt.outputBudget.visibleTargetTokens,...(b.maxTokens!==undefined?{maxTokens:b.maxTokens}:{}),state:b.state}
      if(b.state==='no-room'||b.state==='unknown-hard-cap')throw new AdmissionBlocked(b.message)
      return b}
    if(signal.aborted||!stillAuthorized())throw new Error('gate-closed')
    const initial=admission()
    if(this.routes.state(rid,protocol).paused)throw new AdmissionBlocked('此路线保护限制已生效，未发出请求')
    try{
      const referenceWire=Array.isArray(narrativePrompt.targetUnitIds)&&Array.isArray(narrativePrompt.allowedReferenceIds)&&narrativePrompt.phase?isolateGenerationReferences(narrativePrompt as GenerationRequest,randomBytes(6).toString('hex'),[rt.sessionId,...rt.builder.state.turns.flatMap(t=>[t.turnId,...t.units.flatMap(u=>[u.unitId,...u.toolCallIds])])]):undefined
      if(referenceWire)meta.estimateInput=estimateTokensFromChars(referenceWire.system+referenceWire.user)
      const result=await callSummaryModel(r.llm,{provider:r.provider,model:r.model,system:referenceWire?.system??prompt.system,user:referenceWire?.user??prompt.user,signal,maxOutputTokens:initial.maxTokens,timeoutMs:r.timeoutMs??60_000,
        onDispatch:()=>{
          if(signal.aborted||this.disposed||this.runtimes.get(rt.sessionId)!==rt||!stillAuthorized())throw new Error('gate-closed')
          if(prompt.canDispatch&&!prompt.canDispatch())throw new Error('gate-closed')
          if(!this.trustedSession(rt)||this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader))throw new AdmissionBlocked('未能核实当前主任务身份，未调用模型')
          const fresh=admission()
          if(!this.writable())throw new AdmissionBlocked('档案处于只读状态，未发出请求')
          routeTicket=this.routes.reserve(rid,protocol)
          if(attemptKey && rt.lastAttempts.has(attemptKey))meta.retry=true
          try{ticket=this.usageBook.dispatch(root,meta,this.legacy(rt));this.writer?.holdDispatch()}catch(e){this.routes.release(rid,routeTicket);routeTicket=undefined;throw e}
          if(attemptKey){
            rt.lastAttempts.delete(attemptKey);rt.lastAttempts.set(attemptKey,this.now())
            if(rt.lastAttempts.size>128)rt.lastAttempts.delete(rt.lastAttempts.keys().next().value!)
          }
          if(kind!=='backfill'&&!trial&&kind!=='child-batch'&&'semanticKey' in prompt){
            if(!prompt.story)undo=rt.generation.recordSent(prompt as GenerationRequest)
            rt.lastAttemptSeq=prompt.story?prompt.stage?.through:rt.builder.state.latestSeq
          }
          try{prompt.onDispatched?.()}catch(e){
            // A pre-stream callback can revoke a grant. This reservation never
            // reached the adapter and must not be counted as physical dispatch.
            undo?.();if(ticket){this.usageBook.undispatched(ticket);this.writer?.settled();ticket=undefined}
            if(routeTicket){this.routes.release(rid,routeTicket);routeTicket=undefined}
            throw e
          }
          wireCap=initial.maxTokens===undefined?fresh.maxTokens:fresh.maxTokens===undefined?initial.maxTokens:Math.min(initial.maxTokens,fresh.maxTokens)
          return {maxTokens:fresh.maxTokens}
        },
        onReceipt:value=>{
          const u=value.usage,actual=u?.outputTokens
          const consumed=actual===undefined?undefined:actual+(u?.reasoningIncludedInOutput===false?u.reasoningTokens??0:0)
          receipt={...value,...(wireCap!==undefined&&consumed!==undefined&&consumed>wireCap?{hardCapExceeded:true}:{})}
          prompt.semanticReceipt?.(value)
        }
      })
      if(signal.aborted||this.runtimes.get(rt.sessionId)!==rt||this.disposed||!stillAuthorized())throw new Error('aborted')
      if(receipt.hardCapExceeded)throw new SummaryParseError('模型返回的已报告用量超过本次硬上限；已停止该路线')
      if(['length','max_tokens','max-tokens'].includes(result.finishKind??''))throw new SummaryParseError('输出因模型长度上限中断')
      const decoded=referenceWire?.decode(result.text)
      const reviewed=decoded?{...result,text:decoded.text,wireEstimate:{input:meta.estimateInput,output:estimateTokensFromChars(result.text)},...(!decoded.ok?{referenceViolation:decoded.reason}:{})}:result
      const verdict=apply(reviewed)
      receipt.quality={structure:verdict.structure,facts:verdict.facts};outcome=verdict.status==='rejected'?'invalid':verdict.status
      // The response reached the assessor and it rejected the result. This is
      // still a paid, invalid response, but not a provider/transport failure.
      // Truncation and hard controls throw before assessment; never use this
      // path to clear a protection failure or accept the rejected content.
      if(outcome==='invalid'&&(kind==='live'||kind==='closeout'||kind==='backfill'||kind==='manual')&&protocol==='summary'&&!receipt.controlCode&&!receipt.hardCapExceeded)onReviewedRejection?.()
      return outcome!=='invalid'
    }catch(e){
      // Only the checked local adapter can attest this specific post-dispatch protocol violation.
      // If the panel or route changed in the meantime the selected old route is still accountable.
      if(kind==='semantic-audit'){outcome=signal.aborted?'cancelled':'failed';throw e}
      if(ticket&&r.source==='local'&&r.capabilities.thinkingControl!==undefined&&e instanceof LocalControlRejection){
        outcome='invalid';receipt.controlCode=e.code;receipt.quality={facts:'not-assessed'};this.revokeControlPermits(this.controlRoute(r))
      }else if((e as {state?:unknown})?.state==='thinking-control-rejected'){
        // The model refused our explicit thinking-off request. Disable this
        // controlled route instead of retrying or silently switching models.
        outcome='invalid';receipt.controlCode='off-invalid-receipt';receipt.quality={facts:'not-assessed'}
        this.revokeControlPermits(this.controlRoute(r))
        if(rt.narrativeBinding&&r.capabilities.thinkingControl!==undefined)rt.narrativeThinking='not-supported'
        rt.modelStatus={...(rt.modelStatus??{ok:false,state:'unavailable',message:''}),ok:false,state:'thinking-control-rejected',message:'本机模型拒绝了关闭思考的受控请求；已暂停此路线，未自动换模型或换云。'}
      }else if(signal.aborted||this.runtimes.get(rt.sessionId)!==rt||this.disposed||!stillAuthorized()){if(!ticket||this.forSession(rt).aiParticipation===undefined)undo?.();outcome='cancelled'}
      else if(e instanceof SummaryParseError||(e instanceof Error&&e.message==='summary-empty-response')){
        outcome='invalid';if(e instanceof SummaryParseError&&'quality' in e && e.quality)receipt.quality=e.quality as UsageReceipt['quality']
      }
      throw e
    }finally{
      if(ticket && outcome==='invalid' && !trial && kind!=='child-batch' && 'targetUnitIds' in prompt && Array.isArray(prompt.targetUnitIds)){
        for(const id of prompt.targetUnitIds)if(typeof id==='string')rt.deferred.add(id)
        while(rt.deferred.size>256)rt.deferred.delete(rt.deferred.keys().next().value!)
      }
      if(attemptKey&&ticket&&['adopted','partial','unchanged'].includes(outcome))rt.lastAttempts.delete(attemptKey)
      if(ticket)this.usageBook.finish(ticket,outcome,receipt)
      if(routeTicket){try{if(ticket)this.routes.finish(rid,routeTicket,outcome,receipt);else this.routes.release(rid,routeTicket)}finally{if(ticket)this.writer?.settled()}}
    }
  }
  private applyReview(rt:Runtime,r:Awaited<ReturnType<typeof resolveSummaryModel>>,prompt:GenerationRequest,raw:string,allowed:ParseAllowed,seq:number,turnId?:string,backfill=false){
    const assessed=assessGenerationResponse(raw,prompt,allowed,r.source),q=assessed.quality,prev=rt.builder.state.coveredSeq
    const before=new Map(rt.builder.state.turns.flatMap(t=>t.units).map(u=>[u.unitId,u.ai?.coveredSeq??0] as const))
    if(q.status==='adopted'||q.status==='partial'){
      rt.builder.applyAiPatch(assessed.patch,{seq,model:r.provider+'/'+r.model,generatedAt:this.now(),promptVersion:prompt.promptVersion,turnId,backfill,waypointDeferred:q.waypointDeferred,provenance:this.source(r,prompt,seq)})
      for(const id of q.deferredUnitIds){
        const u=rt.builder.state.turns.flatMap(t=>t.units).find(x=>x.unitId===id)
        if(u?.ai&&q.acceptedUnitIds.includes(id)){
          // Accepted text is displayable, but its full review is deferred: never stamp a
          // fake coverage watermark (0 was previously written on first partial adoption).
          // Remove coveredSeq instead of keeping an old value for different text: the old
          // watermark cannot certify this new prose. A fingerprint on the accepted text
          // lets a restart skip the identical request while new facts retry once.
          delete (u.ai as {coveredSeq?:number}).coveredSeq
          if(u.ai.provenance)delete (u.ai.provenance as {coveredSeq?:number}).coveredSeq
          u.ai.coverageDeferred=true;u.ai.evidenceThroughSeq=seq
          const tag=prompt.fingerprintByUnit[id]
          if(tag)u.ai.acceptedFingerprint=tag;else delete u.ai.acceptedFingerprint
        }
      }
    }
    if(!backfill)rt.builder.state.coveredSeq=q.globalCovered&&!q.deferredUnitIds.length?Math.max(prev,seq):prev
    this.acceptWatermarks(rt,prompt,q)
    return assessed
  }
  private async runChildBatch(root:string,turn:string,args:ChildSubmit):Promise<boolean>{
    const rt=this.runtimes.get(root)
    if(!rt||!this.gateOpen(rt,this.now())||!args.canDispatch()||rt.scheduler.inFlight||rt.scheduler.pendingAt!==undefined||this.forSession(rt).childSummaryMode!=='auto'||args.signal.aborted||this.budget(rt).stopped)return false
    const ctl=new AbortController(),abort=()=>ctl.abort(new Error('aborted'));args.signal.addEventListener('abort',abort,{once:true});if(args.signal.aborted)abort()
    try{
      const rid=this.choiceRoute(rt,this.forSession(rt).summaryModel,'child-selection')
      if(rid&&this.routes.state(rid,'child-selection').paused)return false
      const r=await this.resolve(rt,ctl.signal)
      if(rt.scheduler.inFlight||rt.scheduler.pendingAt!==undefined||this.forSession(rt).childSummaryMode!=='auto'||!this.gateOpen(rt,this.now())||!args.canDispatch())return false
      let selected=args
      for(let n=args.outputBudget.targetCount;n>0;n--){
        const next=n===args.outputBudget.targetCount?args:args.forCount?.(n)
        if(!next)continue
        const b=planWireBudget(next.outputBudget,r.capabilities,this.budget(rt),next.minOutputTokens);rt.admission=b
        if(b.state==='hard'||b.state==='soft'){selected=next;break}
        if(b.state==='unknown-hard-cap'||n===1)return false
      }
      return await this.execute(rt,r,selected,'child-batch',turn,ctl.signal,false,res=>{
        const v=selected.applyDetailed?.(res.text) as (ReturnType<ChildSubmit['applyDetailed']>&{structure?:'valid'|'invalid';facts?:'pass'|'partial'|'fail'|'not-assessed'})|undefined
        const k=v?.kind??(selected.apply(res.text)?'adopted':'invalid')
        return {status:k==='invalid'?'rejected':k,structure:v?.structure??(k==='invalid'?'invalid':'valid'),facts:v?.facts??(k==='invalid'?'not-assessed':k==='partial'?'partial':'pass')}
      })
    }catch{return false}finally{args.signal.removeEventListener('abort',abort)}
  }
  /** The sample belongs to the plugin, not the current session. It is never cached. */
  private qualitySample(small:boolean,selected:PluginPreferences){
    const t=1_700_000_000_000,s=makeRuntime('anonymous-demo',t),b=s.builder
    for(const [i,[type,data]] of ([
      ['turn/start',{turn:1}],['user/message',{role:'user',id:'demo-user',source:{kind:'user'},content:[{type:'text',text:'核对样例文档的修改请求。'}]}],
      ['step/start',{turn:1,step:1}],['tool/call',{turn:1,step:1,callId:'demo-edit',name:'edit',arguments:JSON.stringify({file_path:'example.md'})}],
      ['approval/asked',{id:'demo-approval',callId:'demo-edit',toolName:'edit',reason:'需要人工决定'}],
    ] as const).entries()){b.apply({type,seq:i+1,time:t+i,data,...(type==='user/message'?{surfaceOp:'append'}:{})},t+i)}
    const j=b.snapshot(t+10),p=buildGenerationRequest(j,()=>'',{phase:'live',generationLength:selected.generationLength??'balanced',coveredSeq:j.latestSeq,focusTurnId:j.turns.at(-1)?.turnId,publicSource:'committed-human-append',force:true,smallModel:small,narrativeMode:'full',narrativeLevel:3})
    return {s,j,p,allowed:this.summaryAllowedIds(j)}
  }
  private emptyCapabilityView(message:string):NarrativeCapabilityView{
    return {key:'',samples:0,adopted:0,partial:0,rejected:0,factFailures:0,recommendedMode:'full',verified:false,testedAt:this.now(),summary:message,details:[],availability:'unavailable',speed:'unknown',chinese:'unknown',facts:'unknown',classification:'unknown'}
  }
  private narrativeStatus(rt:Runtime):NarrativeStatus{
    const phase=rt.builder.state.turns.at(-1)?.endedAt!==undefined?'closeout':'live'
    const length=this.forSession(rt).generationLength??'balanced'
    const requested=this.requestedSummaryMode(rt),plan=this.narrativePlanFor(rt,phase)
    const budget=rt.narrativeBudget&&rt.narrativeBudget.phase===phase&&rt.narrativeBudget.length===length&&rt.narrativeBudget.mode===plan.effective&&rt.narrativeBudget.level===plan.level?rt.narrativeBudget:undefined
    const capability=rt.narrativeCapabilityView?{...rt.narrativeCapabilityView,stale:rt.narrativeCapabilityView.stale===true||!rt.narrativeBinding||rt.narrativeCapabilityView.key!==rt.narrativeBinding||plan.capabilityStale===true}:undefined
    return {requested,planScope:{phase,length},effective:plan.effective,level:plan.level,autoReason:plan.autoReason,thinking:rt.narrativeThinking??'unknown',promptVersion:plan.promptVersion,
      ...(budget?{visibleTargetTokens:budget.visibleTargetTokens,outputBudget:budget.maxTokens??null,...(budget.state?{budgetState:budget.state as NarrativeStatus['budgetState']}:{})}:{}),
      ...(plan.degradedToFull?{degradedToFull:true}:{}),...(plan.fallbackReason?{fallbackReason:plan.fallbackReason}:{}),
      ...(capability?{capability}:{}),...(rt.narrativeLastRun?{lastRun:rt.narrativeLastRun}:{})}
  }
  private capabilityView(ev:NarrativeCapabilityEvidence,plan:NarrativeRuntimePlan,binding:string,details:string[],rows:NarrativeTrialOutcome[]):NarrativeCapabilityView{
    const durations=ev.durations??[]
    const averageMs=ev.averageMs??(durations.length?Math.round(durations.reduce((a,b)=>a+b,0)/durations.length):undefined)
    const unavailable=rows.length===0||rows.every(r=>r.reasonCodes?.some(c=>c==='transport-failed'||c==='timeout'||c==='cancelled'))
    const availability:NarrativeCapabilityView['availability']=unavailable?'unavailable':'ok'
    const speed:NarrativeCapabilityView['speed']=averageMs===undefined?'unknown':averageMs<2500?'fast':averageMs<=9000?'normal':'slow'
    const chinese:NarrativeCapabilityView['chinese']='unknown'
    const facts:NarrativeCapabilityView['facts']=ev.samples===0?'unknown':ev.factFailures>0?'fail':ev.qualifiedSamples===ev.samples?'good':rows.some(r=>r.facts==='pass'||r.facts==='partial')?'partial':'unknown'
    const classification:NarrativeCapabilityView['classification']=plan.effective!=='light'?'unknown':plan.level===2?(ev.adopted>0?'usable':'fair'):'not-applicable'
    const speedText:Record<string,string>={fast:'较快',normal:'一般',slow:'较慢',unknown:'未知'}
    const chineseText:Record<string,string>={good:'较好',fair:'一般',review:'需复核',unknown:'未知'}
    const factsText:Record<string,string>={good:'抽样通过',partial:'抽样部分通过',fail:'抽样失败',unknown:'未知'}
    const classText:Record<string,string>={usable:'增强解释字段可用',fair:'基础字段可用','not-applicable':'基础模式无需分类',unknown:'未知'}
    const verdict=ev.verified?'仅通过所测实时基础范围；尚未测首屏质量或与完整方式比较。':'尚不能自动使用轻量概括；未测首屏质量或比较方式。'
    const summary=`匿名抽样 ${ev.samples} 次：采纳 ${ev.adopted}；必需事实完整 ${ev.qualifiedSamples??0} 次。${verdict}`
    return {...ev,binding:ev.binding??binding,stale:ev.key!==binding,details,averageMs,availability,speed,chinese,facts,classification,summary}
  }
  /** Three fixed anonymous samples. Never read session/task data; never cached. */
  private capabilitySample(index:number,length:TrialLength='balanced'){
    const t=1_700_000_000_000,s=makeRuntime('anonymous-capability-'+index,t),b=s.builder
    const ev=(seq:number,type:string,data:any)=>b.apply({type,seq,time:t+seq,data,...(type==='user/message'||type==='tool/result'||type==='assistant/message'?{surfaceOp:'append'}:{})},t+seq)
    const begin=(goal:string)=>{ev(1,'turn/start',{turn:1});ev(2,'user/message',{role:'user',id:'demo-user',source:{kind:'user'},content:[{type:'text',text:goal}]});ev(3,'step/start',{turn:1,step:1})}
    const toolResult=(seq:number,callId:string,text:string,extra:Record<string,unknown>={})=>ev(seq,'tool/result',{turn:1,step:1,message:{role:'tool',id:'r-'+seq,toolCallId:callId,source:{kind:'tool',callId},isError:false,content:[{type:'text',text}]},...extra})
    if(index===0){
      begin('核对匿名样例文档的修改请求。')
      ev(4,'tool/call',{turn:1,step:1,callId:'demo-edit',name:'edit',arguments:JSON.stringify({file_path:'example.md'})})
      ev(5,'approval/asked',{id:'demo-approval',callId:'demo-edit',toolName:'edit',reason:'需要人工决定'})
    }else if(index===1){
      begin('运行匿名样例测试并报告结果。')
      ev(4,'tool/call',{turn:1,step:1,callId:'demo-test',name:'bash',arguments:JSON.stringify({command:'npm test'})})
      toolResult(5,'demo-test','not ok 1 - anonymous sample\n1 test failed\n[exit code: 1]')
    }else{
      begin('核对匿名样例文档并运行检查。')
      // Two independent canonical receipts; a synthetic editResult is not a public source.
      const fileCall=(seq:number,id:string,path:string)=>ev(seq,'tool/call',{turn:1,step:1,callId:id,name:'edit',arguments:JSON.stringify({file_path:path,old_string:'a',new_string:'b'})})
      fileCall(4,'demo-alpha','alpha.md');toolResult(5,'demo-alpha','Updated alpha.md.')
      fileCall(6,'demo-beta','beta.md')
      ev(7,'tool/result',{turn:1,step:1,message:{role:'tool',id:'r-7',toolCallId:'demo-beta',source:{kind:'tool',callId:'demo-beta'},isError:true,content:[{type:'text',text:'Permission denied'}]},error:{name:'ToolError',code:'EACCES',reason:'Permission denied'}})
      ev(8,'tool/call',{turn:1,step:1,callId:'demo-check',name:'bash',arguments:JSON.stringify({command:'npm test'})})
      toolResult(9,'demo-check','[timed out after 1000ms]')
    }
    const j=b.snapshot(t+20)
    const p=buildGenerationRequest(j,()=>'',{phase:'live',force:true,generationLength:length,coveredSeq:j.latestSeq,narrativeMode:'light',narrativeLevel:1})
    return {j,p,allowed:this.summaryAllowedIds(j),seed:'anonymous-'+index}
  }
  private async capabilityTrial(rt:Runtime,r:Awaited<ReturnType<typeof resolveSummaryModel>>&{settingsKey:string},selection:ReturnType<typeof normalizeSummaryModel>,peer:any,ctl:AbortController){
    const now=this.now(),requested=this.requestedSummaryMode(rt)
    const useCurrent=JSON.stringify(selection)===JSON.stringify(this.forSession(rt).summaryModel??{mode:'follow'})
    const length=this.forSession(rt).generationLength??'balanced',sig=this.narrativeSettingsSig(rt),epoch=rt.epoch
    const binding=this.narrativeBinding(r,length,selection,this.budget(rt).outputLimit)
    const caps=r.modelCapabilities??r.capabilityProfile
    const rows:NarrativeTrialOutcome[]=[],details:string[]=[]
    let actualIn=0,actualOut=0,inCount=0,outCount=0,responses=0
    for(let i=0;i<3;i++){
      if(ctl.signal.aborted)break
      const sample=this.capabilitySample(i,length),prompt=sample.p
      let requiredCoverage=false
      let q:GenerationQuality|undefined,durationMs:number|undefined
      const rr={...r,timeoutMs:Math.min(r.timeoutMs??30_000,30_000)}
      try{
        await this.execute(rt,rr,prompt,'quality-trial',rt.builder.state.turns.at(-1)?.turnId,ctl.signal,false,result=>{
          const assessed=assessGenerationResponse(result.text,prompt,sample.allowed)
          q=assessed.quality
          if(result.referenceViolation)q={...q,reasonCodes:[...q.reasonCodes,result.referenceViolation]}
          requiredCoverage=trialRequiredCoverage(i,prompt,assessed)
          durationMs=result.durationMs
          if(result.usage?.inputTokens!==undefined){inCount++;actualIn+=result.usage.inputTokens}
          if(result.usage?.outputTokens!==undefined){outCount++;actualOut+=result.usage.outputTokens}
          responses++
          return {status:q.status,structure:q.structure,facts:q.facts}
        })
      }catch(e){
        const msg=e instanceof Error?e.message:String(e)
        const timeout=/summary-timeout|timeout|timed?\s*out/i.test(msg)
        const aborted=ctl.signal.aborted||msg==='aborted'||msg==='gate-closed'
        rows.push({outcome:'rejected',facts:'not-assessed',structure:'invalid',seed:sample.seed,...(durationMs!==undefined?{durationMs}:{}),reasonCodes:[timeout?'timeout':aborted?'cancelled':'transport-failed']})
        details.push(`样本 ${i+1}：未取得可用响应（${timeout?'30 秒内超时':aborted?'被取消':'调用失败'}）`)
        break
      }
      if(!q){rows.push({outcome:'rejected',facts:'not-assessed',structure:'invalid',seed:sample.seed,reasonCodes:['no-verdict']});details.push(`样本 ${i+1}：未通过核对`);continue}
      const outcome:NarrativeTrialOutcome['outcome']=q.status==='adopted'?'adopted':q.status==='partial'?'partial':'rejected'
      rows.push({outcome,facts:q.facts,structure:q.structure,requiredCoverage,sampleId:sample.seed,seed:sample.seed,...(durationMs!==undefined?{durationMs}:{}),reasonCodes:q.reasonCodes.slice(0,8)})
      details.push(`样本 ${i+1}：${outcome==='adopted'?'采纳正文':outcome==='partial'?'仅部分可用':'未采纳'}；${requiredCoverage?'必需事实齐全':'必需事实未全部核实'}。`)
    }
    const guard=()=>!ctl.signal.aborted&&owner(peer)&&rt.peer?.signal===peer.signal&&this.runtimes.get(rt.sessionId)===rt&&rt.epoch===epoch&&sig===this.narrativeSettingsSig(rt)&&!this.disposed
    if(!guard())throw new Error('测试已取消，未更新当前模型资格')
    // Recheck the route after the last reply without generating. A mutable tag
    // may have been replaced while the samples ran.
    const fresh=await this.inspectModel(this.ctx.get('llm'),selection,rt.builder.modelInfo??{},ctl.signal,{probeCapabilities:true})
    if(!guard()||this.narrativeBinding(fresh,length,selection,this.budget(rt).outputLimit)!==binding)throw new Error('模型或设置已变化，请重新测试')
    const ev=evidenceFromTrials({key:binding,model:r.model,provider:r.provider,destination:r.destination,method:BASIC_TRIAL_METHOD,
      testedAt:this.now(),identityAttested:!!r.metadata?.digest,scope:{phase:'live',level:1,length,promptVersion:lightPromptVersion(1),rubricVersion:TRIAL_RUBRIC_VERSION},
      samples:rows,...(responses>0&&inCount===rows.length?{inputTokens:actualIn,tokenSource:'actual' as const}:{}),
      ...(responses>0&&outCount===rows.length?{outputTokens:actualOut,tokenSource:'actual' as const}:{})})
    if(useCurrent){rt.narrativeEvidence=ev;rt.autoLightFailures=0;rt.lastBindingProbe=now}
    // Testing is not authorization to regenerate already-paid work. Only
    // genuinely new work (or the user's explicit rerun) adopts the new contract.
    const plan=useCurrent?this.narrativePlanFor(rt):this.planNarrative(requested,binding,caps,ev,rt.autoLightFailures,'live',length)
    const view=this.capabilityView(ev,plan,binding,details,rows)
    if(useCurrent)rt.narrativeCapabilityView=view
    const permit=this.permitKey(r,selection)
    if(permit&&useCurrent){
      if(ev.verified){rt.successfulTrial={dest:permit,peerSignal:peer.signal,...(r.capabilities.thinkingControl!==undefined?{controlRoute:this.controlRoute(r)}:{})};rt.cooldownUntil=0}
      else rt.successfulTrial=undefined
      rt.modelStatus={ok:ev.verified,state:ev.verified?'ready':'quality-required',message:ev.verified?'已完成基础样本核对':'基础样本未全部通过；可单独测试完整概括。',provider:r.provider,model:r.model,destination:r.destination}
    }
    const verdict=ev.verified?'通过实时基础测试，未比较完整模式。收尾和历史补全仍用完整解读。':!ev.identityAttested?'未取得可核对的模型版本；结果仅供本次查看，不用于自动选择。':'基础样本未全部通过；不自动采用轻量概括。'
    return {ok:ev.verified,state:ev.verified?'capability-pass':'capability-failed',message:verdict,provider:r.provider,model:r.model,destination:r.destination,capability:view,narrative:this.narrativeStatus(rt)}
  }
  private resetNarrativeRuntime(rt:Runtime,force:boolean):void{
    rt.generation=new GenerationCoverage();rt.accepted.clear();rt.deferred.clear();rt.reviewedKey=undefined;rt.lastAttempts.clear();rt.lastCoalesced=undefined;rt.epoch++;if(force)rt.narrativeForce=true
  }
  private noteNarrativeRun(rt:Runtime,r:Awaited<ReturnType<typeof resolveSummaryModel>>,prompt:GenerationRequest,kind:'live'|'closeout'|'backfill'|'manual',q:GenerationQuality,result:SummaryCallResult){
    const usage=result.usage,actual=!!usage&&(usage.inputTokens!==undefined||usage.outputTokens!==undefined)
    const admission=rt.admission
    rt.narrativeLastRun={at:this.now(),kind,mode:prompt.narrativeMode==='light'?'light':'full',level:prompt.narrativeLevel??(prompt.narrativeMode==='light'?1:3),provider:r.provider,model:r.model,adoption:q.status,structure:q.structure,facts:q.facts,
      ...(usage?.inputTokens!==undefined?{inputTokens:Math.max(0,usage.inputTokens)}:{}),
      ...(usage?.outputTokens!==undefined?{outputTokens:Math.max(0,usage.outputTokens)}:{}),
      ...(actual?{tokenSource:'actual' as const}:{}),durationMs:result.durationMs,
      outputBudget:admission?.state==='hard'?admission.maxTokens??null:null,...(admission?.state?{budgetState:admission.state as NarrativeLastRun['budgetState']}:{})}
  }
  /** Auto-selected light falls back to full after two consecutive unusable results;
   * explicit light never falls back and no model/cloud switch is ever attempted. */
  private noteLightOutcome(rt:Runtime,prompt:GenerationRequest,q:GenerationQuality,requested:SummaryNarrativeMode):void{
    if(prompt.narrativeMode!=='light'||requested!=='auto')return
    if(q.structure==='valid'&&q.facts==='pass'&&(q.status==='adopted'||q.status==='unchanged'&&((q.coveredUnitIds?.length??0)>0||q.globalCovered))&&!(q.deferredUnitIds?.length||q.rejectedUnitIds?.length)){rt.autoLightFailures=0;return}
    rt.autoLightFailures=Math.min(9,rt.autoLightFailures+1)
    // Switch contracts for the next meaningful event, not for already-paid history.
  }
  private async trial(rt:Runtime,selection:ReturnType<typeof normalizeSummaryModel>,peer:any,mode:'protocol'|'quality'|'capability',trialId?:string,transport?:AbortSignal){
    const quality=mode==='quality',capability=mode==='capability',fallback=capability?'capability-failed':quality?'quality-failed':'protocol-failed',pass=capability?'capability-pass':quality?'quality-pass':'protocol-pass'
    if(!this.gateOpen(rt,this.now())||rt.scheduler.inFlight||this.trialBusy.has(this.rootId(rt))||this.budget(rt).stopped)return {ok:false,state:fallback,message:'当前面板、预算或在途请求不允许试生成；未发出请求',...(capability?{capability:this.emptyCapabilityView('当前面板、预算或在途请求不允许试生成；未发出请求'),narrative:this.narrativeStatus(rt)}:{})}
    this.trialBusy.add(this.rootId(rt));const ctl=new AbortController(),root=this.rootId(rt)
    const revoke=()=>ctl.abort(new Error('gate-closed'));peer.signal.addEventListener('abort',revoke,{once:true});transport?.addEventListener('abort',revoke,{once:true});if(!owner(peer)||transport?.aborted)revoke()
    if(trialId)rt.activeTrial={id:trialId,peer:peer.signal,ctl}
    rt.abort=ctl;rt.requestKind='trial';rt.scheduler.inFlight=true
    try{
      const r=await this.resolve(rt,ctl.signal,selection,true)
      if(capability)return await this.capabilityTrial(rt,r,selection,peer,ctl)
      const epoch=rt.epoch,sig=this.narrativeSettingsSig(rt),length=this.forSession(rt).generationLength??'balanced'
      const guard=()=>!ctl.signal.aborted&&owner(peer)&&rt.peer?.signal===peer.signal&&this.runtimes.get(rt.sessionId)===rt&&rt.epoch===epoch&&sig===this.narrativeSettingsSig(rt)&&!this.disposed
      const trialSample=quality?this.qualitySample(r.compact,this.forSession(rt)):undefined
      const prompt=trialSample?.p??{system:TRIAL_SYSTEM,user:TRIAL_USER,outputBudget:{phase:'live' as const,length:'concise' as const,targetCount:1,fixedJsonTokens:27,visibleTargetTokens:25},minOutputTokens:28}
      let qualityView:{status:string;structure:string;facts:string;useful:boolean;reasonCodes:string[]}|undefined
      const ok=await this.execute(rt,r,prompt,quality?'quality-trial':'trial',rt.builder.state.turns.at(-1)?.turnId,ctl.signal,false,result=>{
        if(trialSample){
          const x=trialSample,g=this.applyReview(x.s,r,x.p,result.text,x.allowed,x.j.latestSeq,x.j.turns.at(-1)?.turnId).quality
          const useful=g.status==='adopted'&&g.structure==='valid'&&g.facts==='pass'&&g.coveredUnitIds.length>0
          qualityView={status:g.status,structure:g.structure,facts:g.facts,useful,reasonCodes:g.reasonCodes}
          // One short quality probe is not a benchmark or a general guarantee.
          if(!useful)return {status:'rejected',structure:g.structure,facts:g.facts}
          return g
        }
        let obj:any;try{obj=JSON.parse(result.text)}catch{}
        const ok=!!obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===2&&obj.id==='sample'&&obj.status==='等待确认'
        return {status:ok?'adopted':'rejected',structure:obj?'valid':'invalid',facts:'not-assessed'}
      })
      if(!guard())throw new Error('测试已取消；不会改变当前路线')
      const saved=settingSame(selection,this.forSession(rt).summaryModel??{mode:'follow'}),permit=this.permitKey(r,selection)
      if(quality&&saved&&permit){
        if(ok){
          const fresh=await this.inspectModel(this.ctx.get('llm'),selection,rt.builder.modelInfo??{},ctl.signal,{probeCapabilities:true})
          if(!guard()||this.narrativeBinding(fresh,length,selection,this.budget(rt).outputLimit)!==this.narrativeBinding(r,length,selection,this.budget(rt).outputLimit))throw new Error('模型或设置已变化，请重新测试')
          rt.successfulTrial={dest:permit,peerSignal:peer.signal,...(r.capabilities.thinkingControl!==undefined?{controlRoute:this.controlRoute(r)}:{})};rt.cooldownUntil=0
        }else rt.successfulTrial=undefined
      }
      const out={ok,state:ok?pass:fallback,message:ok?(quality?'匿名短样本通过生产概括核对；不代表整条路线质量通过。':'协议自检通过：可生成规定格式，不代表概括质量通过。'):(quality?'匿名短样本未通过生产概括核对。':'协议自检未通过。'),provider:r.provider,model:r.model,destination:r.destination,...(qualityView?{quality:qualityView}:{})}
      if(saved&&guard()){if(!quality&&permit&&!this.permitCurrent(rt,r,selection))rt.modelStatus={...out,ok:false,state:'quality-required',message:CONTROL_QUALITY_MESSAGE};else rt.modelStatus=out}
      return out
    }catch(e){
      const out={ok:false,state:fallback,message:e instanceof Error?redactSecrets(e.message).slice(0,140):'试生成未通过',...(quality?{quality:{status:'rejected',structure:'invalid',facts:'not-assessed',useful:false,reasonCodes:['request-not-adopted']}}:{}),...(capability?{capability:this.emptyCapabilityView(e instanceof Error?redactSecrets(e.message).slice(0,140):'试生成未通过'),narrative:this.narrativeStatus(rt)}:{})}
      if(owner(peer)&&!ctl.signal.aborted&&JSON.stringify(selection)===JSON.stringify(this.forSession(rt).summaryModel??{mode:'follow'}))rt.modelStatus=out
      return out
    }finally{transport?.removeEventListener('abort',revoke);if(rt.activeTrial?.ctl===ctl)rt.activeTrial=undefined;peer.signal.removeEventListener('abort',revoke);this.trialBusy.delete(root);if(rt.abort===ctl)rt.abort=undefined;rt.requestKind=undefined;rt.scheduler.inFlight=false}
  }

  private recordUsage(rt: Runtime, result: SummaryCallResult, prompt: { system: string; user: string }): void {
    const usage = rt.builder.state.usage
    usage.callCount += 1
    usage.lastCallDurationMs = result.durationMs
    const i=result.usage?.inputTokens,o=result.usage?.outputTokens
    usage.inputTokens+=i===undefined?(result.wireEstimate?.input??estimateTokensFromChars(prompt.system+prompt.user)):Math.max(0,i)
    usage.outputTokens+=o===undefined?(result.wireEstimate?.output??estimateTokensFromChars(result.text)):Math.max(0,o)
    const estimated=i===undefined||o===undefined||usage.callCount>1&&usage.tokenSource==='estimated'
    usage.tokenSource=estimated?'estimated':'actual'
    usage.lastError = undefined
  }

  /**
   * Idle backfill eligibility: there is no uncovered live event (the current
   * turn is caught up, whether active in a quiet gap or ended), and no
   * pending/in-flight request. Then the newest ended turn whose AI waypoint
   * does not cover its current reply/coverage version is eligible. That
   * includes the ended LAST turn when its waypoint is stale (a late reply
   * arrived after the summary) or its new coverage was never summarized; an
   * ACTIVE last turn is live work and never backfilled here. A version that
   * already succeeded, is still covered, has used its bounded attempts, or is
   * inside its retry backoff is skipped. Backfill can run during a live
   * turn's quiet gap and is preempted by any new live content.
   */
  private backfillCandidate(rt: Runtime, journey: SessionJourney, now: number): BackfillTarget | undefined {
    const last = journey.turns[journey.turns.length - 1]
    if (!last) return undefined
    if (journey.latestSeq > Math.max(rt.summaryBaseSeq, journey.coveredSeq)) return undefined
    for (let i = journey.turns.length - 1; i >= 0; i -= 1) {
      const turn = journey.turns[i]
      if (turn.endedAt === undefined || (this.cutoff(rt)>0 && turn.endedAt<=this.cutoff(rt))) continue
      // The current turn is still running: only live summary may handle it.
      if (i === journey.turns.length - 1 && journey.turnActive === true) continue
      const targetSeq = backfillTargetSeq(turn)
      // An AI waypoint that already covers every unit and the verified final
      // reply (and is not stale) means this reply version needs no backfill.
      if (targetSeq<=Math.max(rt.builder.historicalReadOnlyThrough,rt.suppressedThrough??0,rt.participationSentThrough??0) || backfillCovered(turn, targetSeq)) continue
      // R4 automatic backfill only covers newly arrived evidence; do not buy old
      // summaries on open or after a settings-only change.
      if(this.forSession(rt).aiParticipation!==undefined)continue
      const version = backfillReplyVersion(turn, targetSeq)
      const key = `${turn.turnId}:${version}`
      const attempt = rt.backfillAttempts.get(key)
      if (attempt?.succeeded) continue
      if (attempt && attempt.attempts >= BACKFILL_MAX_ATTEMPTS) continue
      if (attempt?.nextAt !== undefined && now < attempt.nextAt) continue
      return { turn, key, version, targetSeq }
    }
    return undefined
  }

  /**
   * Low-priority backfill: at most one historical turn per idle window, gated
   * by the active panel/every preference gate, failure cooldown, single-flight
   * and the same 3s merge window as critical live summaries. It never runs
   * while the current turn has pending content.
   */
  private maybeStartBackfill(rt: Runtime, now: number): void {
    if (rt.scheduler.inFlight || rt.scheduler.pendingAt !== undefined || this.usageBook.get(this.rootId(rt)).active) return
    if (!this.gateOpen(rt, now)) return
    if (rt.cooldownUntil > now) return
    if (rt.scheduler.lastCallAt !== undefined && now - rt.scheduler.lastCallAt < MIN_MERGE_MS) return
    if (rt.lastBackfillAt > 0 && now - rt.lastBackfillAt < MIN_MERGE_MS) return
    const journey = rt.builder.snapshot(now)
    const target = this.backfillCandidate(rt, journey, now)
    if (!target) return
    void this.runBackfill(rt, now, target)
  }

  /**
   * Fill one ended turn's waypoint without touching current-turn coverage or
   * active cards. Every real attempt is counted against the target's
   * reply/coverage version before any model/LLM availability check; transient
   * failures (missing model info, unavailable LLM, network/timeout, empty or
   * invalid response, missing turnSummary) set a bounded backoff for that
   * version instead of abandoning the turn. Preemption/cleanup aborts refund
   * the attempt, do not touch failure counters or the live cooldown, and allow
   * an immediate retry in the next quiet window.
   */
  private async runBackfill(rt: Runtime, now: number, expected: BackfillTarget): Promise<void> {
    if (rt.scheduler.inFlight || rt.scheduler.pendingAt !== undefined) return
    if (!this.gateOpen(rt, now)) return
    if (rt.cooldownUntil > now) return
    if (rt.scheduler.lastCallAt !== undefined && now - rt.scheduler.lastCallAt < MIN_MERGE_MS) return
    if (rt.lastBackfillAt > 0 && now - rt.lastBackfillAt < MIN_MERGE_MS) return
    const journey = rt.builder.snapshot(now)
    const target = this.backfillCandidate(rt, journey, now)
    if (!target || target.turn.turnId !== expected.turn.turnId || target.key !== expected.key) return
    const turnId = target.turn.turnId
    const targetSeq = target.targetSeq
    // Count this real attempt against its version now, so a model/LLM
    // availability miss or a thrown call cannot be forgotten forever.
    const existing = rt.backfillAttempts.get(target.key)
    const attempt: BackfillAttempt = existing ?? { attempts: 0, version: target.version, lastAt: now }
    if (!existing) rt.backfillAttempts.set(target.key, attempt)
    attempt.attempts += 1
    attempt.lastAt = now
    attempt.nextAt = undefined
    const refundAttempt = (): void => {
      // Aborted (preempted / cleared / rebuilt / runtime replaced): not a
      // failure. Give the attempt back and clear any backoff so the next quiet
      // window may retry; drop the record entirely once nothing is left.
      attempt.attempts = Math.max(0, attempt.attempts - 1)
      attempt.nextAt = undefined
      if (attempt.attempts === 0 && attempt.succeeded !== true) rt.backfillAttempts.delete(target.key)
    }
    const scheduleRetry = (): void => { attempt.nextAt = now + backfillBackoffMs(attempt.attempts) }
    const knownRoute=this.choiceRoute(rt,this.forSession(rt).summaryModel,'summary')
    if(knownRoute&&this.routes.state(knownRoute,'summary').paused){rt.builder.state.summaryError='此路线已暂停；费用和事实仍可查看，请手动恢复';rt.scheduler.clearPending();return}
    const selected=this.forSession(rt).summaryModel?.mode??'follow'
    if(selected==='follow'&&!rt.builder.modelInfo){scheduleRetry();return}
    if(selected!=='local' && !this.ctx.get('llm')?.stream){rt.builder.state.summaryError='LLM 服务不可用';scheduleRetry();return}
    const allowed: ParseAllowed = {unitIds:[],attachUnitIds:[],groupPrevByUnit:{}}
    const priorLiveCallAt = rt.scheduler.lastCallAt
    rt.scheduler.clearPending()
    rt.scheduler.inFlight = true
    rt.lastBackfillAt = now
    const controller = new AbortController()
    rt.abort = controller
    rt.requestKind = 'backfill'
    rt.builder.state.summaryInFlight = true
    try {
      const requestPrefs=this.forSession(rt),basis=this.generationBasis(rt,journey,'backfill',targetSeq,turnId,false,requestPrefs)
      const resolved=await this.resolve(rt,controller.signal)
      const requested=this.requestedSummaryMode(rt)
      const prompt={...this.buildRequest(rt,journey,'backfill',targetSeq,resolved.compact,turnId,false,requestPrefs,basis),onDispatched:()=>{if(rt.narrativeForce)rt.narrativeForce=false}}
      let covered=false,reviewedRejection=false
      const ok=await this.execute(rt,resolved,prompt,'backfill',turnId,controller.signal,false,(result)=>{
        const {quality:q,patch}=this.applyReview(rt,resolved,prompt,result.text,allowed,targetSeq,turnId,true)
        covered=q.globalCovered&&!!patch.turnSummary
        if((q.status==='adopted'||q.status==='partial')&&patch.turnSummary)this.recordUsage(rt,result,prompt)
        this.noteNarrativeRun(rt,resolved,prompt,'backfill',q,result)
        this.noteLightOutcome(rt,prompt,q,requested)
        rt.builder.state.summaryError=q.status==='rejected'?(result.referenceViolation?'历史概括含无效引用，未采用。':redundantReview(q)?'这次历史概括没有形成可用新信息，保留已有进展。':q.structure==='invalid'?'历史概括回复格式无效，未采用。':'历史概括未通过事实或内容核对，未采用。'):undefined
        return q
      },()=>{reviewedRejection=true})
      if(!ok&&!reviewedRejection)throw new SummaryParseError('历史概括未通过事实或结构核对')
      if(reviewedRejection){
        // The legacy count covers unsuccessful requests, not transport alone;
        // UsageReport continues to separate invalid from actual failed calls.
        rt.builder.state.usage.failedCount+=1
        rt.builder.state.usage.lastError=rt.builder.state.summaryError
        rt.cooldownUntil=Math.max(rt.cooldownUntil,this.now()+MIN_MERGE_MS)
      }
      attempt.succeeded=covered
      if(!covered)attempt.attempts=BACKFILL_MAX_ATTEMPTS // no automatic loop on partial/unchanged output
      attempt.nextAt = undefined
      this.store.put(rt.sessionId, rt.builder.snapshot(Date.now()))
      rt.lastPersistedAt = Date.now()
    } catch (e) {
      const aborted = controller.signal.aborted || this.runtimes.get(rt.sessionId) !== rt
      const msg = e instanceof Error ? e.message : String(e)
      if(e instanceof AdmissionBlocked){refundAttempt();rt.builder.state.summaryError=e.message;rt.cooldownUntil=this.now()+30_000;return}
      if (aborted) {
        refundAttempt()
        if (!EXPECTED_ABORT_RE.test(msg)) {
          rt.builder.state.summaryError = '概括已取消'
          this.noteError('summary-backfill', e)
        }
      } else {
        rt.builder.state.usage.failedCount += 1
        rt.builder.state.usage.lastError = redactSecrets(msg).slice(0, 200)
        rt.builder.state.summaryError = e instanceof SummaryParseError
          ? `概括结果格式无效：${msg}`
          : msg === 'summary-empty-response'
            ? '概括失败：模型未返回正文（可能被截断）'
            : `概括失败：${redactSecrets(msg).slice(0, 160)}`
        rt.consecutiveFailures += 1
        rt.cooldownUntil = now + Math.min(300_000, 10_000 * 2 ** Math.min(rt.consecutiveFailures - 1, 5))
        if(e instanceof SummaryParseError||msg==='summary-empty-response') attempt.attempts=BACKFILL_MAX_ATTEMPTS
        scheduleRetry()
        this.noteError('summary-backfill', e)
        if (this.runtimes.get(rt.sessionId) === rt) {
          try { this.store.put(rt.sessionId, rt.builder.snapshot(Date.now())) } catch { /* ignore */ }
        }
      }
    } finally {
      rt.scheduler.finish()
      rt.scheduler.lastCallAt = priorLiveCallAt
      rt.builder.state.summaryInFlight = false
      if (rt.abort === controller) rt.abort = undefined
      if (rt.requestKind === 'backfill') rt.requestKind = undefined
    }
  }

  private async sendStoryReading(rt:Runtime,resolved:Awaited<ReturnType<VoyagerHost['resolve']>>,
    story:NonNullable<ReturnType<typeof planStoryLive>>,epoch:number,signal:AbortSignal,controller:AbortController,
    turn:string,kind:UsageKind,stage:NonNullable<UsageMeta['stage']>,semanticKey:string,onDispatched:()=>void,rollbackBase:()=>void) {
    let sourceChanged=false
    const task=rt.requestTask
    const current=()=>task?this.currentTask(rt)===task:rt.peer?.signal===signal
    const wire={...story.request,story:true as const,stage,semanticKey,
      canDispatch:()=>{const ready=story.canSend(this.now());sourceChanged=!ready;return ready},
      onDispatched:()=>{rt.participationReason='story-dispatched';onDispatched()}}
    try{
      await this.execute(rt,resolved,wire,kind,turn,controller.signal,false,result=>{
          this.recordUsage(rt,result,wire)
          const receipt=story.review(result.text,this.now()),trace=receipt.trace()
          const window=rt.storyArchive
          if(window?.epoch===epoch&&window.turn===turn&&current()&&!signal.aborted&&
            !controller.signal.aborted&&kind!=='manual')delete window.pendingFrom
          if(trace.adopted&&rt.epoch===epoch&&current()&&!signal.aborted&&rt.builder.state.turns.at(-1)?.turnId===turn){
            const archive=this.storyArchive(rt,turn)
            receipt.registerOnHost(archive.life.signal,()=>rt.epoch===epoch&&rt.storyArchive===archive&&
              rt.builder.state.turns.at(-1)?.turnId===turn&&!archive.life.signal.aborted
              ?{archiveId:archive.id,wholeGoal:rt.builder.generationGoalForTurn(turn,true),generationNotes:id=>rt.builder.storyNotesForUnit(id)}
              :undefined)
            // Persist the reviewed projection at adoption, not at the next
            // heartbeat. The reader can leave immediately after this callback.
            if(trace.modelLines&&this.store){
              try{
                const at=this.now(),anchor=rt.builder.readingWitness()
                const frame=task?undefined:this.storyGrants.get(rt)?.()
                const lines=task?receipt.forStorage(at)?.lines:frame&&exportReviewedStory(frame.snapshot,frame.index,archive.life.signal,at,id=>rt.builder.storyNotesForUnit(id))?.lines
                if(anchor&&lines?.length){
                  const j=rt.builder.snapshot(at)
                  const rows=rememberReading(rt.readings,j,this.readingRoute(rt),anchor,lines)
                  if(rows?.length){
                    const stored=this.store.get(rt.sessionId)?.readings??[]
                    const merged=mergeReadingArchive(stored,rows)
                    this.store.put(rt.sessionId,j,merged)
                    rt.readings=rows
                  }
                  // Never leave an adopted answer in the ordinary debounce
                  // queue when the user immediately reloads or upgrades.
                  this.store.flush()
                  // Never hold up adoption, storage or the normal scheduler for an audit.
                  if(rows?.length)queueMicrotask(()=>{
                   try{
                    if(this.disposed||rt.epoch!==epoch||rt.readings!==rows||rt.builder.state.turns.at(-1)?.turnId!==turn)return
                    const prefs=this.forSession(rt)
                    if(prefs.aiParticipation==='full'&&prefs.semanticAudit!==false&&this.budget(rt).outputLimit==null){
                      const route=this.readingRoute(rt),old=rt.audit?.queue
                      const queue=old&&old.turn===turn&&old.epoch===epoch&&old.route===route?old:new TurnAudit(turn,epoch,route)
                      queue.add(receipt.auditItems())
                      rt.audit={queue,ready:at+3000,send:async(signal,items,valid)=>{
                        let answers:ReturnType<typeof parseAudit>
                        const routeKey=routeId(resolved.provider,resolved.model,resolved.destination,'summary')
                        const canDispatch=()=>valid()&&!this.routes.state(routeKey,'summary').paused
                        if(!canDispatch())return
                        await this.execute(rt,resolved,{...auditPrompt(items),canDispatch},'semantic-audit',turn,signal,false,r=>{
                          answers=parseAudit(r.text,items.length)
                          return {status:answers?'unchanged':'rejected',structure:answers?'valid':'invalid',facts:'not-assessed'}
                        })
                        return answers
                      }}
                    }
                   }catch(e){this.noteError('audit-enqueue',e)}
                  })
                }
              }catch(e){this.noteError('save-story',e)}
            }
          }
          rt.consecutiveFailures=0
          rt.cooldownUntil=0
          rt.builder.state.summaryError=undefined
          rt.participationReason=trace.modelLines?'story-reading-adopted':trace.issues.length?'story-review-rejected':'story-no-reading'
          if(!trace.modelLines){
            // Choosing the original public goal is not model-authored prose or verified semantic gain.
            const malformed=trace.issues.some(x=>x.reason==='shape'||x.reason==='payload')
            const rejected=!trace.adopted&&trace.issues.some(x=>x.reason!=='scope')
            return {status:rejected?'rejected':'unchanged',structure:malformed?'invalid':'valid',facts:'not-assessed'}
          }
          // Admission of an attributed proposal measures readability only,
          // not independent semantic correctness or verified completion.
          const facts=trace.modelProposals===trace.modelLines?'not-assessed' as const:
            trace.issues.length||trace.modelProposals?'partial' as const:'pass' as const
          return {status:trace.issues.length?'partial':'adopted',structure:'valid',facts}
      })
    }catch(e){
      // This is a moving source, not a provider fault or a paid attempt.
      // A later admitted tick can build a fresh candidate.
      if(sourceChanged&&!controller.signal.aborted){rollbackBase();rt.participationReason='story-source-changed';return}
      throw e
    }
  }

  private async runSummary(rt: Runtime, now: number, manual=false, confirmedDispatch?:()=>void): Promise<void> {
    if (rt.scheduler.inFlight) return
    this.auditRunning?.abort()
    const task=manual?undefined:this.currentTask(rt)
    if (!task&&!this.gateOpen(rt, now)) {rt.participationReason=this.forSession(rt).aiParticipation==='local-only'?'local-only':!this.fullRoutePermitted(rt)?'full-route-confirmation-required':'gate-closed';return}
    if (rt.cooldownUntil > now) { rt.scheduler.clearPending(); return }
    if(!task&&!manual&&this.writer&&STORY_READING_DEV&&this.forSession(rt).aiParticipation==='full'&&!this.storyReader(rt)){
      // A stale window never purchases a legacy reply the current Story
      // reader cannot render. Wait for real negotiated current-build owner
      // GET; do not advance any purchase or material watermark here.
      rt.participationReason='story-reader-incompatible';rt.scheduler.clearPending();return
    }
    const knownRoute=this.choiceRoute(rt,this.forSession(rt).summaryModel,'summary')
    if(knownRoute&&this.routes.state(knownRoute,'summary').paused){rt.builder.state.summaryError='此路线已暂停；费用和事实仍可查看，请手动恢复';rt.scheduler.clearPending();return}
    const selected=this.forSession(rt).summaryModel?.mode??'follow'
    if(selected==='follow'&&!rt.builder.modelInfo){rt.scheduler.clearPending();rt.builder.state.summaryError='当前会话尚无可用模型信息（未发现 request/header）';rt.cooldownUntil=now+30_000;return}
    if(selected!=='local'&&!this.ctx.get('llm')?.stream){rt.scheduler.clearPending();rt.builder.state.summaryError='LLM 服务不可用';rt.cooldownUntil=now+30_000;return}
    const journey=rt.builder.snapshot(now),requestSeq=journey.latestSeq,requestTurnId=journey.turns.at(-1)?.turnId
    const storyReader=!!task||this.storyReader(rt)
    const trialSlot=!storyReader&&!manual&&journey.turnActive&&journey.turns.at(-1)?.endedAt===undefined?this.semanticOnce.get(rt):undefined
    const armed=trialSlot?.state==='armed'?trialSlot:undefined
    if(!storyReader&&!manual&&requestTurnId&&this.semanticOnce.used(rt,this.ctx.get('sessions')?.get?.(rt.sessionId),requestTurnId,requestSeq,journey.turns.at(-1)!.turnIndex)){rt.summaryBaseSeq=requestSeq;rt.scheduler.clearPending();return}
    const epoch=rt.epoch,priorBaseSeq=rt.summaryBaseSeq
    const rollbackBase=()=>{if(rt.epoch===epoch&&rt.summaryBaseSeq===requestSeq)rt.summaryBaseSeq=priorBaseSeq}
    const phase=journey.turns.at(-1)?.endedAt===undefined?'live':'closeout'
    const kind=manual?'manual':phase
    const requestPrefs=this.forSession(rt),participation=requestPrefs.aiParticipation
    // Smart keeps the native final answer and any admitted annotations.
    // Only an explicit request can purchase a whole-turn retrospective here.
    if(!manual&&participation==='smart'&&phase==='closeout'){
      rt.participationReason='smart-local-facts-sufficient'
      rt.scheduler.clearPending();rt.summaryBaseSeq=requestSeq;rt.narrativeForce=false
      return
    }
    const stageSession=createHash('sha256').update(rt.sessionId).digest('hex')
    const persisted=this.usageBook.get(this.rootId(rt),this.legacy(rt)).stageThrough?.[stageSession]
    const sinceSeq=Math.max(rt.participationSentThrough??0,persisted?.through??0,rt.suppressedThrough??0,rt.builder.historicalReadOnlyThrough)
    if(!manual && this.children.covered(rt.sessionId,requestSeq,this.destKey(rt))){
      rt.scheduler.clearPending();rt.summaryBaseSeq=requestSeq;return
    }
    const allowed=this.summaryAllowedIds(journey)
    rt.scheduler.begin(now)
    rt.summaryBaseSeq = requestSeq
    const controller = new AbortController()
    rt.abort = controller
    rt.requestTask=task
    rt.requestKind = 'live'
    rt.builder.state.summaryInFlight = true
    rt.builder.state.summaryError = undefined
    const trialScope=()=>armed?this.trialScope(rt,rt.peer,armed.scope.ticket,this.now()):undefined
    let trialStarted=false
    try {
      const closing=storyReader&&phase==='closeout'
      if(closing){
        const last=journey.turns.at(-1),archive=rt.storyArchive
        // An explicit refresh can summarize an old conversation. Opening it
        // alone cannot authorize a new purchase for a historical turn.
        if(!last?.endRecorded||last.endReason!=='completed'||journey.turnActive!==false||
           !manual&&(!archive?.observed||archive.epoch!==epoch||archive.turn!==last.turnId||archive.sent||requestSeq<=sinceSeq)){
          rt.participationReason='story-turn-ended';return
        }
      }
      if(storyReader&&(participation==='full'||closing)){
        const signal=task?.signal??rt.peer?.signal as AbortSignal|undefined
        const lookup=(id:string)=>rt.builder.storyNotesForUnit(id)
        // A dispatch advances accounting. Only a finished response closes
        // its reading window. An interrupted interval can join the next paid
        // stage, but can never schedule another purchase on its own.
        const archive=requestTurnId?this.storyArchive(rt,requestTurnId):undefined
        const after=manual?0:sinceSeq
        const resumeFrom=Math.min(after,archive?.pendingFrom??after)
        if(!signal||!requestTurnId||!closing&&!nativeStoryTargets(journey,after,lookup).length){
          rt.participationReason='story-no-new-evidence';return
        }
        const frame=()=>task?this.taskFrame(rt,task):rt.epoch===epoch&&rt.peer?.signal===signal?this.storyGrants.get(rt)?.():undefined
        // Same provider discovery, route authorization and budget as the
        // legacy lane. It does not send a summary or count as dispatch.
        const resolved=await this.resolve(rt,controller.signal)
        const current=frame()
        if(!current||current.index.turnId!==requestTurnId){rollbackBase();rt.participationReason='story-read-scope-unavailable';return}
        const base=nativeStoryBase(current,after,requestPrefs,closing,resumeFrom)
        const story=base?planStoryLive(frame,base,this.now()):undefined
        if(!story){rollbackBase();rt.participationReason='story-source-unavailable';return}
        const through=closing?requestSeq:story.basisThrough
        if(!manual&&through<=sinceSeq){rt.participationReason='story-no-new-evidence';return}
        const fingerprint=createHash('sha256').update(JSON.stringify([requestTurnId,through,closing?'story-closeout':'story'])).digest('hex')
        if(!manual&&(rt.participationStage===fingerprint||persisted?.fingerprint===fingerprint)){
          rt.participationReason='stage-already-attempted';return
        }
        const stage={sessionKey:stageSession,through,fingerprint}
        await this.sendStoryReading(rt,resolved,story,epoch,signal,controller,requestTurnId,kind,stage,fingerprint,()=>{
          // The real attempt owns exactly these public source positions, not
          // whatever newer sequence happens to be present when the wire opens.
          if(archive){
            if(closing)archive.sent=true
            else if(!manual)archive.pendingFrom=resumeFrom
          }
          rt.summaryBaseSeq=Math.max(priorBaseSeq,through)
          if(through>=(rt.participationSentThrough??0))rt.participationStage=fingerprint
          rt.participationSentThrough=Math.max(rt.participationSentThrough??0,through)
          rt.narrativeForce=false;confirmedDispatch?.()
        },rollbackBase)
        return
      }
      if(armed){trialStarted=this.semanticOnce.begin(rt,armed,trialScope(),this.now(),requestSeq,()=>controller.abort(new Error('gate-closed')));if(!trialStarted)return}
      // A complete, attributable public update is a first-class answer. A normal
      // read does not resolve/probe a provider to paraphrase it. Do not change the
      // legacy opt-in contract or explicit, manually requested generation.
      const modern=armed?armed.readingProtocol==='p026':!!rt.peer&&rt.p026Reader===rt.peer.signal
      const recentUpdates=STORY_READING_DEV&&modern&&!armed&&!manual&&phase==='live'&&
        (participation==='smart'||participation==='full')&&!journey.pendingConfirmation
        ?(journey.turns.at(-1)?.units??[]).filter(u=>u.seqRange[1]>sinceSeq).flatMap(u=>rt.builder.storyNotesForUnit(u.unitId)).filter(n=>n.seq<=requestSeq).sort((a,b)=>a.seq-b.seq):[]
      const lastUpdate=recentUpdates.at(-1)
      const synthesize=lastUpdate&&lastUpdate.seq>sinceSeq
        ?lastUpdate:undefined
      // Smart annotations require a current public source. Without one
      // even an interesting tool failure can only be displayed locally.
      if(storyReader&&participation==='smart'&&!manual&&!synthesize){
        rt.participationReason='smart-local-facts-sufficient'
        return
      }
      if(!synthesize&&!manual&&phase==='live'&&(armed||participation!=='full')&&(!armed||!!armed.readingProtocol)&&(this.existingPublicAnswer(rt,journey)||modern&&this.localReadingOutcome(rt,journey,!!armed))){
        if(armed&&!this.semanticOnce.coveredLocally(rt,armed,trialScope(),this.now()))this.semanticOnce.reject(rt,armed)
        rt.participationReason='already-covered-locally';rt.narrativeForce=false;return
      }
      const basis=this.generationBasis(rt,journey,phase,requestSeq,requestTurnId,manual,requestPrefs)
      const assessStage=(p:GenerationRequest)=>participationValue(journey,p,participation??'smart',{sinceSeq,publicNote:basis.publicNote,transitions:basis.transitions,storyUpdate:synthesize})
      // Value is decided locally, before provider discovery/probe. Stage fingerprints
      // record actual attempts, not polls. Explicit once/manual retain their own gates.
      if(!manual&&!armed&&participation!==undefined){
        const pre=assessStage(this.buildRequest(rt,journey,phase,requestSeq,false,requestTurnId,false,requestPrefs,basis))
        rt.participationReason=pre.reason
        if(!pre.eligible||rt.participationStage===pre.stageKey||persisted?.fingerprint===pre.stageKey){if(pre.eligible)rt.participationReason='stage-already-attempted';return}
      }
      const resolved=await this.resolve(rt,controller.signal)
      const requested=this.requestedSummaryMode(rt)
      const built=this.buildRequest(rt,journey,phase,requestSeq,resolved.compact,requestTurnId,manual,requestPrefs,basis)
      const stage=!manual&&!armed&&participation!==undefined?assessStage(built):undefined
      if(stage&&(!stage.eligible||rt.participationStage===stage.stageKey||persisted?.fingerprint===stage.stageKey)){rt.participationReason=stage.eligible?'stage-already-attempted':stage.reason;return}
      const prompt={...built,...(participation!==undefined&&{stage:{sessionKey:stageSession,through:requestSeq,...(stage?{fingerprint:stage.stageKey}:{})}}),onDispatched:()=>{if(rt.narrativeForce)rt.narrativeForce=false;if(stage){rt.participationStage=stage.stageKey;rt.participationSentThrough=requestSeq;rt.participationReason=stage.reason};confirmedDispatch?.()}}
      if(!prompt.shouldSend&&!manual){
        if(armed&&trialStarted)this.semanticOnce.awaitEligible(rt,armed,requestSeq)
        if(rt.lastCoalesced!==prompt.semanticKey){rt.lastCoalesced=prompt.semanticKey;this.usageBook.coalesced(this.rootId(rt),this.usageMeta(rt,resolved,kind,requestTurnId,false,0),this.legacy(rt))}
        return
      }
      if(armed){
        const scope=trialScope
        if(!prompt.shouldSend||!this.semanticOnce.current(rt,armed,scope(),this.now())||armed.state!=='working'){this.semanticOnce.reject(rt,armed);return}
        if(rt.builder.state.latestSeq!==requestSeq){this.semanticOnce.reject(rt,armed);return}
        // The one-time contract also consults live witnesses at delivery. Keep that revocation
        // check live, while excluding any note newer than the explicit authorized slot.
        const opts={now:this.now(),nonce:randomBytes(6).toString('hex'),publicNote:(id:string)=>{const n=rt.builder.semanticPublicNoteForUnit(id);return n&&n.seq<=requestSeq?n:undefined},publicNotes:(id:string)=>rt.builder.semanticPublicNotesForUnit(id).filter(n=>n.seq<=requestSeq)}
        // The selected protocol is a property of the explicit grant, not model
        // success. No retry, extra slot, or downgrade to a paid rewrite.
        const selection=armed.readingProtocol==='p026'?planP026SemanticReading(journey,prompt,opts):armed.readingProtocol==='p025'?planSemanticReading(journey,prompt,opts):undefined
        const request=selection?(selection.state==='request'?selection.candidate:undefined):
          buildSemanticRequest(journey,prompt,{...opts,readSet:true})??buildSemanticRequest(journey,prompt,opts)
        if(!request||request.system.length+request.user.length>8192){
          if(request)revokeSemanticRequest(request)
          if(selection?.state==='sufficient'&&(selection.reason==='public-note-sufficient'||armed.readingProtocol==='p026')&&this.semanticOnce.coveredLocally(rt,armed,scope(),this.now()))return
          this.semanticOnce.reject(rt,armed);return
        }
        let keep=false
        try{
          const wire={system:request.system,user:request.user,outputBudget:request.outputBudget,stage:prompt.stage,semanticTrialCap:512 as const,semanticContract:armed.readingProtocol,semanticReceipt:(v:UsageReceipt)=>this.semanticOnce.receipt(rt,armed,v.usage),
            canDispatch:()=>this.semanticOnce.current(rt,armed,scope(),this.now())&&armed.state==='working'&&rt.builder.state.latestSeq===requestSeq,
            onDispatched:()=>{if(!this.semanticOnce.sent(rt,armed,scope(),this.now()))throw new Error('gate-closed')
              // The replaced slot is a real attempt, not proof that any text
              // was adopted. Deduplicate the same evidence without touching the
              // old summary, cache, accepted/facts watermarks or its provenance.
              if(armed.readingProtocol)rt.generation.recordSent(prompt)
              if(rt.narrativeForce)rt.narrativeForce=false}}
          await this.execute(rt,resolved,wire,'semantic-once',requestTurnId,controller.signal,false,(v)=>{
            const answer=request.assess(v.text),now=this.now(),current=rt.builder.snapshot(now)
            const returnedTokens=v.usage?.outputTokens
            const bounded=returnedTokens===undefined||(Number.isSafeInteger(returnedTokens)&&returnedTokens>=0&&returnedTokens<=512)
            if(armed.readingProtocol==='p026'&&bounded&&current.latestSeq===requestSeq&&answer.status==='rejected'&&answer.reasonCodes.length===1&&answer.reasonCodes[0]==='no-additional-understanding'&&this.semanticOnce.noGain(rt,armed,scope(),now))return {status:'unchanged',structure:'valid',facts:'not-assessed'}
            if(bounded&&answer.status==='accepted'&&this.semanticOnce.current(rt,armed,scope(),now)&&exportSemanticDelivery(current,request,answer,now,{build:BUILD_ID,ticket:armed.scope.ticket,nonce:'probe'})&&this.semanticOnce.adopt(rt,armed,scope(),now,request,answer)){keep=true;return {status:'adopted',structure:'valid',facts:'pass'}}
            return {status:'rejected',structure:answer.reasonCodes.includes('invalid-json')?'invalid':'valid',facts:'fail'}
          })
        }finally{if(!keep){revokeSemanticRequest(request);this.semanticOnce.reject(rt,armed)}}
        return
      }
      if(storyReader&&phase==='live'){
        const signal=rt.peer?.signal as AbortSignal|undefined
        const frame=()=>signal&&rt.epoch===epoch&&rt.peer?.signal===signal?this.storyGrants.get(rt)?.():undefined
        const story=signal?planStoryLive(frame,prompt,this.now()):undefined
        if(!signal||!story||!requestTurnId){rollbackBase();rt.participationReason='story-source-unavailable';return}
        const stageMeta={sessionKey:stageSession,through:story.basisThrough,
          fingerprint:createHash('sha256').update(JSON.stringify([requestTurnId,story.basisThrough,'story'])).digest('hex')}
        await this.sendStoryReading(rt,resolved,story,epoch,signal,controller,requestTurnId,kind,stageMeta,
          stageMeta.fingerprint,()=>{
            rt.summaryBaseSeq=Math.max(priorBaseSeq,story.basisThrough)
            rt.participationSentThrough=Math.max(rt.participationSentThrough??0,story.basisThrough)
            rt.participationStage=stageMeta.fingerprint;rt.narrativeForce=false;confirmedDispatch?.()
          },rollbackBase)
        return
      }
      let reviewedRejection=false
      const ok=await this.execute(rt,resolved,prompt,kind,requestTurnId,controller.signal,false,(result)=>{
        const {quality:q}=this.applyReview(rt,resolved,prompt,result.text,allowed,requestSeq,requestTurnId)
        if(q.status==='adopted'||q.status==='partial')this.recordUsage(rt,result,prompt)
        this.noteNarrativeRun(rt,resolved,prompt,kind,q,result)
        this.noteLightOutcome(rt,prompt,q,requested)
        rt.builder.state.summaryError=q.status==='partial'?'仅保留核对通过的内容，未覆盖事项等待新事实或手动重试':q.status==='rejected'?'概括未通过结构或事实核对':undefined
        if(q.status==='rejected')rt.builder.state.summaryError=result.referenceViolation?'本次概括含无效引用，未采用。':redundantReview(q)?'这次概括没有形成可用新信息，保留已有进展。':q.structure==='invalid'?'模型回复格式不完整，未采用这次概括。':q.facts==='fail'?'模型的说法与操作记录不符，未采用这次概括。':'这次概括未通过核对，保留已有进展。'
        rt.builder.state.lastSeenSeq=Math.max(rt.builder.state.lastSeenSeq,rt.builder.state.latestSeq)
        this.store.put(rt.sessionId,rt.builder.snapshot(Date.now()));rt.lastPersistedAt=Date.now()
        if(q.status!=='rejected'){rt.consecutiveFailures=0;rt.cooldownUntil=0}
        return q
      },()=>{reviewedRejection=true})
      if(!ok){
        if(!reviewedRejection)throw new SummaryParseError('概括未通过结构、事实或可用内容核对')
        // A real paid response was rejected, not a transport failure. Usage and
        // sent/deferred watermarks have already settled in execute(); don't
        // repurchase it, invent coverage or increase/reset transport failures.
        rt.scheduler.clearPending()
        rt.builder.state.usage.failedCount+=1
        rt.builder.state.usage.lastError=rt.builder.state.summaryError
        rt.cooldownUntil=Math.max(rt.cooldownUntil,this.now()+MIN_MERGE_MS)
        this.store.put(rt.sessionId,rt.builder.snapshot(Date.now()));rt.lastPersistedAt=Date.now()
      }
    } catch (e) {
      // A failed one-time experiment must not alter the old narrative backoff, quality
      // stamps or cache, nor buy its source slot a second time via the legacy scheduler.
      if(armed&&trialStarted){this.semanticOnce.reject(rt,armed);rt.scheduler.clearPending();return}
      const aborted = controller.signal.aborted || this.runtimes.get(rt.sessionId) !== rt
      const msg = e instanceof Error ? e.message : String(e)
      if(e instanceof AdmissionBlocked){rt.builder.state.summaryError=e.message;rt.cooldownUntil=this.now()+30_000;rt.scheduler.clearPending();return}
      if (aborted) rollbackBase()
      if (!aborted) {
        rt.builder.state.usage.failedCount += 1
        rt.builder.state.usage.lastError = redactSecrets(msg).slice(0, 200)
        rt.builder.state.summaryError = e instanceof SummaryParseError
          ? (msg==='概括未通过结构、事实或可用内容核对'&&rt.builder.state.summaryError?rt.builder.state.summaryError:'这次概括未采用：'+msg)
          : msg === 'summary-empty-response'
            ? '概括失败：模型未返回正文（可能被截断）'
            : `概括失败：${redactSecrets(msg).slice(0, 160)}`
        rt.consecutiveFailures += 1
        rt.cooldownUntil = Date.now() + Math.min(300_000, 10_000 * 2 ** Math.min(rt.consecutiveFailures - 1, 5))
        this.noteError('summary', e)
      } else if (!EXPECTED_ABORT_RE.test(msg)) {
        rt.builder.state.summaryError = '概括已取消'
        this.noteError('summary', e)
      }
      // Failure/timeout/429/bad JSON: facts remain; no retry storm, the next normal trigger may try again.
      rt.scheduler.clearPending()
      if (!aborted && this.runtimes.get(rt.sessionId) === rt) {
        // Never write back state for a runtime cleared by /clear-cache or removed by the host.
        try {
          rt.builder.state.lastSeenSeq = Math.max(rt.builder.state.lastSeenSeq, rt.builder.state.latestSeq)
          this.store.put(rt.sessionId, rt.builder.snapshot(Date.now()))
        } catch { /* ignore */ }
      }
    } finally {
      rt.scheduler.finish()
      rt.builder.state.summaryInFlight = false
      if (rt.abort === controller) {rt.abort = undefined;rt.requestTask=undefined}
      if (rt.requestKind === 'live') rt.requestKind = undefined
    }
  }

  private makeSnapshot(rt: Runtime, now: number, peer?:any, heartbeat=false): SnapshotResponse {
    const p=this.forSession(rt)
    let state = rt.builder.snapshot(now)
    if(!owner(peer)||!this.currentScope()||!this.trustedSession(rt)){
      for(const turn of state.turns){
        delete turn.presentedMaterialCount;delete turn.presentedMaterialThroughSeq
        for(const u of turn.units)for(const t of u.tools??[])if(t.coordinationNotices?.length||t.coordinationNoticesTruncated){
          t.coordination='started';delete t.settledSeq;delete t.coordinationNotices;delete t.coordinationNoticesTruncated
        }
      }
    }
    const local=p.aiParticipation==='local-only'
    const hideModel=p.factsOnly||local||p.aiParticipation!==undefined&&(!owner(peer)||!p.firstRunNoticeAck)
    // The builder snapshot still carries the non-serializable operation identities here.
    // The owner-only view below will drop all witnesses unless the same request gets a live grant.
    const storyEvidence=STORY_READING_DEV&&heartbeat&&owner(peer)&&rt.peer?.signal===peer.signal&&
      !peer.signal.aborted&&this.currentScope()&&this.trustedSession(rt)&&!rt.identityConflict&&
      p.firstRunNoticeAck&&!p.paused&&!this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)
      ?snapshotStoryEvidence(state):undefined
    if (hideModel) state = maskAiForFactsOnly(state, now)
    state.catchUp = hideModel&&rt.pendingCatchUp?computeCatchUp(state,rt.pendingCatchUp.fromSeq,rt.pendingCatchUp.awayMs,now):rt.pendingCatchUp??null
    state.summaryInFlight = rt.scheduler.inFlight
    const panelActive=rt.panelVisible && now-rt.lastPanelPollAt<=PANEL_ACTIVE_TTL_MS, report=usageReport(this.usageBook.get(this.rootId(rt),this.legacy(rt)))
    report.budget=this.budget(rt)
    if(this.usageBook.historyMayBeTruncated)report.historyMayBeTruncated=true
    const model=p.summaryModel??{mode:'follow'}
    const pauses:ReturnType<RouteControl['state']>[]=[]
    if(owner(peer))for(const protocol of ['summary','child-selection','self-check'] as const){
      const id=this.choiceRoute(rt,model,protocol);if(id)pauses.push(this.routes.state(id,protocol))
    }
    const currentRemaining=report.budget.outputLimit===null?null:Math.max(0,report.budget.outputLimit-report.budget.spent)
    const admission:BudgetAdmission|undefined=report.budget.stopped?{state:'no-room',remaining:currentRemaining,message:report.budget.reason==='profile-writer-unavailable'?this.writerStatus().readOnlyReason!:report.budget.reason==='interrupted-unsettled'?'上一次已发出的请求在宿主退出前未收到用量，已停止后续生成。':report.budget.reason==='unverified-session'?'未确认会话，未发出请求':'根预算或可信范围保护已停止调用'}:rt.admission?{...rt.admission,remaining:currentRemaining}:undefined
    const current=model.mode==='follow'?rt.builder.modelInfo:model
    const summaryProvenanceDestination=this.currentDisplayDestination(rt,p,peer,now)
    const hasAiConfig=Boolean(current?.model)
    const needsRoute=owner(peer)&&hasAiConfig&&!!this.fullRouteFingerprint(p,rt)&&!this.fullRoutePermitted(rt)
    const decision=needsRoute?'full-route-confirmation-required':rt.participationReason==='full-route-confirmation-required'?undefined:rt.participationReason
    if(owner(peer)&&heartbeat&&panelActive&&p.childSummaryMode==='auto')this.children.start()
    const children=owner(peer)&&heartbeat?this.children.view(rt.sessionId,{visible:panelActive,auto:p.childSummaryMode==='auto',factsOnly:p.factsOnly||local,paused:p.paused,budgetStopped:report.budget.stopped||this.usageBook.broken,primaryBusy:rt.scheduler.inFlight||rt.scheduler.pendingAt!==undefined,destinationKey:this.destKey(rt),allowGroup:this.preferencesPermit(p)&&this.fullRoutePermitted(rt)&&p.childSummaryMode==='auto'&&hasAiConfig,childAllowed:id=>this.childPolicyAllows(rt,id),peer,parentEnded:state.turnActive===false,intervalMs:intervalMsOf(p.refreshIntervalSec)},state.turns.at(-1)?.turnId):undefined
    let preferenceScope:SnapshotResponse['preferenceScope']
    if(owner(peer)&&this.currentScope()&&this.trustedSession(rt)&&!this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)){try{
      const d=this.scopes.detail(this.legacyDefaults,rt.sessionId)
      preferenceScope={kind:'session',expected:d.expected,...this.writerStatus(),overrideKeys:d.overrideKeys,inheritedKeys:d.inheritedKeys,lockedKeys:(['paused','factsOnly'] as const).filter(k=>d.defaults[k])}
    }catch{/* no identifiable scope is claimed on an unreadable record */}}
    return { journey:state,...(storyEvidence?{storyEvidence}:{}),...(preferenceScope?{preferenceScope}:{}), preferences:safePreferences(p,peer), serverNow:now,panelActive,hasAiConfig,...(owner(peer)?{usageReport:report,canRememberRoute:this.canRememberRoute(rt,p),...(summaryProvenanceDestination?{summaryProvenanceDestination}:{}),participationDecision:decision?{reason:decision,...(rt.participationStage?{stageKey:rt.participationStage}:{})}:undefined,children,routePauses:pauses,routePause:pauses.find(s=>s.paused)??pauses[0],budgetAdmission:admission,modelStatus:{...(rt.modelStatus??{ok:false,state:'selected',provider:current&&'provider' in current?current.provider:undefined,model:current?.model,message:'尚未检查连接'}),...(local?{}:{narrative:this.narrativeStatus(rt)})}}:{}) }

  }

  private aiMasked(rt:Runtime,evidence: EvidenceResponse,peer?:any): EvidenceResponse {
    const p=this.forSession(rt)
    if(!p.factsOnly&&p.aiParticipation!=='local-only'&&(p.aiParticipation===undefined||owner(peer)&&p.firstRunNoticeAck))return evidence
    return { ...evidence, role: 'unclassified', roleReason: undefined, roleHistory: undefined, ai: undefined }
  }

  private async handleSnapshot(sessionId: string, panelOpen: boolean, now: number, peer?:any, commandClient?:string,trialChallenge?:string,p026=false,interacted=false): Promise<SnapshotResponse> {
    this.handlePossibleSleepGap(now)
    this.lastTickAt = Math.max(this.lastTickAt, now)
    // Short scheduling preference only. Do not grant new permissions,
    // extend a ticket or let a passive read displace an explicit gesture.
    const current=this.runtimes.get(sessionId)
    const intent=panelOpen&&interacted&&commandClient===BUILD_ID&&owner(peer)
    // An explicit selection can still be waiting for hydration. A passive
    // request must not revoke its lane or replace its pending admission.
    const prior=this.pendingPanelPolls.get(sessionId)
    if(!intent&&prior?.intent&&!prior.signal.aborted&&now>=prior.at&&now-prior.at<2600)panelOpen=false
    const modernReader=p026&&commandClient===BUILD_ID&&typeof trialChallenge==='string'&&/^[0-9a-f]{32}$/.test(trialChallenge)
    if(current&&panelOpen&&owner(peer)&&current.panelVisible&&owner(current.peer)&&
       current.peer?.signal!==peer.signal&&now>=current.lastPanelPollAt&&now-current.lastPanelPollAt<=PANEL_ACTIVE_TTL_MS){
      current.competingAt=now
      const age=now-(current.interactionAt??-Infinity)
      const handoff=current.passiveHandoff
      const bounce=modernReader&&handoff&&handoff.displaced===peer.signal&&now>=handoff.at&&now-handoff.at<400
      // An observer polling the same session must not cancel a live summary.
      // Only the existing peer's own heartbeats keep the 5s lease alive. Explicit
      // interactions still supersede it. Idle readers keep the legacy rotation.
      const generating=current.abort!==undefined&&!current.abort.signal.aborted
      if(!intent&&(generating||bounce||age>=0&&age<2600))panelOpen=false
    }
    // Bind before any await so a late prior panel cannot take ownership back.
    const laneView=panelOpen&&owner(peer)?this.laneViews.bind(sessionId,peer):undefined
    const mark=panelOpen&&owner(peer)?++this.commandHeartbeat:-1
    const pending=mark>=0?{mark,signal:peer.signal as AbortSignal,intent,at:now}:undefined
    if(pending)this.pendingPanelPolls.set(sessionId,pending)
    let rt:Runtime
    try{rt=await this.ensureRuntime(sessionId,now)}catch(e){if(pending&&this.pendingPanelPolls.get(sessionId)===pending)this.pendingPanelPolls.delete(sessionId);throw e}
    // A prior admitted GET may resume after an awaited cold hydration. It is
    // no longer a heartbeat if its window left, a newer active GET superseded
    // it, the runtime was replaced, or its original lease time expired.
    const ownsPending=!!pending&&this.pendingPanelPolls.get(sessionId)===pending
    if(ownsPending)this.pendingPanelPolls.delete(sessionId)
    if (rt.hydrationThrough !== undefined) throw new HistoryUnavailable()
    panelOpen=panelOpen&&ownsPending&&owner(peer)&&!this.disposed&&this.runtimes.get(sessionId)===rt&&this.now()-now<=PANEL_ACTIVE_TTL_MS
    if (panelOpen && owner(peer)) {
      // Only re-entry needs an immutable before-image for catch-up. Keep the
      // sequence by value across peer handoff and build a fresh response below.
      const before = rt.panelVisible ? undefined : rt.builder.snapshot(now)
      const latest = before?.latestSeq ?? rt.builder.refreshPanelSequence(now)
      if (before) {
        this.commandRead?.clear(sessionId)
        const lastSeen = before.lastSeenSeq
        if (latest > lastSeen) {
          const awayMs = Math.max(0, now - (before.lastSeenAt || now))
          const cu = computeCatchUp(before, lastSeen, awayMs, now)
          if (cu) rt.pendingCatchUp = cu
        }
      }
      if(rt.peer?.signal!==peer.signal){
        // Begin only on an actual handoff. No renewal on either reader's
        // background refresh. Explicit gestures may always supersede this.
        rt.passiveHandoff=!intent&&modernReader&&rt.panelVisible&&owner(rt.peer)&&rt.peer?.signal&&
          rt.p026Reader===rt.peer.signal&&now>=rt.lastPanelPollAt&&now-rt.lastPanelPollAt<=PANEL_ACTIVE_TTL_MS
          ?{displaced:rt.peer.signal,at:now}:undefined
        rt.revokePeer?.();rt.successfulTrial=undefined;rt.interactionAt=undefined
        if(rt.peer)this.releasePanel(rt)
        rt.peer=peer
        const stop=()=>{if(rt.peer?.signal===peer.signal){rt.successfulTrial=undefined;this.releasePanel(rt)}}
        peer.signal.addEventListener('abort',stop,{once:true});rt.revokePeer=()=>peer.signal.removeEventListener('abort',stop)
      }
      if(!rt.panelVisible)rt.interactionAt=undefined
      if(intent)rt.interactionAt=now
      rt.panelVisible = true
      rt.lastPanelPollAt = now
      rt.builder.state.lastSeenAt = now
      if (latest > rt.builder.state.lastSeenSeq) {
        rt.builder.state.lastSeenSeq = latest
        // A read-mark cannot turn an unproven old AI cache into a destructive
        // migration. Leave its old private file alone until genuine new evidence.
        if(latest>rt.builder.historicalReadOnlyThrough)this.store.put(sessionId, rt.builder.snapshot(now))
        rt.lastPersistedSeenSeq = latest
        rt.lastPersistedAt = now
      }
      rt.p026Reader=modernReader?peer.signal:undefined
      const route=rt.displayRoute,archive=rt.storyArchive
      if(modernReader&&archive&&archive.epoch===rt.epoch&&archive.turn===rt.builder.state.turns.at(-1)?.turnId&&
         route&&route.peer!==peer.signal&&route.selection===this.displayRouteSelection(rt)&&this.gateOpen(rt,now)&&
         this.trustedSession(rt)&&hasReviewedStory(archive.life.signal))rt.displayRoute={...route,peer:peer.signal}
      this.pollMeasurement(rt,peer,now)
      this.tickSession(rt, now)
    } else if (rt.panelVisible && now - rt.lastPanelPollAt > PANEL_ACTIVE_TTL_MS) {
      this.releasePanel(rt)
    }
    const result = this.makeSnapshot(rt, now, peer, panelOpen)
    if(owner(peer)&&this.store.cacheIssue)result.cacheIssue=this.store.cacheIssue
    if(owner(peer)&&rt.competingAt!==undefined&&now>=rt.competingAt&&now-rt.competingAt<6000)result.competingPanel=true
    if(panelOpen&&laneView&&this.laneViews.authorized(laneView,peer)&&!rt.identityConflict)result.readOnlyLaneTicket=laneView.ticket
    // A scoped lane can outlive the visible panel. Bind goals separately to the
    // exact current request/build, immutable root object, owner + runtime epoch,
    // latest snapshot seq and *actual remaining* panel/ticket lifetime. No read
    // endpoint, extra model IO, persisted secret or historical authorization.
    if(mark===this.commandHeartbeat&&panelOpen&&owner(peer)&&!peer.signal.aborted&&rt.peer?.signal===peer.signal&&rt.panelVisible&&this.currentScope()&&this.trustedSession(rt)&&
      this.forSession(rt).firstRunNoticeAck&&!this.forSession(rt).paused&&laneView&&result.readOnlyLaneTicket===laneView.ticket&&this.laneViews.authorized(laneView,peer)&&
      commandClient===BUILD_ID&&typeof trialChallenge==='string'&&/^[0-9a-f]{32}$/.test(trialChallenge)&&rt.builder.state.latestSeq===result.journey.latestSeq){
      const current=this.now(),elapsed=current-rt.lastPanelPollAt,remainingMs=Math.floor(Math.min(PANEL_ACTIVE_TTL_MS-elapsed,laneView.expiresAt-current))
      if(elapsed>=0&&remainingMs>0&&remainingMs<=PANEL_ACTIVE_TTL_MS){let at=this.goalEpochs.get(laneView)
        if(!at||at.rt!==rt||at.epoch!==rt.epoch){at={rt,epoch:rt.epoch,tag:randomBytes(16).toString('hex')};this.goalEpochs.set(laneView,at)}
        result.publicGoalView={v:1,build:BUILD_ID,sessionId,latestSeq:result.journey.latestSeq,challenge:trialChallenge,ownerEpoch:at.tag,remainingMs}
      }
    }
    if(!p026||!result.readOnlyLaneTicket||!result.publicGoalView)delete result.storyEvidence
    if(STORY_READING_DEV&&p026&&result.publicGoalView&&result.readOnlyLaneTicket&&laneView&&owner(peer)){
      const grant=result.publicGoalView,ticket=result.readOnlyLaneTicket,epoch=rt.epoch
      const expires=now+grant.remainingMs
      this.storyGrants.set(rt,()=>{
        const at=this.now()
        if(at<now||at>=expires||this.disposed||rt.epoch!==epoch||rt.peer?.signal!==peer.signal||
          !owner(peer)||!rt.panelVisible||!this.currentScope()||!this.trustedSession(rt)||rt.identityConflict||
          !this.laneViews.authorized(laneView,peer)||!this.laneViews.validTicket(sessionId,ticket,peer)||
          this.children.unverifiedDelegated(sessionId,rt.serverHeader))return
        const snapshot=this.makeSnapshot(rt,at,peer,false),j=snapshot.journey,t=j.turns.at(-1)
        if(!t||!j.turnActive&&!t.endRecorded)return
        snapshot.storyEvidence=snapshotStoryEvidence(j)
        snapshot.hostBuildId=BUILD_ID
        snapshot.readOnlyLaneTicket=ticket
        snapshot.publicGoalView={...grant,remainingMs:expires-at,latestSeq:j.latestSeq}
        const index=reviewedStoryIndex(j,t.turnId,{evidence:snapshot.storyEvidence})
        if(index)return {snapshot,index,archiveId:this.storyArchive(rt,t.turnId).id,wholeGoal:rt.builder.generationGoalForTurn(t.turnId,true),
          generationNotes:id=>rt.builder.storyNotesForUnit(id)}
      })
      if(this.gateOpen(rt,now))this.startTurnTask(rt)
    }
    if(!result.publicGoalView)for(const t of result.journey.turns)delete t.publicUserGoal
    if(mark===this.commandHeartbeat&&commandClient===BUILD_ID&&result.readOnlyLaneTicket&&panelOpen&&owner(peer)){const v=this.commandRead?.heartbeat(sessionId,peer,result.readOnlyLaneTicket);if(v){result.commandView=v;result.journey=this.commandRead!.withSubjects(result.journey,peer,v.generation)}}
    if(!(modernReader&&this.storyReader(rt))&&result.preferences.aiParticipation!=='local-only'&&panelOpen&&owner(peer)&&result.readOnlyLaneTicket&&typeof trialChallenge==='string'&&/^[0-9a-f]{32}$/.test(trialChallenge)){
      const scope=this.trialScope(rt,peer,result.readOnlyLaneTicket,now),seq=result.journey.latestSeq
      const view=this.semanticOnce.view(rt,scope,now,seq)
      if(view){if(view.state==='offered'&&result.publicGoalView)view.readingProtocol=p026?'p026':'p025'
        if(view.readingProtocol==='p026'&&p026&&!view.dispatched&&(view.state==='offered'||view.state==='armed')){const blocked=this.readingBlock(rt);if(blocked)view.blockedReason=blocked}
        result.semanticTrialOnce=view}
      const s=this.semanticOnce.get(rt)
      // A legacy/incompatible active GET is not the negotiated P026 reader.
      // Neither disclose its ephemeral sources nor invalidate the owner's valid grant.
      const compatible=s?.readingProtocol!=='p026'||p026&&!!result.publicGoalView
      if(!compatible)delete result.semanticTrialOnce
      if(compatible&&scope&&s?.state==='adopted'&&s.request&&s.answer&&this.semanticOnce.current(rt,s,scope,now)){
        const binding={build:BUILD_ID,ticket:scope.ticket,nonce:trialChallenge}
        const v=exportSemanticDelivery(result.journey,s.request,s.answer,now,binding)
        if(v&&s.readingProtocol&&result.publicGoalView){
          const refs=readingNoteRefs(v)
          const proof=refs.length?buildScopedNoteProof(result,binding,refs,uid=>rt.builder.semanticPublicNotesForUnit(uid)):undefined
          // Only the union of exactly the approved, still-owned note subjects
          // may accompany this delivery. Missing a required proof drops it all.
          if(!refs.length||proof){if(proof)result.semanticNoteProof=proof;result.semanticDelivery=v}
        }else if(v&&!s.readingProtocol)result.semanticDelivery=v
        // A passive/incompatible optional reader has no right to obtain or
        // invalidate the active reader's still-valid in-memory result.
        if(s.readingProtocol&&!result.publicGoalView)delete result.semanticTrialOnce
        else if(!result.semanticDelivery){this.semanticOnce.outdated(rt,s);if(view)view.state='outdated'}
      }
    }
    // Local presentation is not another grant, provider or history viewer.
    // Only the already visible complete latest public note may be witnessed.
    // Its DTO/proof use a distinct channel from opted-in model delivery.
    if(p026&&!result.semanticDelivery&&result.publicGoalView&&result.readOnlyLaneTicket&&trialChallenge&&
        !result.preferences.factsOnly&&!result.preferences.paused&&result.preferences.firstRunNoticeAck&&
        !rt.identityConflict&&!this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)){
      const binding={build:BUILD_ID,ticket:result.readOnlyLaneTicket,nonce:trialChallenge}
      const t=result.journey.turns.at(-1),n=t?.finalAnswer
      if(t&&n?.excerpt&&n.seq&&Array.from(n.excerpt).length===n.chars){
        const latest=(id:string)=>rt.builder.semanticPublicNotesForUnit(id).filter(v=>v.seq===n.seq&&v.text===n.excerpt&&v.turnId===t.turnId)
        const local=exportP026LocalReading(result.journey,now,binding,{publicNote:id=>latest(id)[0],publicNotes:latest})
        if(local){const refs=readingNoteRefs(local),proof=refs.length?buildScopedNoteProof(result,binding,refs,latest):undefined
          if(proof){result.localReadingDelivery=local;result.localReadingNoteProof=proof}}
      }
    }
    // Keep the latest authorized public update available while later tools
    // run. Never read a private step or a different goal to fill a blank card.
    if(STORY_READING_DEV&&p026&&result.storyEvidence&&result.publicGoalView&&result.readOnlyLaneTicket&&
       !result.preferences.factsOnly&&!result.preferences.paused&&result.journey.turnActive&&
       result.preferences.firstRunNoticeAck&&owner(peer)&&rt.peer?.signal===peer.signal){
      const turn=result.journey.turns.at(-1)
      if(turn?.publicUserGoal)for(let i=turn.units.length-1;i>=0;i--){
        const u=turn.units[i]
        if(u.seqRange[1]<turn.publicUserGoal.seq)break
        const note=rt.builder.storyNotesForUnit(u.unitId).at(-1)
        if(!note||note.goalSeq!==turn.publicUserGoal.seq)continue
        const binding={build:BUILD_ID,ticket:result.readOnlyLaneTicket,nonce:result.publicGoalView.challenge}
        result.storyProgressProof=buildScopedNoteProof(result,binding,
          [{turnId:turn.turnId,unitId:u.unitId,stepId:note.stepId,eventSeq:note.seq}],()=>[note],true)
        if(result.storyProgressProof)break
      }
    }
    // Only an opt-in reviewed handle can supply content. An empty slot never
    // starts generation or changes scheduling, preference, cache, or billing.
    if(STORY_READING_DEV&&p026&&panelOpen&&owner(peer)&&rt.peer?.signal===peer.signal&&
        result.publicGoalView&&result.readOnlyLaneTicket&&!rt.identityConflict&&
        !this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)&&rt.storyArchive?.epoch===rt.epoch&&
        this.gateOpen(rt,now)&&hasReviewedStory(rt.storyArchive.life.signal)){
      const turn=result.journey.turns.at(-1),ix=turn&&reviewedStoryIndex(result.journey,turn.turnId,{evidence:result.storyEvidence})
      if(ix){
        const packet=exportReviewedStory({...result,hostBuildId:BUILD_ID},ix,rt.storyArchive.life.signal,now,id=>rt.builder.storyNotesForUnit(id))
        if(packet)result.reviewedStoryDelivery=packet
      }
    }
    if(STORY_READING_DEV&&p026&&panelOpen&&result.publicGoalView&&result.readOnlyLaneTicket&&
       owner(peer)&&rt.peer?.signal===peer.signal&&this.readingAllowed(rt,now)&&this.trustedSession(rt)&&!rt.identityConflict&&
       !this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)){
      const saved=retainedReadings(this.store.get(sessionId)&&{sessionId,readings:rt.readings},result.journey)
      if(saved?.length)result.retainedReadings=saved
      if(rt.audit&&!result.journey.turnActive&&result.preferences.semanticAudit!==false&&result.preferences.aiParticipation==='full'&&
         this.fullRoutePermitted(rt)&&!result.routePauses?.some(r=>r.protocol==='summary'&&r.paused)){
        const report=rt.audit.queue.report(this.auditItems(rt))
        if(report.checked||report.failed)result.semanticReport=report
      }
    }
    return result
  }

  private async handleEvidence(sessionId: string, unitId: string, now: number,peer?:any): Promise<EvidenceResponse | undefined> {
    const rt = await this.ensureRuntime(sessionId, now)
    if (rt.hydrationThrough !== undefined) throw new HistoryUnavailable()
    const journey = rt.builder.snapshot(now)
    let found: { unit: SessionJourney['turns'][number]['units'][number]; role: any } | undefined
    for (const turn of journey.turns) for (const unit of turn.units) if (unit.unitId === unitId) found = { unit, role: unit.ai?.role ?? 'unclassified' }
    if (!found) return undefined
    const unit = found.unit
    const turnIndex=journey.turns.find(turn=>turn.turnId===unit.turnId)?.turnIndex
    const tools: EvidenceTool[] = (unit.tools ?? []).map((t) => ({
      seq:t.seq,step:t.stepId.startsWith('t'+turnIndex+':s')?Number(t.stepId.split(':s')[1]):undefined,
      toolCallId: t.toolCallId, toolName: t.toolName, intentCategory: t.intentCategory,
      actionLabelZh: t.actionLabelZh, commandLabel:t.commandLabel,targetPath: t.targetPath, targetSummary: t.targetSummary,
      startedAt: t.startedAt, endedAt: t.endedAt, closedWithoutResult:t.closedWithoutResult, isError: t.isError, errorCode: t.errorCode,
      resultBrief: t.resultBrief, errorMessage: t.errorMessage, argumentsBrief: t.argumentsBrief,
      isBackground: t.isBackground,
      evidenceConfirmed:confirmedOperationReceipt(t),operationFailure:operationFailureOf(t),
      ...(owner(peer)&&this.currentScope()&&this.trustedSession(rt)&&t.coordinationNotices?.length?{coordinationNotices:t.coordinationNotices}:{}),
      ...(owner(peer)&&this.currentScope()&&this.trustedSession(rt)&&t.coordinationNoticesTruncated?{coordinationNoticesTruncated:true as const}:{}),
    }))
    return this.aiMasked(rt,{
      sessionId, unitId,turnIndex, factTitle: unit.factTitle, role: found.role as any, roleReason: unit.ai?.roleReason,
      roleHistory: unit.ai?.roleHistory, reasoningText: '', reasoningTruncated: false,
      tools, ai: unit.ai, missing: false,
    },peer)
  }

  private afterPreferenceChange(rt:Runtime,prior:PluginPreferences,next:PluginPreferences,isScoped:boolean){
    const changed=(k:SessionPreferenceKey)=>!settingSame(meaningfulPreference(k,prior),meaningfulPreference(k,next))
    rt.lastEffective=next
    if(next.semanticAudit===false||next.aiParticipation!=='full'||!this.preferencesPermit(next)){
      rt.audit=undefined
      if(this.auditRunning&&!this.auditValid?.())this.auditRunning.abort()
    }
    const modelChanged=changed('summaryModel'),lengthChanged=changed('generationLength'),modeChanged=changed('summaryMode')
    const child=changed('childSummaryMode'),participation=changed('aiParticipation')||(prior.aiParticipation===undefined)!==(next.aiParticipation===undefined)
    // Historic unscoped contract: absence of the new preference is not R4 opt-in.
    // Production scoped profiles always apply the explicit migrated smart mode.
    const r4=isScoped||prior.aiParticipation!==undefined||next.aiParticipation!==undefined
    const authorization=prior.firstRunNoticeAck!==next.firstRunNoticeAck
    const policy=changed('paused')||changed('factsOnly')||participation||authorization,schedule=changed('refreshIntervalSec')
    if(!modelChanged&&!lengthChanged&&!modeChanged&&!child&&!policy&&!schedule&&prior.firstRunNoticeAck===next.firstRunNoticeAck)return
    const oldRequested:SummaryNarrativeMode=prior.summaryMode==='full'||prior.summaryMode==='light'?prior.summaryMode:'auto'
    const oldPlan=this.planNarrative(oldRequested,rt.narrativeBinding,rt.narrativeCaps,rt.narrativeEvidence,rt.autoLightFailures)
    const alreadySent=rt.scheduler.inFlight&&!!this.usageBook.get(this.rootId(rt),this.legacy(rt)).active
    const preserveLengthOnly=r4&&lengthChanged&&alreadySent&&!modelChanged&&!modeChanged&&!child&&!policy
    if(modelChanged||lengthChanged&&!preserveLengthOnly){rt.narrativeCaps=undefined;rt.narrativeBinding=undefined;rt.narrativeThinking=undefined}
    if(modelChanged||lengthChanged||modeChanged)rt.autoLightFailures=0
    const newPlan=this.narrativePlanFor(rt)
    const planChanged=oldPlan.effective!==newPlan.effective||oldPlan.level!==newPlan.level||oldPlan.promptVersion!==newPlan.promptVersion
    const gen=modelChanged||lengthChanged||modeChanged&&planChanged
    if(!next.firstRunNoticeAck){rt.successfulTrial=undefined;rt.displayRoute=undefined}
    if(modelChanged)rt.displayRoute=undefined
    if(gen||child||policy){if(gen&&!preserveLengthOnly||child)this.children.close(rt.sessionId);else this.children.preempt(this.rootId(rt))}
    if(preserveLengthOnly){rt.scheduler.clearPending();rt.suppressedThrough=rt.builder.state.latestSeq;rt.summaryBaseSeq=rt.builder.state.latestSeq;return}
    if(gen||r4&&(policy||child||schedule)){
      rt.epoch++;rt.abort?.abort(new Error('gate-closed'));rt.scheduler.clearPending();rt.summaryBaseSeq=rt.builder.state.latestSeq
      rt.suppressedThrough=rt.summaryBaseSeq;rt.admission=undefined;rt.lastCoalesced=undefined
      if(gen){rt.accepted.clear();rt.deferred.clear();rt.reviewedKey=undefined;rt.cooldownUntil=0;rt.generation=new GenerationCoverage();rt.lastAttempts.clear();if(modelChanged||lengthChanged){this.invalidateMeasurement(rt);if(modelChanged||!r4)rt.modelStatus=undefined}}
      if(policy||gen||child){const s=this.semanticOnce.get(rt);if(s){this.semanticOnce.outdated(rt,s);this.semanticOnce.reject(rt,s)}}
      // No policy or presentation setting can buy an already-observed stage.
      if(next.aiParticipation!==undefined){rt.narrativeForce=false;rt.participationSentThrough=Math.max(rt.participationSentThrough??0,rt.suppressedThrough)}
      // A real contract change must re-summarize the current content once with
      // the new mode/level even though old AI watermarks still cover its seq.
      if(planChanged&&next.aiParticipation===undefined)rt.narrativeForce=true
    }
    if(!this.preferencesPermit(next)){rt.scheduler.clearPending();rt.abort?.abort(new Error('gate-closed'))}
  }
  private confirmationDigest(v:unknown):string{
    const json=JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x)
    return createHash('sha256').update(json??'null').digest('hex')
  }
  /** No session hydration, provider probe, capability test or ledger mutation. */
  private confirmationState(sid:string|undefined,patch:unknown,expected:unknown,reset:boolean){
    if(!this.currentScope()||!this.writable()||this.usageBook.broken)throw new PreferenceConflict(true)
    const p=sid===undefined?this.scopes.previewDefaults(this.legacyDefaults,patch,expected):this.scopes.previewSession(this.legacyDefaults,sid,patch,reset,expected)
    const selection=p.after.summaryModel??{mode:'follow'} as const
    const route:{selection:ReturnType<typeof normalizeSummaryModel>;actualProvider?:string;actualModel?:string}={selection:normalizeSummaryModel(selection)}
    let budget:{scope:'root'|'per-session';outputLimit:number|null;spent?:number;stopped?:boolean}={scope:'per-session',outputLimit:null}
    let scopeContext:unknown
    const confirmedRoutes=new Set<string>()
    if(sid!==undefined){
      const rt=this.runtimes.get(sid)
      if(rt?.identityConflict||this.children.unverifiedDelegated(sid,rt?.serverHeader))throw new PreferenceConflict(true)
      if(selection.mode==='follow'&&p.after.aiParticipation==='full'){
        // Follow mode must bind the actual currently known native route, rather
        // than treating the label "follow" as permission for any later model.
        const info=rt?.builder.modelInfo
        if(!rt?.hydrated||!this.trustedSession(rt))throw new PreferenceConflict(true)
        if(!info?.provider||!info.model)throw new FollowModelNotKnown(true)
        route.actualProvider=info.provider;route.actualModel=info.model
      }
      const key=this.fullRouteFingerprint(p.after,rt);if(key)confirmedRoutes.add(key)
      if(p.after.aiParticipation==='full'&&!key)throw new PreferenceConflict(true)
      const root=rt?this.rootId(rt):this.children.rootOf(sid)??sid
      const raw=this.usageBook.get(root,rt?this.legacy(rt):undefined),b=rt?this.budget(rt):usageReport(raw).budget
      budget={scope:'root',outputLimit:b.outputLimit,spent:b.spent,stopped:b.stopped}
      scopeContext=[root,b.outputLimit,b.spent,b.stopped,b.reason??'',b.unknownRequests,raw.active?.id??'',rt?.builder.modelInfo??null]
    }else{
      // A profile default has no single root budget. Bind all currently known
      // conversation-route identities and numeric root guards as well as the
      // persisted profile selection/overrides witness. No session body is fetched.
      if(selection.mode!=='follow'){const key=this.fullRouteFingerprint(p.after);if(key)confirmedRoutes.add(key)}
      const runtimeRows=[...this.runtimes.values()].map(rt=>{
        const effective=this.forSession(rt),root=this.rootId(rt),raw=this.usageBook.get(root,this.legacy(rt)),b=this.budget(rt)
        const overrides=this.scopes.view(this.legacyDefaults,rt.sessionId,true).overrides
        if(selection.mode==='follow'&&rt.hydrated&&this.trustedSession(rt)&&overrides.summaryModel===undefined&&(overrides.aiParticipation===undefined||overrides.aiParticipation==='full')){const key=this.fullRouteFingerprint(p.after,rt);if(key)confirmedRoutes.add(key)}
        return [rt.sessionId,root,effective.summaryModel??{mode:'follow'},rt.builder.modelInfo??null,b.outputLimit,b.spent,b.stopped,b.reason??'',raw.active?.id??'']
      }).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
      const ledgerRows=[...this.usageBook.roots].map(([root,s])=>{const b=usageReport(s).budget;return [root,b.outputLimit,b.spent,b.stopped,b.reason??'',s.active?.id??'']}).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
      scopeContext=[runtimeRows,ledgerRows]
    }
    const request=this.confirmationDigest([sid??null,reset,patch??null,expected])
    const routes=[...confirmedRoutes].sort().slice(0,256)
    const context=this.confirmationDigest([this.profileKey,sid??null,p.witness,route,budget,scopeContext,p.after.aiParticipation??'smart',routes])
    return {request,context,witness:p.witness,routes,route,budget,participation:p.after.aiParticipation??'smart'}
  }
  private prepareFullConfirmation(peer:any,sid:string|undefined,patch:unknown,expected:unknown,reset:boolean){
    if(!owner(peer))throw new PreferenceConflict(true)
    const p=this.confirmationState(sid,patch,expected,reset),at=this.now()
    for(const [id,v] of this.fullConfirmations)if(v.expiresAt<=at||v.peer.aborted)this.fullConfirmations.delete(id)
    while(this.fullConfirmations.size>126)this.fullConfirmations.delete(this.fullConfirmations.keys().next().value!)
    const confirmationScope=randomBytes(32).toString('hex'),expiresInMs=30_000
    const rt=sid?this.runtimes.get(sid):undefined
    const offer=rt&&!reset&&(patch as any)?.aiParticipation==='full'&&Object.keys(patch as object).length===1&&this.canRememberRoute(rt,this.forSession(rt))
    const rememberScope=offer?randomBytes(32).toString('hex'):undefined
    const grant={peer:peer.signal,sid,request:p.request,witness:p.witness,context:p.context,routes:p.routes,expiresAt:at+expiresInMs}
    this.fullConfirmations.set(confirmationScope,{...grant,sibling:rememberScope})
    if(rememberScope)this.fullConfirmations.set(rememberScope,{...grant,sibling:confirmationScope,remember:true})
    return {ok:true,confirmationScope,rememberScope,expiresInMs,scope:sid===undefined?'profile':'session',...(sid!==undefined?{sessionId:sid}:{}),route:p.route,budget:p.budget,participation:p.participation,approvedRouteCount:p.routes.length,
      message:sid===undefined?'档案默认设置，仅已核实并确认的模型路线允许全权派发；新跟随模型需要会话确认。各任务根预算独立。':'当前会话及其主任务预算范围；只影响今后符合条件的解读，不会补跑历史或扩大付款额度。'}
  }
  private consumeFullConfirmation(peer:any,sid:string|undefined,patch:unknown,expected:unknown,reset:boolean,confirmed:unknown,token:unknown):{witness:string;routes:readonly string[];remember?:boolean}|undefined{
    if(token===undefined)return undefined
    if(confirmed!==true||!owner(peer)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw new PreferenceConflict(true)
    const saved=this.fullConfirmations.get(token)
    if(!saved||saved.peer!==peer.signal||saved.sid!==sid)throw new PreferenceConflict(true)
    this.fullConfirmations.delete(token)
    if(saved.sibling)this.fullConfirmations.delete(saved.sibling)
    if(this.now()>=saved.expiresAt)throw new PreferenceConflict(true)
    const actual=this.confirmationState(sid,patch,expected,reset)
    if(actual.request!==saved.request||actual.context!==saved.context||actual.witness!==saved.witness)throw new PreferenceConflict(true)
    // The scopes writer verifies this witness again inside the synchronous
    // edit transaction. No await or new model probe between comparison/write.
    return {witness:saved.witness,routes:saved.routes,remember:saved.remember}
  }
  private async setPreferencesFromBody(body:any,strict=false,expected?:unknown,confirmed=false,confirmationWitness?:string,confirmedRoutes?:readonly string[]):Promise<PluginPreferences>{
    const input=body&&typeof body==='object'&&!Array.isArray(body)?body:{},prior=this.prefs
    const merged=mergePreferences(prior,input)
    const patch:Record<string,any>=strict?checkedPreferencePatch(input,'profile'):Object.fromEntries(Object.keys(input).filter(k=>Object.hasOwn(merged,k)).map(k=>[k,(merged as any)[k]]))
    if(strict&&Object.hasOwn(patch,'cacheRetention')&&patch.cacheRetention!==prior.cacheRetention)throw Error('缓存保留属于独立的数据管理操作，未修改')
    const old=new Map([...this.runtimes.values()].map(rt=>[rt,{p:this.forSession(rt),fullAllowed:this.fullRoutePermitted(rt)}] as const))
    const next=mergePreferences(prior,patch)
    if(this.paidPrefs){
      // New profile defaults never run the cache-retention/pruning writer merely to save presentation, model or length.
      const {cacheRetention,...ordinary}=patch
      if(Object.keys(ordinary).length)this.scopes.setDefaults(this.legacyDefaults,ordinary,this.now(),expected,confirmed,confirmationWitness,confirmedRoutes)
      if(!strict&&cacheRetention!==undefined&&cacheRetention!==prior.cacheRetention)this.store.setPreferences({...this.store.preferences,cacheRetention})
    }else{
      if(next.aiParticipation==='full'&&(prior.aiParticipation!=='full'||!settingSame(prior.summaryModel,next.summaryModel))&&(!confirmed||!expected||!confirmationWitness))throw new PreferenceConflict(true)
      if(!settingSame(next.summaryModel??{mode:'follow'},prior.summaryModel??{mode:'follow'})||(next.generationLength??'balanced')!==(prior.generationLength??'balanced')||(next.summaryMode??'auto')!==(prior.summaryMode??'auto')||(prior.aiParticipation??'smart')!==(next.aiParticipation??'smart'))this.store.summaryChangedAt=this.now()
      this.store.setPreferences(next)
    }
    if(prior.cacheRetention!==next.cacheRetention)this.usageBook.changeRetention()
    for(const [rt,before] of old){this.afterPreferenceChange(rt,before.p,this.forSession(rt),!!this.paidPrefs);if(confirmationWitness&&!before.fullAllowed&&this.fullRoutePermitted(rt))this.suppressionOnNewFullGrant(rt)}
    return this.prefs
  }

  /** Lazily drop expired plans; no timer is needed and the Map stays bounded. */
  private pruneClearPlans(now: number): void {
    for (const [token, plan] of this.clearPlans) if (now >= plan.expiresAt) this.clearPlans.delete(token)
  }

  private nextClearToken(): string {
    for (;;) {
      const token = randomBytes(32).toString('base64url')
      if (!this.clearPlans.has(token)) return token
    }
  }

  /**
   * Sessions currently affected in one scope: live runtimes ∪ stored ids.
   * Read-only: never hydrates, writes, or inspects cached contents.
   */
  private currentClearIds(scope: ClearScope, sessionId?: string): { ids: Set<string>; runtimeIds: string[]; storedIds: string[] } {
    if (scope === 'session' && sessionId) {
      const runtimeIds = this.runtimes.has(sessionId) ? [sessionId] : []
      const storedIds = this.store.get(sessionId) ? [sessionId] : []
      return { ids: new Set<string>([...runtimeIds, ...storedIds]), runtimeIds, storedIds }
    }
    const runtimeIds = Array.from(this.runtimes.keys())
    const storedIds = this.store.sessionIds()
    return { ids: new Set<string>([...runtimeIds, ...storedIds]), runtimeIds, storedIds }
  }

  /**
   * Build a read-only preview and bind its exact target set to a random,
   * single-use, short-lived token kept only in host memory. For scope=all only
   * counts are returned (`affectedSessionIds` stays empty); scope=session only
   * echoes its own id. An empty preview still gets a token so a confirm can
   * truthfully report removed=0 / empty=true; any affected data appearing later
   * is treated as an expanded scope and must be re-previewed.
   */
  private issueClearPreview(scope: ClearScope, sessionId: string | undefined, now: number): ClearPreviewResult {
    this.pruneClearPlans(now)
    const { ids, runtimeIds, storedIds } = this.currentClearIds(scope, sessionId)
    const affectedSessions = ids.size
    const empty = affectedSessions === 0
    // scope=all: the exact current runtime ∪ store id set (runtime-only counts).
    // scope=session: the bound sessionId, even for an empty plan.
    const targetIds = scope === 'session' && sessionId ? new Set<string>([sessionId]) : new Set<string>(ids)
    const previewToken = this.nextClearToken()
    const expiresAt = now + CLEAR_PREVIEW_TTL_MS
    this.clearPlans.set(previewToken, {
      scope, sessionId: scope === 'session' ? sessionId : undefined,
      targetIds, affectedSessions, empty, createdAt: now, expiresAt,
    })
    // Bounded memory: evict oldest outstanding plans (insertion order).
    while (this.clearPlans.size > CLEAR_PREVIEW_MAX_PLANS) {
      const oldest = this.clearPlans.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.clearPlans.delete(oldest)
    }
    const affectedSessionIds = scope === 'session' && sessionId && affectedSessions > 0 ? [sessionId] : []
    return {
      ok: true, scope, ...(scope === 'session' ? { sessionId } : {}),
      runtimeSessions: runtimeIds.length, storedSessions: storedIds.length, affectedSessions,
      affectedSessionIds, empty, willDelete: CLEAR_PREVIEW_WILL_DELETE, mayResumeCost: affectedSessions > 0,
      previewToken, expiresAt,
    }
  }

  /**
   * Execute a confirmed clear against the exact previewed plan. The token is
   * validated (exists, unexpired, same scope + sessionId) and removed from the
   * in-memory Map before any state is read or changed, so a replayed token —
   * even concurrently — is rejected and cannot clear twice. If the live target
   * set has any session outside the plan (or any affected session after an
   * empty preview), NOTHING is cleared: the old token is already burned and a
   * fresh preview is returned for re-confirmation. If the set only shrank,
   * only plan.targetIds ∩ currentIds is cleared (never an unplanned session,
   * never an unguarded scope=all). Only runtimes in that intersection are
   * aborted/dropped, and only stored entries in it are deleted. Synchronous
   * from token consumption onward: concurrent submits of one token cannot both
   * pass validation. Aborted/late responses stay blocked by the abort signal
   * plus the exact-runtime guard in runSummary/runBackfill.
   */
  private clearWithPreview(scope: ClearScope, sessionId: string | undefined, rawToken: unknown, now: number): ClearOutcome {
    if (typeof rawToken !== 'string' || rawToken.length === 0 || rawToken.length > 512) return { kind: 'invalid' }
    this.pruneClearPlans(now)
    const token = rawToken
    const plan = this.clearPlans.get(token)
    if (!plan) return { kind: 'invalid' }
    if (now >= plan.expiresAt) {
      this.clearPlans.delete(token)
      return { kind: 'invalid' }
    }
    const boundSessionId = scope === 'session' ? sessionId : undefined
    if (plan.scope !== scope || plan.sessionId !== boundSessionId) {
      // Using a token for another scope/session burns it; re-preview required.
      this.clearPlans.delete(token)
      return { kind: 'invalid' }
    }
    // Consume the plan before computing or clearing: single-use even if the
    // request below turns out to be a scope expansion.
    this.clearPlans.delete(token)

    const current = this.currentClearIds(scope, boundSessionId)
    const added: string[] = []
    if (plan.empty) {
      // An empty preview promised that nothing was affected; any affected
      // target appearing afterwards (even the bound session) was not previewed.
      for (const id of current.ids) added.push(id)
    } else {
      for (const id of current.ids) if (!plan.targetIds.has(id)) added.push(id)
    }
    if (added.length > 0) {
      // Scope grew or changed shape (including same-count different set):
      // clear nothing, keep the consumed old token dead, issue a fresh preview.
      return { kind: 'expanded', preview: this.issueClearPreview(scope, boundSessionId, now) }
    }

    const clearedIds = new Set<string>()
    for (const id of plan.targetIds) if (current.ids.has(id)) clearedIds.add(id)

    let clearedRuntimeSessions = 0
    for (const rt of Array.from(this.runtimes.values())) {
      if (!clearedIds.has(rt.sessionId)) continue
      try { rt.abort?.abort(new Error('runtime-rebuild')) } catch { /* ignore */ }
      rt.revokePeer?.();this.runtimes.delete(rt.sessionId)
      clearedRuntimeSessions += 1
    }
    for(const id of clearedIds)this.children.forget(id)
    this.usageBook.clear(clearedIds)
    const cleared = this.store.clearSessionIds(clearedIds)
    if(this.store.cacheIssue)return {kind:'storage-failed'}
    const removed = cleared.removed
    // A shrink is observable only when a previewed affected target disappeared;
    // an empty preview shrinking to nothing is not a reduction.
    const scopeReduced = plan.affectedSessions > 0 && current.ids.size < plan.targetIds.size
    return {
      kind: 'ok',
      result: {
        ok: true, removed, scope,
        ...(scope === 'session' ? { sessionId: boundSessionId } : {}),
        removedSessionIds: cleared.removedSessionIds, empty: removed === 0,
        clearedRuntimeSessions, plannedSessions: plan.targetIds.size,
        previewAffectedSessions: plan.affectedSessions, scopeReduced,
      },
    }
  }

  private buildDiagnosticsNow(): Record<string, unknown> {
    const now = Date.now()
    const sessions: SessionJourney[] = []
    const timeline: Record<string, Array<{ seq: number; type: string; time: number }>> = {}
    for (const rt of this.runtimes.values()) {
      if (!rt.hydrated) continue
      try {
        const state=rt.builder.snapshot(now),p=this.forSession(rt)
        sessions.push(p.factsOnly||p.aiParticipation==='local-only'?maskAiForFactsOnly(state,now):state)
        timeline[rt.sessionId] = rt.eventTimeline
      } catch { /* ignore */ }
    }
    return buildDiagnostics({
      pluginVersion: PLUGIN_VERSION, dshVersion: this.dshVersion, preferences: { ...this.prefs },
      sessions, eventTimeline: timeline, errors: this.errors, generatedAt: now,
    })
  }

  async handleHttp(req: IncomingMessage, res: ServerResponse, peer?:any): Promise<void> {
    const method = String(req.method ?? 'GET').toUpperCase()
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    let sub = url.pathname
    if (sub.startsWith(API_PREFIX)) sub = sub.slice(API_PREFIX.length) || '/'
    const send = (status: number, payload: unknown) => {
      if (res.writableEnded || res.destroyed) return
      const body = JSON.stringify(payload,sub==='/snapshot'||sub==='/evidence'?maskLegacyCommandField:undefined)
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(body)
    }
    try {
      if(this.verifyLiveProfile&&this.profileKey&&trustedProfileKey(this.ctx)!==this.profileKey){send(409,{ok:false,error:'宿主档案已变更；请在正确档案重新打开插件'});return}
      if(sub==='/command-evidence'){
        if(!this.commandRead){send(404,{code:'not-found'});return}
        if(method!=='GET'){send(405,{code:'read-method'});return}
        if(!owner(peer)){send(403,{code:'read-denied'});return}
        const s=parseCommandScope(url.searchParams);if(!s){send(400,{code:'read-scope'});return}
        const r=this.commandRead.read(s,peer,req.headers?.['x-dsv-lane-view'],req.headers?.['x-dsv-command-grant']);send(r.status,r.body);return
      }
      if(sub==='/collaboration/lanes'){
        if(method!=='GET'){send(405,{code:'lanes-method'});return}
        if(!owner(peer)){send(403,{code:'lanes-denied'});return}
        const ids=url.searchParams.getAll('sessionId')
        if(ids.length!==1||[...url.searchParams.keys()].some(k=>k!=='sessionId')||!ids[0]||ids[0].length>256){send(400,{code:'lanes-scope'});return}
        const rt=this.runtimes.get(ids[0])
        if(!rt||rt.identityConflict){send(409,{code:'lanes-stale'});return}
        try{const v=await this.laneViews.read(ids[0],req.headers?.['x-dsv-lane-view'],peer,(r,id,at)=>this.children.peekLaneReceipt(r,peer,id,at),rt.builder.roster)
          if(this.runtimes.get(ids[0])!==rt||rt.identityConflict||!this.laneViews.validTicket(ids[0],req.headers?.['x-dsv-lane-view'],peer)){send(409,{code:'lanes-stale'});return}
          send(200,v)
        }catch(e){send(e instanceof LaneReadError?e.status:503,{code:e instanceof LaneReadError?e.code:'lanes-unavailable'})}
        return
      }
      if(method==='GET'&&(sub==='/preferences/defaults'||sub==='/preferences/session')){
        if(!owner(peer)){send(403,{ok:false,error:'需要当前宿主所有者授权'});return}
        if(!this.currentScope()){send(409,{ok:false,error:'未确认当前宿主配置档案；未加载其它档案的设置'});return}
        if([...url.searchParams.keys()].some(k=>k!=='sessionId'||sub==='/preferences/defaults')||url.searchParams.getAll('sessionId').length>1){send(400,{error:'设置范围由当前宿主确认，不能由请求指定其它身份'});return}
        if(sub==='/preferences/defaults'){try{send(200,{scope:'profile',...this.writerStatus(),preferences:this.scopes.view(this.legacyDefaults,undefined,true).prefs})}catch{send(409,{error:'设置记录不可用；未恢复为可生成状态'})};return}
        const id=url.searchParams.get('sessionId')??''
        if(!await this.verifiedForSettings(id,peer.signal)){send(409,{error:'无法核实该会话及其归属'});return}
        if(!owner(peer)||!this.currentScope()){send(403,{error:'授权或档案已变更'});return}
        try{send(200,{...this.scopes.detail(this.legacyDefaults,id),...this.writerStatus()})}catch{send(409,{error:'设置记录不可用'})};return
      }
      if (method === 'GET' && sub === '/health') {
        send(200, { ok: true, wireRevision:'r11.2', buildId:BUILD_ID, capabilities:{scopedPreferencesCAS:1,profileWriter:1,sessionSemanticOnce:1,aiParticipation:1}, pluginVersion: PLUGIN_VERSION, sessions: this.runtimes.size, preferences: safePreferences(this.prefs,peer) })
        return
      }
      if (method === 'GET' && sub === '/snapshot') {
        const sessionId = (url.searchParams.get('sessionId') ?? '').slice(0, 256)
        if (!sessionId) { send(400, { error: 'sessionId required' }); return }
        const now = Date.now()
        const snap = await this.handleSnapshot(sessionId, url.searchParams.get('panelOpen') === '1', now, peer,typeof req.headers?.['x-dsv-command-view']==='string'?req.headers['x-dsv-command-view']:undefined,typeof req.headers?.['x-dsv-semantic-read']==='string'?req.headers['x-dsv-semantic-read']:undefined,req.headers?.['x-dsv-reading-protocol']==='p026',req.headers?.['x-dsv-panel-intent']==='interact')
        send(200, snap)
        return
      }
      if (method === 'GET' && sub === '/evidence') {
        const sessionId = (url.searchParams.get('sessionId') ?? '').slice(0, 256)
        const unitId = (url.searchParams.get('unitId') ?? '').slice(0, 512)
        if (!sessionId || !unitId) { send(400, { error: 'sessionId and unitId required' }); return }
        const evidence = await this.handleEvidence(sessionId, unitId, Date.now(),peer)
        if (!evidence) { send(404, { error: 'unit not found' }); return }
        send(200, evidence)
        return
      }
      if(method==='GET'&&(sub==='/diagnostics'||sub==='/clear-preview')&&!owner(peer)){send(403,{ok:false,error:'需要当前宿主所有者授权'});return}
      if (method === 'GET' && sub === '/diagnostics') {
        send(200, this.buildDiagnosticsNow())
        return
      }
      if (method === 'GET' && sub === '/clear-preview') {
        const scope = parseClearScope(url.searchParams.get('scope'))
        if (!scope) { send(400, { error: 'invalid scope' }); return }
        const sessionId = (url.searchParams.get('sessionId') ?? '').slice(0, 256)
        if (scope === 'session' && !sessionId) { send(400, { error: 'sessionId required' }); return }
        send(200, this.issueClearPreview(scope, scope === 'session' ? sessionId : undefined, this.now()))
        return
      }
      if (method === 'POST') {
        // The current authenticated connection authorizes writes, never a previous panel's heartbeat
        // and never a role asserted by headers, a preference patch or a request body.
        if(!owner(peer)){send(403,{ok:false,error:'需要当前宿主所有者授权'});return}
        const body = await readJsonBody(req, 64 * 1024)
        if(!owner(peer)){send(403,{ok:false,error:'授权已撤回'});return}
        if(sub==='/semantic-trial/once'){
          const protocol:SemanticReadingProtocol|undefined=body?.action==='arm'&&(body.readingProtocol==='p026'||body.readingProtocol==='p025')?body.readingProtocol:undefined
          const keys=['action','sessionId','build','offer','ticket',...(protocol?['readingProtocol']:[])],ok=body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===keys.length&&keys.every(k=>Object.hasOwn(body,k))&&typeof body.sessionId==='string'&&body.sessionId.length<=256&&body.build===BUILD_ID&&typeof body.offer==='string'&&/^[0-9a-f]{36}$/.test(body.offer)&&typeof body.ticket==='string'&&/^[0-9a-f]{48}$/.test(body.ticket)&&(body.action==='arm'||body.action==='cancel')
          const rt=ok?this.runtimes.get(body.sessionId):undefined,now=this.now(),s=rt?this.trialScope(rt,peer,body.ticket,now):undefined
          if(rt&&body.action==='arm'&&rt.peer?.signal===peer.signal&&this.storyReader(rt)){
            send(409,{accepted:false,code:'story-normal-reader',reason:'当前使用正常过程解读，无需另外注册旧式概括。'});return
          }
          const checked=rt&&s&&(protocol!=='p026'||rt.p026Reader===peer.signal)&&(body.action!=='arm'||this.semanticOnce.canArm(rt,s,now,body.offer)&&await this.verifyTrialAnchor(s))?this.trialScope(rt,peer,body.ticket,this.now()):undefined
          if(rt&&checked&&protocol==='p026'){
            const blocked=this.readingBlock(rt)
            if(blocked){send(409,{accepted:false,code:'semantic-reading-blocked',reason:blocked});return}
          }
          if(!rt||!checked||!this.semanticOnce.decide(rt,checked,this.now(),body.offer,body.action,rt.builder.state.latestSeq,protocol)){send(409,{accepted:false,error:'当前会话、模型或试用状态已改变；未再次派发'});return}
          // A short public answer may have won the ordinary slot while the
          // user was opening the details. Close that registration locally now,
          // rather than leaving the interface waiting for a model it won't call.
          if(protocol&&!rt.scheduler.inFlight&&rt.summaryBaseSeq===rt.builder.state.latestSeq){
            const at=this.now(),j=rt.builder.snapshot(at),registered=this.semanticOnce.get(rt)
            if(registered&&(this.existingPublicAnswer(rt,j)||protocol==='p026'&&this.localReadingOutcome(rt,j,true))&&this.semanticOnce.begin(rt,registered,checked,at,j.latestSeq,()=>{})&&this.semanticOnce.coveredLocally(rt,registered,checked,at)){
              send(200,{accepted:true,state:'covered-locally'});return
            }
          }
          send(200,{accepted:true,state:body.action==='arm'?'armed':'cancelled'});return
        }
        // Public model metadata belongs to this authenticated host/profile, not a
        // conversation. Opening settings must not read or materialize any session.
        if(sub==='/models/list'){
          const sid=typeof body?.sessionId==='string'?body.sessionId:''
          if(sid&&(!this.preferencesPermit(this.preferencesForId(sid))||!await this.verifiedForSettings(sid,peer.signal)||!owner(peer)||!this.preferencesPermit(this.preferencesForId(sid)))){send(409,{ok:false,state:'unavailable',message:'当前会话策略或权限不允许模型目录探测'});return}
          const signal=AbortSignal.any([peer.signal,AbortSignal.timeout(12000)])
          let data=await listSummaryModels(this.ctx.get('llm'),body?.selection,signal,body?.providerFilter)
          if(body?.selection?.mode==='configured'&&owner(peer)&&!this.disposed&&(!sid||this.preferencesPermit(this.preferencesForId(sid)))){
            const slot=this.auxiliarySlot
            const ranked=await markAuxiliary(data,slot,AbortSignal.any([signal,AbortSignal.timeout(1800)]))
            if(!this.disposed&&slot===this.auxiliarySlot&&!signal.aborted)data=ranked
          }
          if(!owner(peer)||sid&&!this.preferencesPermit(this.preferencesForId(sid))){send(403,{ok:false,error:'授权已撤回'});return}
          send(200,{...data,scope:sid?'session-model-metadata':'profile-model-metadata'});return
        }
        if(sub==='/models/check' && (body?.sessionId===undefined || body.sessionId==='')){
          const sel=body?.selection??{mode:'follow'}
          const data=sel?.mode==='follow'
            ?{ok:false,state:'no-session',message:'跟随当前会话需要先打开一个会话。未核实模型，未发起生成。'}
            :await checkSummaryModel(this.ctx.get('llm'),sel,undefined,AbortSignal.any([peer.signal,AbortSignal.timeout(12000)]))
          if(!owner(peer)){send(403,{ok:false,error:'授权已撤回'});return}
          send(200,{...data,scope:'profile-model-metadata'});return
        }
        if(sub==='/models/trial/cancel'){
          const sid=typeof body?.sessionId==='string'?body.sessionId:'',id=body?.trialId,rt=this.runtimes.get(sid)
          if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(id)){send(400,{ok:false,error:'测试标识无效'});return}
          if(!rt||rt.peer?.signal!==peer.signal){send(403,{ok:false,error:'测试不属于当前会话或窗口'});return}
          const target=rt.activeTrial
          if(target?.id===id&&target.peer===peer.signal)target.ctl.abort(new Error('trial-cancelled'))
          else{const map=rt.cancelledTrials??=new Map();map.set(id,{peer:peer.signal,at:this.now()});if(map.size>32)map.delete(map.keys().next().value!)}
          send(200,{ok:true,matched:target?.id===id&&target.peer===peer.signal});return
        }
        if(!this.writable()&&!['/models/check','/panel/leave'].includes(sub)){send(409,{ok:false,code:'profile-writer-busy',error:this.writerStatus().readOnlyReason});return}
        if(sub==='/budget'||sub==='/models/check'||sub==='/models/trial'||sub==='/models/resume'){
          const sessionId=typeof body?.sessionId==='string'?body.sessionId.slice(0,256):''
          if(!sessionId){send(400,{error:'sessionId required'});return}
          const rt=await this.ensureRuntime(sessionId,this.now())
          if (rt.hydrationThrough !== undefined) throw new HistoryUnavailable()
          if(!owner(peer)){send(403,{ok:false,error:'授权已撤回'});return}
          try{
            if((sub==='/budget'||sub==='/models/trial'||sub==='/models/resume')&&!this.trustedSession(rt)){send(409,{ok:false,accepted:false,reason:'宿主未确认此会话及预算归属，未调用模型'});return}
            if(sub==='/budget'){if(this.children.unverifiedDelegated(rt.sessionId,rt.serverHeader)){send(409,{ok:false,reason:'子任务归属未能核实，请从主任务设置预算'});return}const prev=this.budget(rt).outputLimit;const data=this.usageBook.setLimit(this.rootId(rt),body.outputLimit,this.legacy(rt));if(prev!==data.budget.outputLimit){for(const v of this.runtimes.values())if(this.rootId(v)===this.rootId(rt)){this.invalidateMeasurement(v);if(v.requestKind==='trial')v.abort?.abort(new Error('trial-budget-changed'))}}rt.admission=undefined;if(data.budget.stopped)this.children.preempt(this.rootId(rt));send(200,{ok:true,...data});return}
            const sel=normalizeSummaryModel(body.selection??this.forSession(rt).summaryModel??{mode:'follow'})
            // Directory / capability-only probes do not invoke stream and never carry session content.
            if(sub==='/models/check'){
              if(!this.preferencesPermit(this.forSession(rt))){send(409,{ok:false,state:'unavailable',message:'当前会话策略不允许模型探测'});return}
              const probed=await checkSummaryModel(this.ctx.get('llm'),sel,rt.builder.modelInfo??{},AbortSignal.any([peer.signal,AbortSignal.timeout(12000)]))
              if(!owner(peer)||!this.preferencesPermit(this.forSession(rt))){send(403,{ok:false,error:'授权已撤回'});return}
              if(settingSame(sel,this.forSession(rt).summaryModel??{mode:'follow'})&&rt.narrativeCaps?.modelKey&&rt.narrativeCaps.modelKey!==probed.modelKey)this.invalidateMeasurement(rt)
              if(probed.thinkingControl!==undefined&&sel.mode==='local'){
                const route=this.controlRoute({provider:'local-'+sel.protocol,model:sel.model,destination:sel.baseUrl})
                const recent=rt.successfulTrial?.controlRoute===route&&rt.successfulTrial.peerSignal===peer.signal
                if(!recent){const data={...probed,ok:false,state:'quality-required',message:CONTROL_QUALITY_MESSAGE};if(settingSame(sel,this.forSession(rt).summaryModel??{mode:'follow'}))rt.modelStatus=data;send(200,data);return}
              }
              send(200,probed);return
            }
            if(sub==='/models/resume'){
              const pr=body.protocol
              if(!['summary','child-selection','self-check'].includes(pr)||body.confirmed!==true){send(409,{ok:false,message:'请明确选择协议并确认恢复'});return}
              if(!owner(peer)||rt.peer?.signal!==peer.signal){send(403,{ok:false,message:'当前可见面板授权已撤回'});return}
              if(JSON.stringify(sel)!==JSON.stringify(this.forSession(rt).summaryModel??{mode:'follow'})){send(409,{ok:false,message:'请先选择要恢复的确切路线'});return}
              const rid=this.choiceRoute(rt,sel,pr);if(!rid){send(409,{ok:false,message:'路线身份未确认'});return}
              const routePause=this.routes.resume(rid,pr)
              if(sel.mode==='local')this.revokeControlPermits(this.controlRoute({provider:'local-'+sel.protocol,model:sel.model,destination:sel.baseUrl}))
              if(pr==='child-selection')this.children.resume(this.rootId(rt))
              rt.cooldownUntil=0;rt.scheduler.clearPending();rt.summaryBaseSeq=rt.builder.state.latestSeq
              send(200,{ok:true,routePause,message:'路线限制已解除；未发送模型请求，原预算继续有效'});return
            }
            if(body.confirmed!==true){send(409,{error:'试生成将调用选定模型，请显式确认'});return}
            if(!owner(peer)||rt.peer?.signal!==peer.signal){send(403,{ok:false,error:'授权已撤回'});return}
            if(this.usageBook.get(this.rootId(rt)).active||this.trialBusy.has(this.rootId(rt))||rt.scheduler.inFlight){send(409,{ok:false,accepted:false,message:'已有概括或核销正在进行，请稍后再试'});return}
            if(body.mode!==undefined&&body.mode!=='quality'&&body.mode!=='protocol'&&body.mode!=='capability'){send(400,{ok:false,message:'未知试生成模式'});return}
            const trialId=body.trialId
            if(trialId!==undefined&&(typeof trialId!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(trialId))){send(400,{ok:false,error:'测试标识无效'});return}
            const cancelled=trialId?rt.cancelledTrials?.get(trialId):undefined
            if(cancelled&&cancelled.peer===peer.signal&&this.now()-cancelled.at<90_000){send(409,{ok:false,state:'cancelled',message:'测试已取消，未发出请求'});return}
            const transport=new AbortController(),closed=()=>{if(!res.writableEnded)transport.abort(new Error('trial-client-left'))}
            res.once?.('close',closed)
            if(res.destroyed||req.aborted)transport.abort()
            try{const answer=await this.trial(rt,sel,peer,body.mode==='quality'?'quality':body.mode==='capability'?'capability':'protocol',trialId,transport.signal);if(!res.destroyed)send(200,answer)}
            finally{res.off?.('close',closed)}
            return
          }catch(e){send(400,{ok:false,state:'unavailable',message:e instanceof Error?redactSecrets(e.message).slice(0,160):'请求失败'});return}
        }
        if(sub==='/preferences/confirmation'){
          if(!this.currentScope()||!owner(peer)){send(409,{ok:false,code:'preferences-read-required',error:'当前档案或所有者授权无法核实'});return}
          if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['scope','sessionId','patch','expected','reset'].includes(k))||!['profile','session'].includes(body.scope)||!body.expected||typeof body.expected!=='object'||Array.isArray(body.expected)){send(400,{ok:false,error:'确认范围或原设置无效'});return}
          const sid=body.scope==='session'?body.sessionId:undefined,reset=body.reset===true
          if(body.scope==='profile'&&(body.sessionId!==undefined||body.reset!==undefined)||body.scope==='session'&&(typeof sid!=='string'||!sid||sid.length>256)||reset&&body.patch!==undefined||!reset&&(!body.patch||typeof body.patch!=='object'||Array.isArray(body.patch))){send(400,{ok:false,error:'确认范围或修改内容无效'});return}
          if(sid!==undefined&&!await this.verifiedForSettings(sid,peer.signal)){send(409,{ok:false,code:'preferences-read-required',error:'无法核实当前会话及归属，请重新打开'});return}
          if(!owner(peer)||!this.currentScope()){send(403,{ok:false,error:'授权或档案已变更'});return}
          try{send(200,this.prepareFullConfirmation(peer,sid,body.patch,body.expected,reset))}
          catch(e){if(e instanceof FollowModelNotKnown){send(409,{ok:false,code:'participation-route-unknown',error:'尚未获知本会话跟随的 DSH 模型。请等待模型信息，或在设置中明确选择概括模型；本次未更改设置。'});return}
            send(409,{ok:false,code:e instanceof PreferenceConflict?e.code:'preferences-read-required',error:'无法核实本次模型路线、预算或原设置；请重新读取并确认，未修改设置'})};return
        }
        if(sub==='/preferences/session'||sub==='/preferences/session/reset'||sub==='/preferences/defaults'){
          if(!this.currentScope()){send(409,{error:'无法核实当前配置档案；未更改设置'});return}
          const reset=sub==='/preferences/session/reset'
          if(sub==='/preferences/defaults'){
            const enveloped=Object.hasOwn(body??{},'patch'),p=enveloped?body.patch:body,expected=enveloped?body.expected:undefined
            if(enveloped&&(Object.keys(body).some(k=>k!=='patch'&&k!=='expected'&&k!=='confirmed'&&k!=='confirmationScope')||expected===undefined)){send(409,{ok:false,code:'preferences-read-required',error:'请重新读取档案设置后再提交'});return}
            try{checkedPreferencePatch(p,'profile')}catch{send(400,{error:'无效的个人档案默认设置，未更改'});return}
            if(Object.hasOwn(p,'cacheRetention')&&(enveloped||p.cacheRetention!==this.prefs.cacheRetention)){
              if(!enveloped||body.confirmed!==true||Object.keys(p).length!==1||!expected||Object.keys(expected).length!==1||expected.cacheRetention!==this.prefs.cacheRetention){send(409,{ok:false,code:body.confirmed?'preferences-conflict':'preferences-read-required',error:'缓存策略需要单独确认且原值仍应匹配；未更改数据'});return}
              const preferences=await this.setPreferencesFromBody(p,false);send(200,{scope:'profile',preferences,...this.writerStatus()});return
            }
            try{const proof=this.consumeFullConfirmation(peer,undefined,p,expected,false,body.confirmed,body.confirmationScope);const preferences=await this.setPreferencesFromBody(p,true,expected,!!proof,proof?.witness,proof?.routes);send(200,{scope:'profile',preferences,...this.writerStatus()})}
            catch(e){send(409,e instanceof PreferenceConflict?{ok:false,code:e.code,error:e.message}:{error:'未能安全保存个人档案默认设置，请重新读取'})};return
          }
          if(!body||typeof body.sessionId!=='string'||!body.sessionId||body.sessionId.length>256){send(400,{error:'需要明确的会话'});return}
          if(Object.keys(body).some(k=>k!=='sessionId'&&k!=='expected'&&k!=='confirmed'&&k!=='confirmationScope'&&k!==(reset?'confirmed':'patch'))){send(400,{error:'请求包含不属于本对话偏好操作的字段'});return}
          if(reset&&body.confirmed!==true){send(409,{error:'请确认只恢复本对话偏好，不会清除缓存或预算'});return}
          try{if(!reset)checkedPreferencePatch(body.patch,'session',true)}catch{send(400,{error:'该偏好不能在单一会话内修改，未保存'});return}
          const sid=body.sessionId
          if(!await this.verifiedForSettings(sid,peer.signal)){send(409,{error:'无法核实该会话及其归属'});return}
          if(!owner(peer)||!this.currentScope()){send(403,{error:'授权或档案已变更'});return}
          try{
            const rt=this.runtimes.get(sid),before=this.scopes.view(this.legacyDefaults,sid,true).prefs
            const oldAllowed=rt?this.fullRoutePermitted(rt):false,proof=this.consumeFullConfirmation(peer,sid,body.patch,body.expected,reset,body.confirmed,body.confirmationScope)
            const held=proof?.remember?[...this.runtimes.values()].filter(v=>v!==rt&&!this.fullRoutePermitted(v)):[]
            this.scopes.setSession(this.legacyDefaults,sid,body.patch,this.now(),reset,body.expected,!!proof,proof?.witness,proof?.routes,proof?.remember)
            for(const other of held)if(this.fullRoutePermitted(other))this.suppressionOnNewFullGrant(other)
            const after=this.scopes.view(this.legacyDefaults,sid,true).prefs
            if(rt){this.afterPreferenceChange(rt,before,after,true);if(proof&&!oldAllowed&&this.fullRoutePermitted(rt))this.suppressionOnNewFullGrant(rt)}
            if(before.aiParticipation!==after.aiParticipation||(!before.paused&&after.paused)||(!before.factsOnly&&after.factsOnly)||before.childSummaryMode!==after.childSummaryMode){
              // Child batch may belong to a parent even before this child has a runtime.
              this.children.preempt(this.children.rootOf(sid)??sid)
            }
            send(200,{...this.scopes.detail(this.legacyDefaults,sid),...this.writerStatus()})
          }catch(e){send(409,e instanceof PreferenceConflict?{ok:false,code:e.code,error:e.message}:{error:'会话偏好未能安全保存，请重新读取'})};return
        }
        if (sub === '/preferences') {
          const enveloped=Object.hasOwn(body??{},'patch'),payload=enveloped?body.patch:body,expected=enveloped?body.expected:undefined
          if(enveloped&&(!expected||typeof expected!=='object'||Object.keys(body).some(k=>!['patch','expected','confirmed','confirmationScope'].includes(k)))){send(409,{ok:false,code:'preferences-read-required',error:'请重新读取并确认原设置'});return}
          if(this.paidPrefs&&Object.hasOwn(payload??{},'cacheRetention')&&payload.cacheRetention!==this.prefs.cacheRetention&&expected?.cacheRetention!==this.prefs.cacheRetention){send(409,{ok:false,code:expected?'preferences-conflict':'preferences-read-required',error:'缓存保留方式未核对；请重新读取，未更改历史数据'});return}
          if(Object.hasOwn(payload??{},'summaryModel')){try{normalizeSummaryModel(payload.summaryModel)}catch{send(400,{error:'无效的概括模型，已保留原选择'});return}}
          const guarded=expected?Object.fromEntries(Object.entries(expected).filter(([k])=>k!=='cacheRetention')):undefined
          try{const proof=enveloped?this.consumeFullConfirmation(peer,undefined,payload,guarded,false,body.confirmed,body.confirmationScope):undefined;const preferences = await this.setPreferencesFromBody(payload,false,guarded,!!proof,proof?.witness,proof?.routes);send(200, { preferences:safePreferences(preferences,peer) })}
          catch(e){if(e instanceof PreferenceConflict){send(409,{ok:false,code:e.code,error:e.message});return}throw e}
          return
        }
        if (sub === '/catchup/ack') {
          const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.slice(0, 256) : ''
          const toSeq = typeof body?.toSeq === 'number' && Number.isFinite(body.toSeq) ? Math.max(0, Math.floor(body.toSeq)) : undefined
          if (!sessionId) { send(400, { error: 'sessionId required' }); return }
          const rt = await this.ensureRuntime(sessionId, Date.now())
          if (rt.hydrationThrough !== undefined) throw new HistoryUnavailable()
          // P022: an acknowledgement confirms only the displayed range. If a
          // newer pending catch-up (larger toSeq) appeared while this ack was
          // in flight, keep the unconfirmed remainder instead of clearing it.
          // A missing/non-numeric toSeq keeps the legacy "dismiss banner"
          // behaviour; a numeric toSeq at/above the pending range consumes it.
          const pending = rt.pendingCatchUp
          if (pending && toSeq !== undefined && toSeq < pending.toSeq) {
            const from = Math.max(toSeq, pending.fromSeq)
            const rem = from < pending.toSeq
              ? computeCatchUp(rt.builder.snapshot(Date.now()), from, pending.awayMs, Date.now())
              : null
            rt.pendingCatchUp = rem
          } else {
            rt.pendingCatchUp = null
          }
          if (toSeq !== undefined) rt.builder.state.lastSeenSeq = Math.min(rt.builder.state.latestSeq, Math.max(rt.builder.state.lastSeenSeq, toSeq))
          rt.builder.state.lastSeenAt = Date.now()
          this.store.put(sessionId, rt.builder.snapshot(Date.now()))
          send(200, { ok: true })
          return
        }
        if (sub === '/re-summary') {
          const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.slice(0, 256) : ''
          if (!sessionId) { send(400, { error: 'sessionId required' }); return }
          const now = Date.now()
          const rt = await this.ensureRuntime(sessionId, now)
          if (rt.hydrationThrough !== undefined) throw new HistoryUnavailable()
          if (!this.gateOpen(rt, now)||!owner(peer)||rt.peer?.signal!==peer.signal) {
            const reason = !this.forSession(rt).firstRunNoticeAck ? '请先确认首次使用提示'
              : this.forSession(rt).aiParticipation==='local-only' ? '本地整理不调用模型' : !this.fullRoutePermitted(rt) ? '当前AI 主导的模型路线尚未确认，请重新核对确认' : (this.forSession(rt).factsOnly || this.forSession(rt).paused) ? '当前处于只看事实或暂停解读状态'
                : '过程面板未打开或已离开；仅在你正在查看该会话时允许概括'
            send(409, { error: reason, accepted: false, reason }); return
          }
          // A hard stop survives toggling display or resuming generation. For
          // the current product tell the real lasting reason, not a 3s throttle
          // which would invite a pointless retry. Never mutate its allowance.
          if(rt.p026Reader===peer.signal||this.forSession(rt).aiParticipation!==undefined){const b=this.budget(rt);if(b.stopped){
            const reason=b.reason==='output-limit'?'已达到这项任务的输出额度，没有生成新解读。':
              b.reason==='unknown-request-limit'?'多次请求未报告用量。为避免费用继续增加，已停止生成。':
              b.reason==='interrupted-unsettled'?'上一次请求的用量尚未结清，暂不生成新解读。':
              b.reason==='unverified-session'||b.reason==='unverified-child-root'?'还不能确认这项任务的归属，没有生成新解读。':
              b.reason==='profile-writer-unavailable'?'当前设置只读，没有生成新解读。':'暂时无法核对用量，没有生成新解读。'
            send(409,{accepted:false,code:'summary-budget-stopped',budgetReason:b.reason,reason});return
          }}
          if (rt.scheduler.inFlight) { send(409, { error: '正在概括中，请稍候', accepted: false, reason: '正在概括中，请稍候' }); return }
          if(this.children.preempt(this.rootId(rt))||this.usageBook.get(this.rootId(rt)).active){
            const reason='已有概括正在运行或停止，待本次用量核销后再试';send(409,{error:reason,accepted:false,reason});return
          }
          if (rt.cooldownUntil > now) {
            const reason = `失败后冷却中，请 ${Math.ceil((rt.cooldownUntil - now) / 1000)} 秒后再试`
            send(429, { error: reason, accepted: false, reason }); return
          }
          if (rt.scheduler.lastCallAt !== undefined && now - rt.scheduler.lastCallAt < 3000) {
            const reason = '刚刚发起过概括，请 3 秒后再试'
            send(429, { error: reason, accepted: false, reason }); return
          }
          // Backfill shares the single-flight lock but deliberately does not
          // consume the live refresh-interval slot; it is still a paid call,
          // so the manual trigger must keep the same 3s spacing from it too.
          if (rt.lastBackfillAt > 0 && now - rt.lastBackfillAt < MIN_MERGE_MS) {
            const reason = '刚刚发起过概括，请 3 秒后再试'
            send(429, { error: reason, accepted: false, reason }); return
          }
          const rid=this.choiceRoute(rt,this.forSession(rt).summaryModel,'summary')
          if(rid&&this.routes.state(rid,'summary').paused){send(409,{accepted:false,reason:'此路线已暂停，请先手动恢复'});return}
          const b=this.budget(rt)
          if(b.stopped){send(409,{accepted:false,reason:b.reason==='unverified-session'||b.reason==='unverified-child-root'?'宿主未确认主任务归属，未调用模型':b.reason==='storage-unavailable'?'用量账本不可用，未调用模型':'本次主任务输出预算已用尽，请先调整预算'});return}
          // A physical request may still be ruled out by profile/route/JSON/budget admission.
          // Acknowledge only after that gate, not after generation; the UI remains responsive for slow models.
          const sent=await new Promise<boolean>(resolve=>{void this.runSummary(rt,now,true,()=>resolve(true)).then(()=>resolve(false),()=>resolve(false))})
          if(!sent){const reason=rt.builder.state.summaryError??rt.admission?.message??'当前条件未允许该概括，未发出请求';send(409,{accepted:false,error:reason,reason});return}
          send(200, { accepted: true })
          return
        }
        if (sub === '/panel/leave') {
          if(typeof body?.sessionId==='string'){this.laneViews.release(body.sessionId,peer);this.commandRead?.clear(body.sessionId,peer)}
          const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.slice(0, 256) : ''
          if (!sessionId) { send(400, { error: 'sessionId required' }); return }
          if(this.pendingPanelPolls.get(sessionId)?.signal===peer.signal)this.pendingPanelPolls.delete(sessionId)
          const rt = this.runtimes.get(sessionId)
          if(rt?.passiveHandoff&&(rt.passiveHandoff.displaced===peer.signal||rt.peer?.signal===peer.signal))rt.passiveHandoff=undefined
          // A delayed leave from an earlier owner window revokes its own lane ticket above,
          // never the newer owner's visible lease, child observations, trial or in-flight request.
          if (rt && rt.peer?.signal===peer.signal) {
            rt.revokePeer?.();rt.revokePeer=undefined;rt.peer=undefined;rt.successfulTrial=undefined
            rt.lastPanelPollAt = 0
            this.releasePanel(rt)
          }
          send(200, { ok: true })
          return
        }
        if (sub === '/clear-cache') {
          const scope = parseClearScope(body?.scope)
          if (!scope) { send(400, { error: 'invalid scope' }); return }
          const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.slice(0, 256) : undefined
          if (scope === 'session' && !sessionId) { send(400, { error: 'sessionId required' }); return }
          const outcome = this.clearWithPreview(
            scope,
            scope === 'session' ? sessionId : undefined,
            body?.previewToken,
            this.now(),
          )
          if (outcome.kind === 'ok') { send(200, outcome.result); return }
          if(outcome.kind==='storage-failed'){send(503,{code:'storage-failed',error:'本地存档清理未确认，请检查存储状态。'});return}
          if (outcome.kind === 'expanded') {
            send(409, {
              error: CLEAR_PREVIEW_EXPANDED_MESSAGE,
              code: CLEAR_PREVIEW_EXPANDED_CODE,
              preview: outcome.preview,
            })
            return
          }
          send(409, { error: CLEAR_PREVIEW_INVALID_MESSAGE, code: CLEAR_PREVIEW_INVALID_CODE })
          return
        }
      }
      send(404, { error: 'not found' })
    } catch (e) {
      if(e instanceof HistoryUnavailable&&!res.headersSent){
        send(503,{code:'history-unavailable',error:'暂时无法读取这段对话的历史，请稍后重试。'})
        return
      }
      this.noteError(`http ${method} ${sub}`, e)
      if (!res.headersSent) send(500, { error: 'internal error' })
    }
  }
}

async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<any> {
  return await new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > maxBytes) { reject(new Error('body-too-large')); req.destroy(); return }
      chunks.push(buf)
    })
    req.on('end', () => {
      if (chunks.length === 0) { resolve({}); return }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new Error('invalid-json')) }
    })
    req.on('error', (e) => reject(e))
  })
}

/**
 * Recover the sequence covered by a persisted `lastSeqHash` for older state
 * files written before `lastSeqHashSeq` existed. The signature format embeds
 * `firstSeq:lastSeq:eventCount:...`, so the second field is the hash anchor.
 * Returns undefined for malformed/tampered hashes (callers then fall back to
 * `lastSeenSeq` and the signature check fails closed).
 */
function seqHashAnchor(hash: string | undefined): number | undefined {
  if (typeof hash !== 'string') return undefined
  const match = /^\d+:(\d+):\d+:/.exec(hash)
  if (!match) return undefined
  const seq = Number(match[1])
  return Number.isFinite(seq) ? seq : undefined
}

/** `只看事实` is enforced server-side: no AI prose, role, topic or waypoint text reaches the browser. */
function maskAiForFactsOnly(journey: SessionJourney, now: number): SessionJourney {
  for (const turn of journey.turns) {
    for (const unit of turn.units) delete unit.ai
    turn.stats.ruledOutCount=0;turn.stats.detourCount=0;turn.stats.tangentCount=0
    if (turn.waypoint?.isAiGenerated) turn.waypoint = undefined
    turn.isTopicReset = false
    delete turn.topicResetReason
    delete turn.topicResetCoveredSeq
    delete turn.shiftFromPrev
  }
  if(journey.rootGoal.isAiRefined)journey.rootGoal={text:journey.turns[0]?.userPromptBrief??'',isAiRefined:false,updatedAt:journey.rootGoal.updatedAt}
  delete journey.semanticNarrative
  delete journey.activeHeadlineProvenance
  journey.activeHeadline = undefined
  journey.activeDetail = undefined
  journey.activeNext = undefined
  journey.activeHeadlineSource = 'fact'
  journey.activeHeadlineUpdatedAt = undefined
  journey.activeHeadlineCoveredSeq = undefined
  const alerts = computeAlerts(journey, now)
  journey.alerts = alerts
  journey.activeAlert = pickPrimaryAlert(alerts)
  return journey
}
