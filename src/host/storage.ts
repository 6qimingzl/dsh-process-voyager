import {displayLevel} from '../core/displayLevels.ts'
import fs from 'node:fs'
import {snapshotCacheMetadata} from '../core/cacheWitness.ts'
import { normalizeSummaryModel } from './modelRoutes.ts'
import path from 'node:path'
import os from 'node:os'
import type {
  CachedJourney, PluginPreferences, SessionJourney,
} from '../core/types.ts'
import { DEFAULT_PREFERENCES, SCHEMA_VERSION } from '../core/types.ts'

export const CACHE_DEBOUNCE_MS = 3000
const SCOPED_STATE_MAX_BYTES = 64 * 1024 * 1024
export const TTL_MAX_SESSIONS = 50
export const TTL_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
export const TTL_MAX_BYTES = 20 * 1024 * 1024

interface StateFile {
  version: 1
  // Independent of the rebuildable timeline schema. Older inline readings
  // are imported on load and migrated on the next atomic state write.
  readingArchive?:{version:1;sessions:Record<string,NonNullable<CachedJourney['readings']>>}
  summaryChangedAt?:number
  preferences: PluginPreferences
  sessions: Record<string, CachedJourney>
}

export function defaultDataDir(): string {
  // Versioned directory so a schema/data change never reads an older layout;
  // `DSH_PROCESS_VOYAGER_DIR` remains the explicit override for tests/ops.
  return process.env.DSH_PROCESS_VOYAGER_DIR || path.join(os.homedir(), '.dsh', 'process-voyager', 'v1')
}

export function toCachedJourney(j: SessionJourney): CachedJourney {
  return {
    sessionId: j.sessionId, schemaVersion: j.schemaVersion, promptVersion: j.promptVersion,
    turns: j.turns.map((t) => ({
      turnId: t.turnId, endedAt: t.endedAt, endReason: t.endReason, waypoint: t.waypoint,
      isTopicReset: t.isTopicReset, topicResetReason: t.topicResetReason,
      topicResetCoveredSeq: t.topicResetCoveredSeq, shiftFromPrev: t.shiftFromPrev,
      units: t.units.map((u) => ({ unitId: u.unitId, seqRange: [u.seqRange[0], u.seqRange[1]] as [number, number], ai: u.ai })),
    })),
    usage: j.usage, coveredSeq: j.coveredSeq, lastSeenSeq: j.lastSeenSeq, lastSeenAt: j.lastSeenAt,
    lastSummaryAt: j.lastSummaryAt, lastSeqHash: j.lastSeqHash,
    // The signature always covers every event applied to the reducer; record
    // that sequence explicitly so validation does not conflate it with the
    // user-facing `lastSeenSeq` watermark.
    lastSeqHashSeq: j.latestSeq,
    ...snapshotCacheMetadata(j),
  }
}

export function isCacheUsable(cache: CachedJourney | undefined, expectedHash?: string): boolean {
  if (!cache || cache.schemaVersion !== SCHEMA_VERSION) return false
  // A changed log prefix (fork/retract) invalidates the stored sequence anchor.
  if (expectedHash && cache.lastSeqHash && cache.lastSeqHash !== expectedHash) return false
  return true
}

/**
 * Apply only valid fields from `patch` on top of `base`. Invalid/unknown fields
 * are ignored rather than resetting a previously valid choice to the library
 * default (important for partial PATCHes such as `{ paused: true }`).
 */
export function mergePreferences(base: PluginPreferences, patch: unknown): PluginPreferences {
  const out: PluginPreferences = { ...base }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out
  const p = patch as Record<string, unknown>
  out.liveSummaryLevel=displayLevel(p.liveSummaryLevel)??out.liveSummaryLevel
  out.fishboneSummaryLevel=displayLevel(p.fishboneSummaryLevel)??out.fishboneSummaryLevel
  if (p.cacheRetention === 'follow_session' || p.cacheRetention === 'ttl_count' || p.cacheRetention === 'memory_only') out.cacheRetention = p.cacheRetention
  if(p.aiParticipation==='local-only'||p.aiParticipation==='smart'||p.aiParticipation==='full')out.aiParticipation=p.aiParticipation
  if(p.generationLength==='concise'||p.generationLength==='balanced'||p.generationLength==='detailed')out.generationLength=p.generationLength
  if(p.childSummaryMode==='on-open'||p.childSummaryMode==='auto')out.childSummaryMode=p.childSummaryMode
  if(p.summaryMode==='auto'||p.summaryMode==='full'||p.summaryMode==='light')out.summaryMode=p.summaryMode
  if(p.summaryModel!==undefined){try{out.summaryModel=normalizeSummaryModel(p.summaryModel)}catch{/* Reject invalid patches without switching destinations. */}}
  for (const key of ['semanticAudit','factsOnly', 'paused', 'firstRunNoticeAck'] as const) if (typeof p[key] === 'boolean') out[key] = p[key] as boolean
  return out
}

export function validatePreferences(value: unknown): PluginPreferences {
  return mergePreferences(DEFAULT_PREFERENCES, value)
}

/**
 * Plugin-owned storage. It never writes into DSH's session files or profile.
 * Disk writes are debounced by 3s; failures degrade to memory-only silently.
 */
export class PluginStorage {
  summaryChangedAt=0;legacyCachePreserved=false
  readonly dataDir: string
  file: string
  private guard?:()=>boolean;private memory=false;private onClose?:()=>void
  preferences: PluginPreferences = { ...DEFAULT_PREFERENCES }
  sessions: Record<string, CachedJourney> = {}
  lastError?: string
  degraded = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private dirty = false
  readonly debounceMs: number

  constructor(dataDir = defaultDataDir(), options: { debounceMs?: number;deferLoad?:boolean } = {}) {
    this.dataDir = dataDir
    this.file = path.join(dataDir, 'state.json')
    this.debounceMs = options.debounceMs ?? CACHE_DEBOUNCE_MS
    if(!options.deferLoad)this.load()
  }

  /** Bind before production reads. Legacy unscoped state.json is never read or migrated. */
  bindProfile(dir:string|undefined,guard:()=>boolean,onClose:()=>void){
    if(this.timer)clearTimeout(this.timer);this.timer=undefined;this.dirty=false;this.preferences={...DEFAULT_PREFERENCES};this.sessions={};this.summaryChangedAt=0;this.degraded=false;this.lastError=undefined
    this.memory=!dir;this.guard=guard;this.onClose=onClose;this.file=path.join(dir??this.dataDir,'journey-state-112.json')
    // Unscoped data is never loaded. Its mere existence is not a profile
    // retention choice. A stored profile preference still overrides the default.
    this.legacyCachePreserved=fs.existsSync(path.join(this.dataDir,'state.json'))
    if(!dir)this.preferences.cacheRetention='memory_only'
    if(dir)this.load()
  }

  load(): void {
    if(this.memory)return
    try {
      if (!fs.existsSync(this.file)) return
      if(this.guard){const st=fs.lstatSync(this.file);if(!st.isFile()||st.isSymbolicLink()||st.size>SCOPED_STATE_MAX_BYTES)throw Error('invalid scoped cache')}
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<StateFile>
      this.summaryChangedAt=Number.isSafeInteger(raw.summaryChangedAt)?Number(raw.summaryChangedAt):0
      this.preferences = validatePreferences(raw.preferences)
        // A corrupted explicit strategy is not permission to fall through to model calls.
        if(raw.preferences?.aiParticipation!==undefined&&!['local-only','smart','full'].includes(raw.preferences.aiParticipation)){
          this.preferences.aiParticipation='local-only';this.preferences.paused=true
        }
      // An invalid stored dedicated/local destination is not permission to send to the conversation model.
      if(raw.preferences?.summaryModel!==undefined){try{normalizeSummaryModel(raw.preferences.summaryModel)}catch{
        this.preferences.summaryModel={mode:'configured',provider:'',model:''};this.preferences.paused=true
      }}
      this.degraded = false
      this.lastError = undefined
      if (this.preferences.cacheRetention === 'memory_only') { this.sessions = {}; return }
      const sessions = raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {}
      this.sessions = {}
      const archive=raw.readingArchive?.version===1?raw.readingArchive.sessions:{}
      for (const [id, recorded] of Object.entries(sessions)) {
        if (!recorded || typeof recorded !== 'object') continue
        if (recorded.sessionId !== id) continue
        const readings=archive?.[id]??recorded.readings
        const compatible=recorded.schemaVersion===SCHEMA_VERSION&&Array.isArray(recorded.turns)
        if(compatible)this.sessions[id]=recorded
        else if(Array.isArray(readings)&&readings.length)this.sessions[id]={sessionId:id,schemaVersion:SCHEMA_VERSION,turns:[],lastSeenAt:recorded.lastSeenAt}
        if(this.sessions[id]&&Array.isArray(readings)&&readings.length)this.sessions[id].readings=readings
      }
    } catch (e) {
      this.lastError = `load: ${e instanceof Error ? e.message : String(e)}`
      this.degraded = true
      if(this.guard)this.preferences.cacheRetention='memory_only'
      this.sessions = {}
    }
  }

  get(sessionId: string): CachedJourney | undefined { return this.sessions[sessionId] }

  /** Read-only view of the cached session ids (counts/previews only; never contents). */
  sessionIds(): string[] { return Object.keys(this.sessions) }

  put(sessionId: string, journey: SessionJourney, readings=this.sessions[sessionId]?.readings): void {
    if(this.guard&&!this.guard())return
    this.sessions[sessionId] = {...toCachedJourney(journey),...(readings?.length?{readings}:{})}
    if (this.preferences.cacheRetention === 'ttl_count') this.pruneTtl()
    // "memory_only" keeps the runtime cache (fast clear/re-hydrate) but never
    // schedules a disk write; the next flush writes sessions:{} to wipe disk.
    if (this.preferences.cacheRetention !== 'memory_only') this.schedule()
  }

  remove(sessionId: string): void {
    if(this.guard&&!this.guard())return
    if (this.sessions[sessionId]) { delete this.sessions[sessionId]; this.schedule() }
  }

  clearSessions(sessionId?: string): number {
    if(this.guard&&!this.guard())return 0
    if (sessionId) {
      const had = !!this.sessions[sessionId]
      delete this.sessions[sessionId]
      if (had) this.schedule()
      return had ? 1 : 0
    }
    const n = Object.keys(this.sessions).length
    this.sessions = {}
    this.schedule()
    return n
  }

  /**
   * Clear exactly the listed stored sessions (a previewed plan), leaving every
   * other cached session untouched. Returns the ids actually removed, in store
   * order, so callers can report real results instead of recomputing counts.
   * Never touches disk unless at least one entry was removed.
   */
  clearSessionIds(ids: Iterable<string>): { removed: number; removedSessionIds: string[] } {
    if(this.guard&&!this.guard())return {removed:0,removedSessionIds:[]}
    const wanted = new Set(ids)
    if (wanted.size === 0) return { removed: 0, removedSessionIds: [] }
    const removedSessionIds: string[] = []
    for (const id of Object.keys(this.sessions)) {
      if (!wanted.has(id)) continue
      delete this.sessions[id]
      removedSessionIds.push(id)
    }
    if (removedSessionIds.length > 0) this.schedule()
    return { removed: removedSessionIds.length, removedSessionIds }
  }

  orphanCount(existingIds: Set<string>): number {
    return Object.keys(this.sessions).filter((id) => !existingIds.has(id)).length
  }

  pruneOrphans(existingIds: Set<string>): number {
    if(this.guard&&!this.guard())return 0
    let n = 0
    for (const id of Object.keys(this.sessions)) if (!existingIds.has(id)) { delete this.sessions[id]; n += 1 }
    if (n > 0) this.schedule()
    return n
  }

  pruneTtl(now = Date.now()): void {
    if(this.guard&&!this.guard())return
    const entries = Object.entries(this.sessions)
    const scored = entries.map(([id, c]) => ({ id, c, at: Math.max(c.lastSeenAt ?? 0, c.lastSummaryAt ?? 0, c.turns[c.turns.length - 1]?.endedAt ?? 0) }))
      .filter((e) => now - e.at <= TTL_MAX_AGE_MS)
      .sort((a, b) => b.at - a.at)
    const kept = scored.slice(0, TTL_MAX_SESSIONS)
    const next: Record<string, CachedJourney> = {}
    let bytes = 0
    for (const e of kept) {
      const size = Buffer.byteLength(JSON.stringify(e.c), 'utf8')
      if (bytes + size > TTL_MAX_BYTES) continue
      bytes += size; next[e.id] = e.c
    }
    this.sessions = next
  }

  setPreferences(next: PluginPreferences): void {
    if(this.guard&&!this.guard())return
    const before = this.preferences
    const normalized = validatePreferences(next)
    this.preferences = normalized
    if (normalized.cacheRetention === 'ttl_count') this.pruneTtl()
    // Keep the in-memory cache when switching to memory_only; the scheduled
    // flush persists sessions:{} so the disk copy is erased. Switching back
    // from memory_only therefore re-persists the surviving in-memory cache.
    if (normalized.cacheRetention === 'memory_only' && before.cacheRetention === 'memory_only' && !this.dirty) return
    this.schedule()
  }

  schedule(): void {
    if(this.memory||this.guard&&!this.guard())return
    this.dirty = true
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.flush()
    }, this.debounceMs)
    const t = this.timer as unknown as { unref?: () => void }
    t.unref?.()
  }

  /** Synchronous flush is intentional: called on unload and when a timer fires. */
  flush(): void {
    if (!this.dirty||this.memory||this.guard&&!this.guard()) return
    this.dirty = false
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const state: StateFile = {
        version: 1, preferences: this.preferences, ...(this.summaryChangedAt?{summaryChangedAt:this.summaryChangedAt}:{}),
        sessions:{},readingArchive:{version:1,sessions:{}},
      }
      if(this.preferences.cacheRetention!=='memory_only'){
        for(const [id,{readings,...journey}] of Object.entries(this.sessions)){
          state.sessions[id]=journey
          if(readings?.length)state.readingArchive!.sessions[id]=readings
        }
      }
      const tmp = `${this.file}.${process.pid}.tmp`
      // Only replace the last readable snapshot with one we can reload.
      const data = JSON.stringify(state)
      if (this.guard && Buffer.byteLength(data) > SCOPED_STATE_MAX_BYTES) throw Error('scoped cache exceeds 64 MiB')
      fs.writeFileSync(tmp, data, 'utf8')
      fs.renameSync(tmp, this.file)
      this.degraded = false
      this.lastError = undefined
    } catch (e) {
      this.degraded = true
      this.lastError = `flush: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  dispose(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined }
    this.flush();this.onClose?.()
  }
}
