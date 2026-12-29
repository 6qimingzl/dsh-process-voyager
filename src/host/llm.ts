import type {QaTrialMetrics} from './localThinkingTrial.ts'
/** Thin adapter around ctx.llm.stream; no DSH package import so core stays testable. */
import {LocalControlRejection,type LocalControlCode} from './localControl.ts'

export interface LlmUsageChunk { inputTokens?: number; outputTokens?: number; totalTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number; reasoningTokens?: number; reasoningIncludedInOutput?: boolean }
export interface SummaryCallResult { referenceViolation?:'foreign-reference'|'reference-in-prose'|'invalid-reference-shape'; wireEstimate?:{input:number;output:number}; qaThinkingObserved?:true;qaMetrics?:QaTrialMetrics; nativeFinishKind?:string; text: string; usage?: LlmUsageChunk; finishKind?: string; reasoningEffort?: string; durationMs: number }

export interface LlmLike {
  /** Optional pure validation before a stream opens; never invokes a provider. */
  validateInput?(input:{system:string;user:string;maxOutputTokens?:number}):void
  stream(options: Record<string, unknown>): AsyncIterable<Record<string, any>>
  resolveModelInfo?(provider: string, model: string, signal?: AbortSignal): Promise<Record<string, any>>
  listProviders?(): Array<{ id: string; name?: string }>
}

const PREFERRED_EFFORTS = ['off', 'none', 'minimal', 'low']

export async function pickLowEffort(llm: LlmLike, provider: string, model: string, signal?: AbortSignal): Promise<string | undefined> {
  if (typeof llm.resolveModelInfo !== 'function') return undefined
  try {
    const info = await llm.resolveModelInfo(provider, model, signal)
    const efforts: Array<{ id?: unknown }> = Array.isArray(info?.reasoning?.efforts) ? info.reasoning.efforts : []
    const ids = efforts.map((e) => e?.id).filter((x): x is string => typeof x === 'string')
    for (const desired of PREFERRED_EFFORTS) if (ids.includes(desired)) return desired
    // Unknown capability naming: omit rather than risk sending an unsupported value.
    return undefined
  } catch {
    return undefined
  }
}

export async function callSummaryModel(llm: LlmLike, input: {
  provider: string; model: string; system: string; user: string; signal: AbortSignal;
  timeoutMs?: number; maxOutputTokens?: number;
  onDispatch?:()=>void|{maxTokens?:number};
  onReceipt?:(receipt:{qaThinkingObserved?:true;qaMetrics?:QaTrialMetrics;transportCompleted?:boolean;usage?:LlmUsageChunk;visibleChars:number;finishKind?:string;nativeFinishKind?:string;controlCode?:LocalControlCode;durationMs:number})=>void;
}): Promise<SummaryCallResult> {
  if (!input.provider || !input.model) throw new Error('no-summary-model')
  if (input.signal.aborted) throw new Error('aborted')
  llm.validateInput?.({system:input.system,user:input.user,maxOutputTokens:input.maxOutputTokens})
  const started = Date.now()
  const timeoutMs = input.timeoutMs ?? 60_000
  const controller = new AbortController()
  const onAbort = () => controller.abort(input.signal.reason)
  input.signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(new Error('summary-timeout')), timeoutMs)
  const t = timer as unknown as { unref?: () => void }
  t.unref?.()
  // Reject independently of whether the provider stream honours options.signal:
  // a stuck adapter must not leave summaryInFlight true forever.
  let rejectAbort: (reason: unknown) => void = () => {}
  const abortPromise = new Promise<never>((_, reject) => { rejectAbort = reject })
  abortPromise.catch(() => {}) // consumed only when racing; avoid late unhandled rejection
  const onControllerAbort = () => {
    if (input.signal.aborted) { rejectAbort(new Error('aborted')); return }
    const reason = controller.signal.reason
    rejectAbort(reason instanceof Error ? reason : new Error(typeof reason === 'string' ? reason : 'aborted'))
  }
  if (controller.signal.aborted) onControllerAbort()
  else controller.signal.addEventListener('abort', onControllerAbort, { once: true })
  let text = ''
  let usage: LlmUsageChunk | undefined
  let transportCompleted=false
  let qaMetrics:QaTrialMetrics|undefined
  let qaThinkingObserved=false
  let controlCode:LocalControlCode|undefined
  let nativeFinishKind:string|undefined
  let finishKind: string | undefined
  try {
    const reasoningEffort = await Promise.race([
      pickLowEffort(llm, input.provider, input.model, controller.signal),
      abortPromise,
    ])
    const options: Record<string, unknown> = {
      provider: input.provider, model: input.model,
      // OpenCode-style provider routes require a stable call identity
      // (x-opencode-session). It is our own auxiliary identity, not a main
      // conversation Session id; therefore nothing joins the main log/context.
      sessionId: 'dsh-process-voyager',
      purpose: 'process-voyager-summary',
      system: input.system,
      messages: [{ role: 'user', content: [{ type: 'text', text: input.user }] }],
      signal: controller.signal,
      temperature: 0.2,
    }
    // Wire admission chooses a verified hard limit or an explicitly soft route. The second
    // reservation may reduce the initially approved cap but cannot silently enlarge it.
    if (typeof input.maxOutputTokens === 'number' && input.maxOutputTokens > 0) options.maxTokens = input.maxOutputTokens
    if (reasoningEffort) options.reasoningEffort = reasoningEffort
    if (controller.signal.aborted) throw new Error('aborted')
    const approval=input.onDispatch?.()
    if(approval&&typeof approval.maxTokens==='number'&&Number.isSafeInteger(approval.maxTokens)&&approval.maxTokens>0){
      options.maxTokens=typeof options.maxTokens==='number'?Math.min(options.maxTokens,approval.maxTokens):approval.maxTokens
    }
    const stream = llm.stream(options)
    const iterator = stream[Symbol.asyncIterator]()
    try {
      while (true) {
        const step = await Promise.race([iterator.next(), abortPromise]) as IteratorResult<Record<string, any>>
        if (step.done) break
        const chunk = step.value
        if (input.signal.aborted) throw new Error('aborted')
        if (!chunk || typeof chunk !== 'object') continue
        if(chunk.type==='qa-metrics'&&input.provider==='local-ollama'&&chunk.metrics&&typeof chunk.metrics==='object'){
          const m=chunk.metrics,q:QaTrialMetrics={};for(const k of ['firstFrameMs','firstVisibleMs','loadNs','promptEvalNs','evalNs','totalNs','residentBytes','vramBytes']as const)if(Number.isSafeInteger(m[k])&&m[k]>=0)q[k]=m[k]
          if(m.contextWindow===8192)q.contextWindow=8192;qaMetrics=q
        }
        else if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
        else if (chunk.type === 'block-end' && !text && chunk.block?.type === 'text' && typeof chunk.block.text === 'string') text = chunk.block.text
        else if (chunk.type === 'usage' && chunk.usage && typeof chunk.usage === 'object') {
          usage = mergeUsage(usage, chunk.usage as LlmUsageChunk)
        } else if (chunk.type === 'finish') {
          if(chunk.qaThinkingObserved===true&&input.provider==='local-ollama')qaThinkingObserved=true
          nativeFinishKind=['stop','length','max_tokens'].includes(chunk.nativeFinishKind)?chunk.nativeFinishKind:undefined
          finishKind = chunk.reason?.kind ?? chunk.reason?.type
          if (finishKind === 'error' || finishKind === 'aborted') {
            const detail = chunk.reason?.failure?.message || chunk.reason?.failure?.code || finishKind
            throw new Error(`summary-finish-${finishKind}: ${String(detail).slice(0, 160)}`)
          }
        }
      }
    } finally {
      // Best-effort close when we aborted mid-stream; never mask the original error.
      // A provider that ignores the abort signal can leave its generator
      // suspended forever, so never await return() unbounded: race it against
      // the same abort rejection that already settled (or settles) this call.
      try { await Promise.race([Promise.resolve(iterator.return?.()), abortPromise]) } catch { /* ignore */ }
    }
    if (input.signal.aborted) throw new Error('aborted')
    if (controller.signal.aborted) throw controller.signal.reason instanceof Error ? controller.signal.reason : new Error('aborted')
    if (finishKind === 'error' || finishKind === 'aborted') throw new Error(`summary-finish-${finishKind}`)
    transportCompleted=true
    const clean = text.trim()
    if (!clean) throw new Error('summary-empty-response')
    // Zero is a reported number, not missing. The meter separately guards implausible zero-output
    // observations paired with generated text, rather than fabricating a nonzero bill.
    if(usage && !Object.entries(usage).some(([k,v])=>k!=='reasoningIncludedInOutput'&&typeof v==='number'))usage=undefined
    return { text: clean, usage, finishKind,...(qaThinkingObserved?{qaThinkingObserved:true as const}:{}),...(qaMetrics?{qaMetrics}:{}), ...(nativeFinishKind?{nativeFinishKind}:{}), reasoningEffort, durationMs: Date.now() - started }
  } catch(e) {
    if(e instanceof LocalControlRejection){
      // The provider actually answered; do not confuse an unusable response with transport failure.
      // Known native counters may already have arrived. Neither visible nor hidden response text is exposed.
      transportCompleted=true;text='';controlCode=e.code;finishKind=e.finishKind;nativeFinishKind=e.nativeFinishKind
    }
    throw e
  } finally {
    input.onReceipt?.({transportCompleted,usage,...(qaThinkingObserved?{qaThinkingObserved:true as const}:{}),...(qaMetrics?{qaMetrics}:{}),visibleChars:Array.from(text).length,finishKind,...(nativeFinishKind?{nativeFinishKind}:{}),...(controlCode?{controlCode}:{}),durationMs:Date.now()-started})
    clearTimeout(timer)
    controller.signal.removeEventListener('abort', onControllerAbort)
    input.signal.removeEventListener('abort', onAbort)
  }
}

function mergeUsage(prev: LlmUsageChunk | undefined, next: LlmUsageChunk): LlmUsageChunk {
  const out: LlmUsageChunk = { ...(prev ?? {}) }
  for (const k of ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens'] as const) {
    const v = next[k]
    // DSH rc.2 TokenUsage is full-call accounting, emitted before finish (or refusal).
    // Corrected final snapshots replace earlier fields; supplementary fields may be absent.
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) out[k] = v
  }
  if(typeof next.reasoningIncludedInOutput==='boolean')out.reasoningIncludedInOutput=next.reasoningIncludedInOutput
  return out
}
