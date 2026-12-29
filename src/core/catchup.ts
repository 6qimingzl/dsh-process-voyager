import type { CatchUpSnapshot, SessionJourney } from './types.ts'
import { uniquePaths } from './facts.ts'

/**
 * Zero-cost "welcome back" numbers. Only events after fromSeq are counted and
 * AI roles are used when present; without AI, newSpineCount is the number of
 * new deterministic units and branch counts are simply zero.
 */
export function computeCatchUp(journey: SessionJourney, fromSeq: number, awayMs: number, now: number): CatchUpSnapshot | null {
  const toSeq = journey.latestSeq
  const units = journey.turns.flatMap((t) => t.units).filter((u) => u.seqRange[1] > fromSeq)
  const tools = units.flatMap((u) => u.tools ?? []).filter((t) => (t.resultSeq ?? t.seq) > fromSeq)
  const newSpineCount = units.filter((u) => !u.ai || u.ai.role === 'spine' || u.ai.role === 'unclassified').length
  const newRuledOutCount = units.filter((u) => u.ai?.role === 'ruled_out').length
  const newDetourCount = units.filter((u) => u.ai?.role === 'detour').length
  const filesChangedCount = uniquePaths(units.flatMap((u) => u.fileChanges)).length
  const newErrorCount = tools.filter((t) => t.isError === true).length
  if (newSpineCount === 0 && newRuledOutCount === 0 && newDetourCount === 0 && filesChangedCount === 0 && newErrorCount === 0) return null
  return {
    awayMs: Math.max(0, awayMs), fromSeq, toSeq, newSpineCount, newRuledOutCount,
    newDetourCount, filesChangedCount, newErrorCount, generatedAt: now,
  }
}

export function catchUpHeadline(snapshot: CatchUpSnapshot, hasAi: boolean): string {
  const bits: string[] = []
  bits.push(hasAi ? `新增 ${snapshot.newSpineCount} 个主干小步` : `新增 ${snapshot.newSpineCount} 个小步`)
  if (snapshot.newRuledOutCount > 0) bits.push(`有效排除 ${snapshot.newRuledOutCount}`)
  if (snapshot.newDetourCount > 0) bits.push(`疑似绕路 ${snapshot.newDetourCount}`)
  if (snapshot.filesChangedCount > 0) bits.push(`改了 ${snapshot.filesChangedCount} 个文件`)
  if (snapshot.newErrorCount > 0) bits.push(`报错 ${snapshot.newErrorCount} 次`)
  return bits.join(' · ')
}
