import type { PluginPreferences, SessionJourney } from './types.ts'
import { redactSecrets } from './redact.ts'

export interface DiagnosticsInput {
  pluginVersion: string
  dshVersion?: string
  preferences: PluginPreferences
  sessions: SessionJourney[]
  eventTimeline?: Record<string, Array<{ seq: number; type: string; time: number }>>
  errors?: string[]
  generatedAt?: number
}

/**
 * Strict allow-list. Never include goals, user text, reasoning, tool arguments,
 * tool output, file paths, AI prose, or secrets. Only structure + counters.
 */
export function buildDiagnostics(input: DiagnosticsInput): Record<string, unknown> {
  const sessions = input.sessions.map((j) => ({
    sessionId: j.sessionId,
    activeStatus: j.activeStatus,
    schemaVersion: j.schemaVersion,
    promptVersion: j.promptVersion,
    latestSeq: j.latestSeq, coveredSeq: j.coveredSeq, lastSeenSeq: j.lastSeenSeq,
    turnActive: j.turnActive === true,
    usage: {
      callCount: j.usage.callCount, cacheHitCount: j.usage.cacheHitCount, failedCount: j.usage.failedCount,
      tokenSource: j.usage.tokenSource, inputTokens: j.usage.inputTokens, outputTokens: j.usage.outputTokens,
      lastCallDurationMs: j.usage.lastCallDurationMs,
    },
    alerts: (j.alerts ?? []).map((a) => ({ type: a.type, severity: a.severity })),
    turns: j.turns.map((t) => ({
      turnIndex: t.turnIndex,
      startedAt: t.startedAt, endedAt: t.endedAt, endReason: t.endReason,
      stats: { ...t.stats },
      isTopicReset: t.isTopicReset,
      units: t.units.map((u) => ({
        unitId: u.unitId,
        startedAt: u.startedAt, endedAt: u.endedAt,
        splitReason: u.splitReason,
        status: u.status,
        seqRange: u.seqRange,
        counts: {
          steps: u.stepIds.length, tools: u.toolCallIds.length, errors: u.errorCount,
          retries: u.retryCount, waitMs: u.waitMs, fileChanges: u.fileChanges.length,
          repeatedEditFiles: Object.keys(u.repeatedEditFiles).length,
        },
        ai: u.ai ? {
          role: u.ai.role, coveredSeq: u.ai.coveredSeq, generatedAt: u.ai.generatedAt,
          groupWithPrevId: u.ai.groupWithPrevId, attachToUnitId: u.ai.attachToUnitId,
          roleHistory: (u.ai.roleHistory ?? []).map((h) => ({ previousRole: h.previousRole, newRole: h.newRole, revisedAt: h.revisedAt, evidenceSeq: h.evidenceSeq })),
        } : undefined,
      })),
    })),
  }))
  const timeline = input.eventTimeline
    ? Object.fromEntries(Object.entries(input.eventTimeline).map(([sid, events]) => [sid, events.slice(-200).map((e) => ({ seq: e.seq, type: e.type, time: e.time }))]))
    : undefined
  const result: Record<string, unknown> = {
    schema: 'dsh-process-voyager-diagnostics/v1',
    generatedAt: input.generatedAt ?? Date.now(),
    pluginVersion: input.pluginVersion,
    dshVersion: input.dshVersion ?? 'unknown',
    preferences: { ...input.preferences },
    sessions,
    eventTimeline: timeline,
    errors: (input.errors ?? []).slice(0, 20).map((e) => scrubError(e)),
  }
  return result
}

function scrubError(value: unknown): string {
  return redactSecrets(String(value))
    .replace(/[A-Za-z]:\\[^\s:)'"]+/g, '<path>')
    .replace(/(?:^|[\s("'=])(?:\/(?:[\w.@+-]+\/)+[\w.@+-]+)/g, (m) => `${m[0] === '/' ? '' : m[0]}<path>`)
    .slice(0, 400)
}

export function diagnosticsJson(input: DiagnosticsInput): string {
  return JSON.stringify(buildDiagnostics(input), null, 2)
}
