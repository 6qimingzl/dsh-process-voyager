/**
 * Shared, serialisable contracts for dsh-process-voyager.
 * v3.1 plan section 5 is the source of truth; optional fields below only add
 * display / scheduler metadata and never replace a planned field.
 */
import type { ModelNarrativeMode, NarrativeCapabilityEvidence } from './modelCapabilities.ts'

export type SummaryLevel = 'extreme' | 'high' | 'medium' | 'low'
export type RefreshIntervalSec = 10 | 20 | 30 | 60
export type CacheRetentionMode = 'follow_session' | 'ttl_count' | 'memory_only'

export type FishboneRole =
  | 'start' | 'spine' | 'unclassified' | 'support' | 'ruled_out'
  | 'detour' | 'tangent' | 'waypoint' | 'topic_reset' | 'goal'

export type UnitBranchRole = 'spine' | 'unclassified' | 'support' | 'ruled_out' | 'detour' | 'tangent'

export type RunStatus =
  | 'thinking' | 'waiting_tool' | 'waiting_background'
  | 'retrying' | 'waiting_user' | 'idle'
  | 'completed' | 'failed' | 'aborted'

export type ToolIntentCategory =
  | 'read' | 'search' | 'edit' | 'test' | 'build' | 'command'
  | 'web' | 'subagent' | 'ask_user' | 'other'

/**
 * Result-confirmed state of a structured file edit call.
 * - pending: call recorded, no result yet
 * - success: every requested target confirmed modified
 * - failed: tool error, or explicit per-file failure with no confirmed target
 * - partial: at least one target confirmed, and at least one failed/unconfirmed
 * - unknown: a result arrived, but it carries no evidence either way
 */
export type EditOutcome = 'pending' | 'success' | 'failed' | 'partial' | 'unknown'

/**
 * A9: per-failure recovery evidence. `error*` locates the failed call and its
 * sequence/step; `evidenceToolCallIds` / `evidence` locate the later explicit
 * success(es) that prove this failure was recovered. All fields are safe
 * structured facts: never raw commands, arguments, cwd, env or digests.
 */
export interface RecoveryEvidenceRef {
  toolCallId: string
  seq?: number
  stepId?: string
  startedAt?: number
  endedAt?: number
}

export interface UnitRecoveryItem {
  /** An exactly related later attempt, never proof of recovery. */
  neutralRetry?: { unitId:string;toolCallId:string }
  /** Newly verified exact cross-action proof; an unresolvable old cached assertion stays unconfirmed. */
  recoveryReceiptVersion?: 1
  /** Definite operation failure distinct from the tool transport error. */
  operationFailure?: OperationFailure
  /** Some legacy items use kind=failed_edit for a missing rather than a failed receipt. */
  editTargetOutcome?: 'failed' | 'unconfirmed'
  /** Failed tool call, when the item maps to one observed call. */
  errorToolCallId?: string
  errorSeq?: number
  errorStepId?: string
  errorStartedAt?: number
  errorEndedAt?: number
  kind: 'tool_error' | 'failed_edit'
  /** Safe normalized target label (path / short summary), never raw command text. */
  target?: string
  recovered: boolean
  /** Later successful calls that prove this item recovered. */
  evidenceToolCallIds: string[]
  /** Same evidence with sequence/step location for direct UI jumps. */
  evidence?: RecoveryEvidenceRef[]
  /** How the link was established (never emitted as raw identity). */
  link?: 'explicit_retry' | 'same_action'
}

/** Local command-receipt states. `returned-unknown` means the tool returned but no
 * exit marker proves what the command did; `failed-protocol` is an explicit tool
 * error without any exit marker. Only `exit-zero` licenses command success. */
export type CommandReceiptState =
  | 'pending' | 'unknown' | 'no-start' | 'running-background' | 'timed-out'
  | 'signalled' | 'stopped' | 'exit-zero' | 'exit-nonzero' | 'returned-unknown' | 'failed-protocol'
export type TerminalReceiptKind = 'exit-code' | 'persistent-exit' | 'signal' | 'timeout' | 'stopped' | 'background' | 'none'
/**
 * Bounded local-only facts captured from a verified shell runner's complete result
 * text. Only a terminal class, exit code, flags and explicit test totals are kept:
 * never raw output, a full command or environment data.
 */
export interface ToolCommandReceipt {
  conflictingExit?:boolean
  terminal: TerminalReceiptKind
  terminalMarker: boolean
  /** A tool/protocol truncation marker, not the model or a shortened UI display. */
  outputTruncated?: boolean
  exitCode?: number | null
  timedOut?: boolean
  signal?: string
  stopped?: boolean
  background?: boolean
  /** Tool-protocol error flag at result time; this is not a command outcome by itself. */
  isError?: boolean
  /** Explicit runner/launch failure text (e.g. command not found / spawn ENOENT). */
  noStart?: boolean
  /** Complete caller cancellation (AbortError/ABORTED/APPROVAL_CANCELLED or killed job). */
  cancelled?: boolean
  /** Background job settled `failed` (infrastructure/producer failure, not a nonzero exit code). */
  jobFailure?: boolean
  /** P022: event seq of the authoritative background `job/settled` terminal. */
  settledSeq?: number
  /** Explicit totals only; a single TAP case ordinal is never a total. */
  failed?: number
  passed?: number
  sawFailedCase?: boolean
  sawPassedCase?: boolean
  nonExecuting?: boolean
  beforeCases?: boolean
}
export type ApprovalState = 'pending' | 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | 'unknown' | 'conflict'
/** Approval requests/decisions reliably linked to one tool call by exact callId. */
export interface ToolApprovalFacts {
  pending: boolean
  states: ApprovalState[]
  requestCount: number
}

// Bounded, independently admitted native member notice. The launch tool's
// result remains distinct from these later notices. No child ID, body or name.
export interface CoordinationNotice {
  seq: number
  round: number
  /** First round: admitted launch receipt; later rounds: preceding sent-message
   * receipt. The latter does not attest a restart or a member reply. */
  activationSeq: number
  state: 'completed'|'failed'|'cancelled'|'ended-unknown'
}
export interface ToolActivity {
  coordinationNotices?: CoordinationNotice[]
  coordinationNoticesTruncated?: true
  coordination?: 'launch'|'started'|'ended'|'stopped'|'query'|'send'|'wait'|'timeout'
  settledSeq?: number
  /** Already observed, allowlisted test basenames in this active mount only. No paths or command. */
  publicTestSubjects?:string[]
  toolCallId: string
  stepId: string
  turnId: string
  sessionId: string
  parentSessionId?: string // reserved for P4
  runId?: string // reserved for P4
  toolName: string
  intentCategory: ToolIntentCategory
  isStructuredFileEdit: boolean
  isRevertCommand?: boolean
  actionLabelZh: string
  targetPath?: string
  publicIntent?: true
  commandLabel?: string
  targetSummary?: string
  /** Requested target paths of this call (parsed from arguments, never proof of a write). */
  editedPaths?: string[]
  /** Outcome derived from the tool result; `pending` while the call is open. */
  editOutcome?: EditOutcome
  /** Targets confirmed as successfully modified by the result (evidence only). */
  confirmedEditedPaths?: string[]
  /** Targets explicitly reported as failed (tool error or per-file failure). */
  failedEditedPaths?: string[]
  batchId?: string
  /** Tool call record time. Not a claim about the exact execution start. */
  startedAt: number
  endedAt?: number
  isError?: boolean
  errorCode?: string
  /** Result-only relative locations. No search arguments or matching line bodies. */
  searchReceipt?: { locations: string[]; noMatch?: true }
  resultBrief?: string
  errorMessage?: string
  seq: number
  /** Public scoped receipt arrived, body unavailable. No success claim. */
  statusOnly?: boolean
  /** Turn closed without an individual result. A late result supersedes this. */
  closedWithoutResult?: boolean
  resultSeq?: number
  argumentsBrief?: string
  isBackground?: boolean
  /** Transient job metadata; omitted from exported diagnostics except status. */
  backgroundJobId?: string
  /** Structured local command receipt, captured at tool/result from the full text. */
  commandReceipt?: ToolCommandReceipt
  /** Local approval state linked by exact callId; absent when no reliable link exists. */
  approval?: ToolApprovalFacts
  unitId?: string
}

export interface RoleRevision {
  previousRole: UnitBranchRole
  newRole: UnitBranchRole
  reason: string // <= 35 chars
  revisedAt: number
  evidenceSeq: number
}

/** Provenance of one generated block; absence denotes retained historical interpretation. */
export interface SummaryProvenance {
  /** Normalized non-credential receiver identity; older caches may lack it. */
  destination?: string
  source: 'follow' | 'configured' | 'local'
  provider: string
  model: string
  language: string
  length: GenerationLength
  promptVersion: string
  coveredSeq: number
  /** R11.4.8: actual narrative contract, present on new light-mode summaries. */
  narrativeMode?: 'light' | 'full'
  /** R11.4.8: 1 basic light, 2 enhanced light, 3 full. */
  narrativeLevel?: 1 | 2 | 3
}
export interface AiUnitSummary {
  provenance?: SummaryProvenance
  /** True if the headline is a fact fallback, not generated prose. */
  headlineFromFacts?: boolean
  sourceModel: string
  promptVersion: string
  coveredSeq: number
  generatedAt: number
  role: UnitBranchRole
  attachToUnitId?: string
  groupWithPrevId?: string
  groupTitle?: string // <= 24 chars
  roleReason: string // <= 35 chars
  roleHistory?: RoleRevision[]
  extremeTitle: string // <= 16 chars
  highSummary: string // <= 40 chars
  mediumSummary: string // <= 100 chars
  lowPoints: string[] // 3..6 items, each <= 45 chars
  isDirectionChange?: boolean
  isDeadEnd?: boolean
  updatedAt?: number
  /**
   * R11.4.4: accepted prose whose full review could not be verified (e.g. an
   * unsupported role made the hit partial). It is displayable text, NOT a
   * coverage claim: `coveredSeq` is absent/undefined rather than 0.
   */
  coverageDeferred?: true
  /** Source cutoff for deferred prose only; never a coverage claim. */
  evidenceThroughSeq?: number
  /** Bounded fact fingerprint that produced the accepted-but-deferred text; unchanged
   * facts must not trigger another paid request, while new facts retry once. */
  acceptedFingerprint?: string
}

export interface IntentUnit {
  unitId: string
  turnId: string
  sessionId: string
  stepIds: string[]
  toolCallIds: string[]
  seqRange: [number, number]
  startedAt: number
  endedAt?: number
  status: RunStatus
  splitReason: 'phase_change' | 'error_or_revert' | 'max_steps' | 'max_duration' | 'turn_boundary'

  // deterministic facts (zero AI)
  factTitle: string
  /** Confirmed successful edit paths only (same as `fileChanges`). */
  fileChanges: string[]
  /** Requested edit targets of this unit, unique (including failed/unconfirmed ones). */
  editTargets?: string[]
  /** Targets explicitly reported as failed by a structured edit result. */
  failedEditTargets?: string[]
  /** Targets still pending or returned without success/failure evidence. */
  unconfirmedEditTargets?: string[]
  /** Structured edit calls that ended failed/partial (one count per tool call). */
  editFailureCount?: number
  /** Number of confirmed successful edit paths in this unit (unique). */
  editConfirmedCount?: number
  repeatedEditFiles: Record<string, number>
  errorCount: number
  retryCount: number
  hasUserWait: boolean
  waitMs: number
  importance: 'high' | 'normal' | 'low'

  /** Convenience copy built by the reducer; not a second source of truth. */
  tools?: ToolActivity[]

  /**
   * A9: derived per-failure recovery facts attached by `snapshot()` so the
   * serialized journey keeps the same recovery view on the client. Contains
   * only ids/labels/booleans (no command, cwd, args or identity digest).
   */
  recoveryEvidence?: UnitRecoveryItem[]

  // AI interpretation; absent -> unclassified/fact fallback
  ai?: AiUnitSummary
}

export interface TurnStats {
  durationMs: number
  stepCount: number
  toolCount: number
  errorCount: number
  retryCount: number
  ruledOutCount: number
  detourCount: number
  tangentCount: number
  repeatedEditCount: number
  /** Structured edit tool calls that ended failed/partial. */
  editFailureCount?: number
  /** Confirmed successful edit paths in this turn (unique, same as fileEditCounts keys). */
  confirmedEditCount?: number
}

export interface WaypointSummary {
  provenance?: SummaryProvenance
  /** True if the headline is a fact fallback, not generated prose. */
  headlineFromFacts?: boolean
  doneSummary: string // <= 80 chars
  filesChanged: string[]
  openIssues: string[] // 0..4
  /** The current list was constructed by the local fact reducer, not the model. */
  openIssuesFromFacts?: true
  shiftFromPrev?: string
  keyDecisions: string[] // 0..2, each <= 50 chars
  coveredSeq: number
  isAiGenerated: boolean
  /** Source cutoff for a partial waypoint. coveredSeq stays zero until independently covered. */
  evidenceThroughSeq?: number
  /**
   * True when a verified final visible answer arrived after this AI summary's
   * `coveredSeq`. The prose may predate the answer; openIssues are cleaned of
   * false "no final answer/summary" claims when the answer is applied.
   */
  stale?: boolean
}

export type ShiftFromPrev = 'continue' | 'adjust' | 'new_topic'

/** Independent remaining-work evidence; never derived from `!present`. */
export type RemainingWorkState = 'known' | 'unknown' | 'none'

export interface RemainingWorkFact {
  state: RemainingWorkState
  items: string[]
  /** Short evidence labels for transparency (e.g. `open_tool`, `failed_test`, `open_issues`). */
  basis?: string[]
}

/**
 * Bounded digest of the public final reply, used only by the deterministic
 * completion-state outcome summary. Admission already removed local-path link
 * destinations; an over-long reply keeps its opening conclusions and any
 * negation/limitation clauses so clipping can never turn "did not" into "did".
 * Never persisted in CachedJourney; rebuilt from the committed public append.
 */
export interface FinalReplyDigest {
  text: string
  /** Length of the complete normalised public reply before the length bound. */
  totalChars: number
  /** True when some middle content was omitted to fit the bound. */
  truncated: boolean
  /** Characters omitted from the complete reply (0 when not truncated). */
  omittedChars: number
}

/**
 * Verifiable final-answer fact of one turn, derived only from committed
 * events. `present` is true only when the turn ended `completed` and its last
 * visible assistant text (reasoning and tool-call blocks excluded) was not
 * followed by tool work or left with pending tools.
 */
export interface FinalAnswerFact {
  present: boolean
  /** Explicit alias of `present`: a verified final visible reply exists. */
  hasReply?: boolean
  /** Seq/time of the last visible assistant text candidate (even when not final). */
  seq?: number
  time?: number
  /** Redacted short excerpt of the visible text (<= 160 chars). */
  excerpt?: string
  /** Length of the normalized visible text in chars (before redaction/truncation). */
  chars?: number
  /**
   * Bounded, path-free digest of the complete public reply for the
   * completion-state outcome summary. Present only when the reply was admitted
   * through the public append gate; never written to disk caches.
   */
  outcome?: FinalReplyDigest
  /** `completed` / `aborted` / ... or `active` / `incomplete` while not ended. */
  turnStatus?: string
  /** Whether the AI summary coverage reaches the reply seq (`coveredSeq >= seq`). */
  answerCovered?: boolean
  /** Event seq covered by the current summary (never a timestamp). */
  coverageSeq?: number
  /** Independent remaining-work evidence, derived from facts/issues, not `!present`. */
  remainingWork?: RemainingWorkFact
  /**
   * @deprecated Derived from `remainingWork.state === 'known'`, never `!present`.
   * Kept for older callers/tests.
   */
  hasUnfinishedWork?: boolean
}

export interface TurnJourney {
  /** Native, public, deduplicated material presentations. Not file writes or validation. */
  presentedMaterialCount?:number
  presentedMaterialThroughSeq?:number
  turnId: string
  turnIndex: number
  userPromptBrief: string
  /** From the latest admitted human append in this exact native turn. Never inferred from an older cached title. */
  publicUserGoal?:{text:string;seq:number;turnId:string;sessionId:string;truncated?:true}
  startedAt: number
  endedAt?: number
  endReason?: string
  /** True once a turn/end event or an inferred interruption closed this turn. */
  endRecorded?: boolean
  /** True when a turn/end event arrived without a usable reason.kind; never success. */
  endReasonMissing?: boolean
  isTopicReset: boolean
  topicResetReason?: string // <= 35 chars
  goalText?: string
  units: IntentUnit[]
  fileEditCounts: Record<string, number> // structured edits only
  consecutiveErrorCount: number
  stats: TurnStats
  waypoint?: WaypointSummary
  /** AI-only topic classification, filled by parser/reducer. */
  topicResetCoveredSeq?: number
  shiftFromPrev?: ShiftFromPrev
  /** Deterministic final-answer fact; not persisted in CachedJourney, rebuilt on replay. */
  finalAnswer?: FinalAnswerFact
}

/**
 * P022: bounded public user-goal trail. The full admitted public instruction is
 * digested before it is truncated for display, so two goals sharing their first
 * 80 characters can still be compared without retaining or re-reading the full
 * text. Never populated from AI prose, cached titles or an unauthorized/legacy
 * rootGoal. All entries belong to this session; displays truncate again.
 */
export interface PublicGoalEntry {
  text: string
  seq: number
  turnId: string
  sessionId: string
  digest?: string
  truncated?: true
}

export type ProcessAlertType =
  | 'waiting_user' | 'repeated_error' | 'repeated_edit' | 'retrying'
  | 'stalled' | 'long_wait' | 'detour_streak'

export interface ProcessAlert {
  type: ProcessAlertType
  severity: 'warn' | 'critical'
  message: string
  correctionPrompt?: string
  targetUnitId?: string
  since?: number
}

export interface CatchUpSnapshot {
  awayMs: number
  fromSeq: number
  toSeq: number
  newSpineCount: number
  newRuledOutCount: number
  newDetourCount: number
  filesChangedCount: number
  newErrorCount: number
  generatedAt: number
}

export interface SummaryUsageStats {
  callCount: number
  cacheHitCount: number
  failedCount: number
  tokenSource: 'actual' | 'estimated'
  inputTokens: number
  outputTokens: number
  lastCallDurationMs?: number
  lastError?: string
}

export interface RetryInfo {
  retry: number
  maxRetries?: number
  message?: string
  code?: string
  at: number
}

export interface SessionJourney {
  /** Optional transient checked v2 view; never a cache, receipt or scheduling watermark. */
  semanticNarrative?: import('./summarizer/semanticTypes.ts').SemanticSnapshot
  sessionId: string
  rootGoal: { text: string; isAiRefined: boolean; updatedAt: number }
  turns: TurnJourney[]
  activeStatus: RunStatus
  activeHeadline?: string
  activeDetail?: string
  activeNext?: string
  activeAlert?: ProcessAlert
  lastSeenSeq: number
  lastSeenAt: number
  lastSeqHash?: string
  coveredSeq: number
  latestSeq: number
  lastSummaryAt?: number
  usage: SummaryUsageStats
  childSessions?: Record<string, { parentSessionId: string; runId?: string; label: string; status: RunStatus }>
  schemaVersion: number
  promptVersion: string

  // optional display / runtime metadata
  live?: boolean
  activeUnitId?: string
  lastEventAt?: number
  lastActivityAt?: number
  alerts?: ProcessAlert[]
  activeHeadlineSource?: 'fact' | 'ai'
  activeHeadlineProvenance?: SummaryProvenance
  activeHeadlineUpdatedAt?: number
  activeHeadlineCoveredSeq?: number
  liveAttempt?: { attemptId: string; turn: number; step: number; reasoningChars: number; textChars: number; updatedAt: number } | null
  summaryInFlight?: boolean
  summaryError?: string
  retryInfo?: RetryInfo
  pendingConfirmation?: { kind: 'approval' | 'question'; label: string; since: number } | null
  /** A pending zero-cost catch-up; transient, never persisted. */
  catchUp?: CatchUpSnapshot | null
  /** P022: authoritative public goal trail for full-source comparison. */
  publicGoalTrail?: PublicGoalEntry[]
  modelLabel?: string
  /** True only while the latest turn has not ended. */
  turnActive?: boolean
}

/** The generator length is independent of the UI display level. */
export type GenerationLength = 'concise' | 'balanced' | 'detailed'
/** P028 R4: model participation is independent of route, output length and summary protocol. */
export type AiParticipation = 'local-only' | 'smart' | 'full'
export type ChildSummaryMode = 'on-open' | 'auto'
/** R11.4.8 narrative mode requested by the user/profile/session. Unset means auto. */
export type SummaryNarrativeMode = ModelNarrativeMode
export type NarrativeEffectiveMode = 'light' | 'full'
export type NarrativeLevel = 1 | 2 | 3
/** Only identifiers and loopback settings; never credentials. */
export type SummaryModelSelection =
  | { mode: 'follow' }
  | { mode: 'configured'; provider: string; model: string }
  | { mode: 'local'; protocol: 'ollama' | 'openai'; baseUrl: string; model: string; keepAliveMinutes?: number }

/**
 * R11.4.8 snapshot view of a capability test. It extends the pure evidence
 * record with UI-readable, bounded categories. Never contains prompts, raw
 * model output, paths or credentials. `stale` means the binding recorded at
 * test time no longer matches the current resolved route; only fresh evidence
 * can select light automatically.
 */
export interface NarrativeCapabilityView extends NarrativeCapabilityEvidence {
  stale?: boolean
  details?: string[]
  availability?: 'ok' | 'needs-confirm' | 'unavailable'
  speed?: 'fast' | 'normal' | 'slow' | 'unknown'
  chinese?: 'good' | 'fair' | 'review' | 'unknown'
  facts?: 'good' | 'partial' | 'fail' | 'unknown'
  classification?: 'usable' | 'fair' | 'not-applicable' | 'unknown'
}

/** The most recent real summary call under the active model/mode. */
export interface NarrativeLastRun {
  at: number
  kind: 'live' | 'closeout' | 'backfill' | 'manual'
  mode: 'light' | 'full'
  level: 1 | 2 | 3
  provider?: string
  model?: string
  adoption?: 'adopted' | 'partial' | 'rejected' | 'unchanged' | 'cancelled'
  structure?: 'valid' | 'invalid'
  facts?: 'pass' | 'partial' | 'fail' | 'not-assessed'
  inputTokens?: number
  outputTokens?: number
  tokenSource?: 'actual' | 'estimated'
  durationMs?: number
  outputBudget?: number | null
  budgetState?: 'hard' | 'soft' | 'unknown-hard-cap' | 'no-room'
}

/** Snapshot-only explanation of what the selected mode actually does now. */
export interface NarrativeStatus {
  /** Prospective policy for the latest turn; not an in-flight or last dispatched call. */
  planScope?: {phase:'live'|'closeout'|'backfill';length:'concise'|'balanced'|'detailed'}
  requested: SummaryNarrativeMode
  effective: NarrativeEffectiveMode
  level: NarrativeLevel
  /** Stable reason code; see host manager / modelCapabilities plan reasons. */
  autoReason: string
  thinking?: 'off-verified' | 'off' | 'on' | 'not-supported' | 'unknown'
  promptVersion?: string
  visibleTargetTokens?: number
  /** Actual per-call hard output cap admitted by planWireBudget; null when soft. */
  outputBudget?: number | null
  budgetState?: 'hard' | 'soft' | 'unknown-hard-cap' | 'no-room'
  degradedToFull?: boolean
  fallbackReason?: string
  capability?: NarrativeCapabilityView
  lastRun?: NarrativeLastRun
}

export interface SummaryModelStatus {
  source?: 'follow' | 'configured' | 'local'
  ok: boolean
  state: string
  message: string
  provider?: string
  model?: string
  destination?: string
  /** R11.4.8: actual effective narrative mode/level/capability state. */
  narrative?: NarrativeStatus
}

export interface SummaryModelProviderDetail {
  id:string
  label:string
  count:number
  state:'listed'|'empty'|'unavailable'|'timed-out'|'not-scanned'|'no-catalog'
}

export interface SummaryModelCatalog {
  providerDetails?: SummaryModelProviderDetail[]
  source: 'dsh' | 'local'
  models: { provider: string; model: string; label: string; loaded?: boolean; auxiliary?:true }[]
  providers: string[]
  state: string
  message: string
  destination?: string
}

export interface PluginPreferences {
  /** Old records without this field retain the existing value-gated smart strategy. */
  aiParticipation?: AiParticipation
  semanticAudit?: boolean
  generationLength?: GenerationLength
  /** R11.4.8 narrative mode; unset/auto keeps the historical full contract. */
  summaryMode?: SummaryNarrativeMode
  summaryModel?: SummaryModelSelection
  childSummaryMode?: ChildSummaryMode
  liveSummaryLevel: SummaryLevel
  fishboneSummaryLevel: SummaryLevel
  refreshIntervalSec: RefreshIntervalSec
  cacheRetention: CacheRetentionMode
  factsOnly: boolean
  paused: boolean
  firstRunNoticeAck: boolean
}

export const SESSION_PREFERENCE_KEYS=['semanticAudit','summaryModel','aiParticipation','generationLength','childSummaryMode','refreshIntervalSec','liveSummaryLevel','fishboneSummaryLevel','paused','factsOnly','summaryMode'] as const
export type SessionPreferenceKey=typeof SESSION_PREFERENCE_KEYS[number]
export type SessionPreferenceOverrides=Partial<Pick<PluginPreferences,SessionPreferenceKey>>
export type SessionPreferencePatch={ [K in SessionPreferenceKey]?: NonNullable<PluginPreferences[K]>|null }
export type SessionPreferenceExpected=Partial<Record<SessionPreferenceKey,{override:unknown;effective:unknown}>>
export interface SessionPreferenceView {confirmationScope?:string;expected?:SessionPreferenceExpected;readOnly?:boolean;readOnlyReason?:string;legacyCachePreserved?:boolean;scope:'session';sessionId:string;preferences:PluginPreferences;defaults:PluginPreferences;overrides:SessionPreferenceOverrides;overrideKeys:SessionPreferenceKey[];inheritedKeys:SessionPreferenceKey[]}
export interface DefaultPreferenceView {confirmationScope?:string;readOnly?:boolean;readOnlyReason?:string;legacyCachePreserved?:boolean;scope:'profile';preferences:PluginPreferences}

export const DEFAULT_AI_PARTICIPATION: AiParticipation = 'smart'
export const DEFAULT_GENERATION_LENGTH: GenerationLength = 'balanced'
// Effective profile/session preferences expose these defaults explicitly. Preserve absence
// in pre-profile storage for old wire/fixture compatibility; the production host requires a profile.
export const DEFAULT_PREFERENCES: PluginPreferences = {
  liveSummaryLevel: 'high',
  fishboneSummaryLevel: 'high',
  refreshIntervalSec: 20,
  cacheRetention: 'follow_session',
  factsOnly: false,
  paused: false,
  firstRunNoticeAck: false,
}

export const SCHEMA_VERSION = 1
export const PROMPT_VERSION = 'v1'

export type OperationFailure = 'exit-nonzero' | 'test-failed' | 'job-failed'
export interface EvidenceTool {
  closedWithoutResult?:boolean
  coordinationNotices?: CoordinationNotice[]
  coordinationNoticesTruncated?: true
  seq?:number
  step?:number
  /** Set by the host from this call’s own bounded receipt; not a transport error. */
  operationFailure?: OperationFailure
  /** Only the host, from this call’s own completion receipt, may assert this bit. */
  evidenceConfirmed?: boolean
  toolCallId: string
  toolName: string
  intentCategory: ToolIntentCategory
  actionLabelZh: string
  targetPath?: string
  commandLabel?: string
  targetSummary?: string
  startedAt: number
  endedAt?: number
  isError?: boolean
  errorCode?: string
  resultBrief?: string
  errorMessage?: string
  argumentsBrief?: string
  isBackground?: boolean
}

export interface EvidenceResponse {
  turnIndex?:number
  sessionId: string
  unitId: string
  factTitle: string
  role: FishboneRole
  roleReason?: string
  roleHistory?: RoleRevision[]
  reasoningText: string
  reasoningTruncated: boolean
  tools: EvidenceTool[]
  ai?: AiUnitSummary
  missing?: boolean
}

export interface SnapshotResponse {
  /** Dev-only scope and exact-repeat witnesses for this owner snapshot; IDs only, never a grant. */
  storyEvidence?:import('./story/stageEvidence.ts').StoryHostEvidence
  /** Ephemeral reviewed story; dev-only, owner GET only. Never cached or dispatched here. */
  storyProgressProof?:import('./semanticNoteProof.ts').ScopedNoteProof
  semanticReport?:import("./story/audit.ts").AuditReport
  retainedReadings?:{turnId:string;lines:import('./story/reading.ts').StoryLine[]}[]
  reviewedStoryDelivery?:import('./story/authorDelivery.ts').ReviewedStoryDelivery
  /** Hint only, never a credential. */
  cacheIssue?:'read'|'write'
  competingPanel?: true
  /** Owner-only canonical route verified against the current host decision. */
  summaryProvenanceDestination?:string
  /** Bounded policy reason code and optional deduplication key; never session prose. */
  canRememberRoute?:boolean
  participationDecision?:{reason:string;stageKey?:string}
  /** Client-attested same-build health result. Never a substitute for a host ticket. */
  hostBuildId?:string
  semanticTrialOnce?:import('./semanticOnceView.ts').SemanticOnceView
  /** Individual current human-surface sources; owner-scoped read only. Never persisted or sent to a provider. */
  semanticNoteProof?:import('./semanticNoteProof.ts').ScopedNoteProof
  semanticDelivery?:import('./summarizer/semanticRequest.ts').SemanticDelivery
  /** Local, deterministic reading. May cite only an already readable current
   * public update. Distinct from a provider response; never persisted or billed. */
  localReadingDelivery?:import('./summarizer/semanticRequest.ts').SemanticDelivery
  localReadingNoteProof?:import('./semanticNoteProof.ts').ScopedNoteProof
  /** Ephemeral, owner-peer and resident-root-bound; sent only on the active panel heartbeat. Never persisted. */
  readOnlyLaneTicket?:string
  /** Per-request presentation proof, never a capability to read history or execute. Omitted on passive or unverified views. */
  publicGoalView?:{v:1;build:string;sessionId:string;latestSeq:number;challenge:string;ownerEpoch:string;remainingMs:number}
  /** Active owner opt-in; ephemeral, no command or argument in the snapshot. */
  commandView?:{v:1;turnId:string;generation:string;remainingMs:number}
  /** Set by the local client when the mounted Host cannot attest the current capabilities. */
  hostCapabilityWarning?:string
  journey: SessionJourney
  preferences: PluginPreferences
  preferenceScope?:{confirmationScope?:string;expected?:SessionPreferenceExpected;readOnly?:boolean;readOnlyReason?:string;legacyCachePreserved?:boolean;kind:'session';overrideKeys:SessionPreferenceKey[];inheritedKeys:SessionPreferenceKey[];lockedKeys?:('paused'|'factsOnly')[]}
  serverNow: number
  panelActive: boolean
  hasAiConfig?: boolean
  routePause?: import('../host/routeControl.ts').RoutePause
  routePauses?: import('../host/routeControl.ts').RoutePause[]
  budgetAdmission?: import('../host/routeControl.ts').BudgetAdmission
  usageReport?: import('./usageLedger.ts').UsageReport
  modelStatus?: SummaryModelStatus
  children?: import('../host/subagents.ts').ChildPanelSnapshot
}

/** Compact disk cache: only AI interpretation and preferences-derived metadata. Facts rebuild from the log. */
export interface SavedReading {
  turnId:string
  goalSeq:number
  route:string
  through:number
  anchor:string
  lines:import('./story/reading.ts').StoryLine[]
}
export interface CachedJourney {
  readings?:SavedReading[]
  sessionId: string
  schemaVersion: number
  promptVersion?: string
  turns: Array<{
    turnId: string
    endedAt?: number
    /** Outcome kind persisted so a rewritten aborted/failed turn never adopts a completed AI waypoint. */
    endReason?: string
    waypoint?: WaypointSummary
    isTopicReset?: boolean
    topicResetReason?: string
    topicResetCoveredSeq?: number
    shiftFromPrev?: ShiftFromPrev
    units: Array<{ unitId: string; seqRange: [number, number]; ai?: AiUnitSummary }>
  }>
  usage?: SummaryUsageStats
  coveredSeq?: number
  lastSeenSeq?: number
  lastSeenAt?: number
  lastSummaryAt?: number
  lastSeqHash?: string
  /**
   * Sequence the `lastSeqHash` signature was computed up to (the latest event
   * applied when the cache was written). May be ahead of `lastSeenSeq`, e.g.
   * after a catch-up ack or a low-priority backfill request. Optional so older
   * state files still load; callers fall back to the anchor embedded in the hash.
   */
  lastSeqHashSeq?: number
  /** Host-only integrity metadata; never a source or a statement of model review. */
  cacheFactAnchor?:string
  /** Untrusted/obsolete cached content cannot trigger automatic reconciliation. */
  cacheReadOnlyThrough?:number
}

export type AiSummaryPatch = {
  units?: Array<{
    unitId: string
    role?: UnitBranchRole
    attachToUnitId?: string
    groupWithPrevId?: string
    groupTitle?: string
    roleReason?: string
    extremeTitle?: string
    highSummary?: string
    mediumSummary?: string
    lowPoints?: string[]
    isDirectionChange?: boolean
    isDeadEnd?: boolean
  }>
  roleUpdates?: Array<{
    unitId: string
    newRole: UnitBranchRole
    reason: string
    evidenceSeq?: number
  }>
  topicReset?: { isTopicReset: boolean; topicResetReason?: string }
  turnSummary?: {
    doneSummary?: string
    openIssues?: string[]
    keyDecisions?: string[]
    shiftFromPrev?: ShiftFromPrev
    isTopicReset?: boolean
    topicResetReason?: string
  }
  activeHeadline?: string
  activeDetail?: string
  activeNext?: string
}

// ---------------------------------------------------------------------------
// Shared factual outcome mapping (A1)
//
// A turn outcome is derived from committed facts only:
// - explicit terminal `endReason` (host semantics; `completed` only when the
//   host explicitly said completed);
// - otherwise active only when the journey says the current last turn is still
//   running and no terminal record exists;
// - anything else (missing end event, turn/end without a usable reason, a
//   restored/partial historical log) is `incomplete`, never success.
// ---------------------------------------------------------------------------

export type TurnOutcomeState = 'active' | 'incomplete' | 'completed' | 'failed' | 'aborted' | 'interrupted'

export interface TurnOutcomeFact {
  state: TurnOutcomeState
  /** Complete Chinese label, e.g. 已完成 / 已中止 / 已中断 / 失败 / 进行中（等待工具/执行中）. */
  label: string
  /** Compact label for titles/chips. */
  shortLabel: string
  /** Specific active phase label when state === 'active'. */
  activeLabel?: string
  /** True only for an explicit `completed` outcome. */
  completed: boolean
  /** True only for an explicit terminal outcome (not active/incomplete). */
  confirmed: boolean
  /** Raw explicit endReason when present. */
  endReason?: string
}

export interface TurnOutcomeInput {
  turnId?: string
  endedAt?: number
  endReason?: string
  endRecorded?: boolean
  endReasonMissing?: boolean
}

export interface TurnOutcomeJourney {
  turns?: ReadonlyArray<Pick<TurnJourney, 'turnId'>>
  turnActive?: boolean
  activeStatus?: RunStatus
}

const ACTIVE_STATUS_FACT_LABELS: Record<string, string> = {
  thinking: '处理中',
  waiting_tool: '等待工具/执行中',
  waiting_user: '等待确认',
  retrying: '重试中',
  waiting_background: '后台执行中',
  idle: '空闲',
}

/** Chinese factual label for an active `RunStatus` (no raw enum code). */
export function activeStatusFactLabel(status: string | undefined): string {
  if (!status) return '进行中'
  return ACTIVE_STATUS_FACT_LABELS[status] ?? '进行中'
}

function explicitOutcomeFact(reason: string): TurnOutcomeFact {
  switch (reason) {
    case 'completed':
      return { state: 'completed', label: '已完成', shortLabel: '已完成', completed: true, confirmed: true, endReason: reason }
    case 'aborted':
      return { state: 'aborted', label: '已中止', shortLabel: '已中止', completed: false, confirmed: true, endReason: reason }
    case 'interrupted':
      return { state: 'interrupted', label: '已中断', shortLabel: '已中断', completed: false, confirmed: true, endReason: reason }
    case 'forked':
      return { state: 'aborted', label: '已中止', shortLabel: '已中止', completed: false, confirmed: true, endReason: reason }
    case 'failed':
    case 'error':
      return { state: 'failed', label: '失败', shortLabel: '失败', completed: false, confirmed: true, endReason: reason }
    case 'blocked':
      return { state: 'failed', label: '已阻断', shortLabel: '已阻断', completed: false, confirmed: true, endReason: reason }
    case 'max-tokens':
      return { state: 'failed', label: '达到输出上限', shortLabel: '达到输出上限', completed: false, confirmed: true, endReason: reason }
    default:
      return { state: 'failed', label: `未完成（${reason}）`, shortLabel: '未完成', completed: false, confirmed: true, endReason: reason }
  }
}

const INCOMPLETE_OUTCOME: TurnOutcomeFact = {
  state: 'incomplete',
  label: '结束状态未记录（未确认完成）',
  shortLabel: '结束状态未记录',
  completed: false,
  confirmed: false,
}

function activeOutcomeFact(activeStatus: RunStatus | undefined): TurnOutcomeFact {
  const activeLabel = activeStatusFactLabel(activeStatus)
  return {
    state: 'active',
    label: `进行中（${activeLabel}）`,
    shortLabel: '进行中',
    activeLabel,
    completed: false,
    confirmed: false,
  }
}

/**
 * Resolve one turn's factual outcome. Explicit `endReason` always wins;
 * missing reasons never default to success.
 */
export function resolveTurnOutcome(
  turn: TurnOutcomeInput,
  journey?: TurnOutcomeJourney,
): TurnOutcomeFact {
  const reason = typeof turn.endReason === 'string' ? turn.endReason.trim() : ''
  if (reason) return explicitOutcomeFact(reason)
  const turns = journey?.turns
  const last = turns && turns.length > 0 ? turns[turns.length - 1] : undefined
  const isLast = !turns || turns.length === 0 ||
    (last as unknown) === turn ||
    (turn.turnId !== undefined && last?.turnId === turn.turnId)
  const noTerminalRecord = turn.endedAt === undefined &&
    turn.endRecorded !== true &&
    turn.endReasonMissing !== true
  if (noTerminalRecord && isLast && journey?.turnActive === true) {
    return activeOutcomeFact(journey.activeStatus)
  }
  return { ...INCOMPLETE_OUTCOME }
}

/** Resolve the journey-level state from its last turn (or an active turn). */
export function resolveJourneyOutcome(
  journey: Pick<SessionJourney, 'turns' | 'turnActive' | 'activeStatus'>,
): TurnOutcomeFact {
  const last = journey.turns[journey.turns.length - 1]
  if (last) return resolveTurnOutcome(last, journey)
  if (journey.turnActive === true) return activeOutcomeFact(journey.activeStatus)
  return {
    state: 'incomplete',
    label: '尚无已发生的轮次',
    shortLabel: '暂无轮次',
    completed: false,
    confirmed: false,
  }
}
