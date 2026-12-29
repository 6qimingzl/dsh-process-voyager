/** Pure single-flight scheduler. Time is injected so unit tests never sleep. */
import {publicAssistant} from '../publicReceiptScope.ts'

export const MIN_MERGE_MS = 3000

export type Decision = 'call' | 'wait' | 'skip'

export class SummaryScheduler {
  inFlight = false
  lastCallAt?: number
  pendingAt?: number
  pendingCritical = false
  pendingSeq?: number

  noteNewContent(now: number, opts: { critical?: boolean; seq?: number } = {}): void {
    if (this.pendingAt === undefined) this.pendingAt = now
    if (opts.critical) this.pendingCritical = true
    if (opts.seq !== undefined) this.pendingSeq = Math.max(this.pendingSeq ?? 0, opts.seq)
  }

  /** The host checks authorization for a foreground reader or a running task. */
  decide(now: number, gateOpen: boolean, intervalMs: number): Decision {
    if (!gateOpen || this.inFlight || this.pendingAt === undefined) return 'skip'
    // Even a critical beat waits at least 3s from the first pending content AND
    // from the last call start, so a fast 1s call cannot enter a 4s request loop.
    const since = Math.max(this.pendingAt, this.lastCallAt ?? -Infinity)
    if (this.pendingCritical) return now - since >= MIN_MERGE_MS ? 'call' : 'wait'
    if (this.lastCallAt !== undefined && now - this.lastCallAt < intervalMs) return 'wait'
    return 'call'
  }

  begin(now: number): void {
    this.inFlight = true
    this.lastCallAt = now
    this.pendingAt = undefined
    this.pendingCritical = false
  }

  finish(): void { this.inFlight = false }

  /** Drop pending content when the user pauses or switches to facts-only. */
  clearPending(): void { this.pendingAt = undefined; this.pendingCritical = false; this.pendingSeq = undefined }
}

export function estimateTokensFromChars(text: string): number {
  return Math.ceil(Array.from(text).length / 3.5)
}

export function intervalMsOf(seconds: number): number {
  if (seconds === 10 || seconds === 20 || seconds === 30 || seconds === 60) return seconds * 1000
  return 20_000
}

/** One instance per root runtime, never shared across sessions. Records attempts, not only adoptions:
 * a model may legitimately omit a field and the next panel poll must not buy it a second time.
 * Store only bounded fingerprints of public facts; no prompt, target paths, or response body. */
export class GenerationCoverage {
  private readonly unitTags = new Map<string, string>()
  previousKey?: string
  private readonly capacity: number
  constructor(capacity = 256) { this.capacity = Number.isFinite(capacity) ? Math.max(1, Math.min(1024, Math.floor(capacity))) : 256 }
  previousCoverage(): Readonly<Record<string,string>> { return Object.fromEntries(this.unitTags) }
  recordSent(request:{semanticKey:string;fingerprintByUnit:Record<string,string>}):()=>void {
    const priorKey=this.previousKey
    const before=new Map(this.unitTags)
    this.previousKey=request.semanticKey
    for(const [id,tag] of Object.entries(request.fingerprintByUnit)){
      this.unitTags.delete(id)
      this.unitTags.set(id,tag)
    }
    while(this.unitTags.size>Math.max(1,this.capacity)){
      const id=this.unitTags.keys().next().value
      if(id===undefined)break
      this.unitTags.delete(id)
    }
    // For explicit cancellation/replacement only, not parse errors. A late cancel cannot undo a later attempt.
    const revision=++this.revision
    return ()=>{
      if(this.revision!==revision)return
      ++this.revision; this.previousKey=priorKey; this.unitTags.clear()
      for(const [id,tag] of before)this.unitTags.set(id,tag)
    }
  }
  private revision=0
  clear(){++this.revision;this.previousKey=undefined;this.unitTags.clear()}
}


// Count only newly committed public assistant text, never private reasoning or
// speculative stream updates. IDs/seq are bookkeeping; no text is retained.
export class CommittedProgress {
  private readonly turns = new Map<number,{seen:Set<string>;count:number;maxSeq:number}>()
  observe(event:unknown):void{
    if(!event||typeof event!=='object')return
    const e=event as {type?:string;seq?:number;surfaceOp?:unknown;hidden?:unknown;visibility?:unknown;data?:any}
    if(e.type!=='assistant/message'||!Number.isSafeInteger(e.seq))return
    const safe=publicAssistant(event),m=safe?.message
    if(!safe||!m)return
    if(!m.content.some((b:any)=>b?.type==='text'&&b.hidden!==true&&b.visibility===undefined&&b.channel===undefined&&typeof b.text==='string'&&b.text.trim()&&!/<\s*\/?\s*(?:think|analysis|reasoning)\b/i.test(b.text)))return
    const turn=safe.turn,seq=e.seq!
    let v=this.turns.get(turn)
    if(!v){v={seen:new Set(),count:0,maxSeq:0};this.turns.set(turn,v)}
    const id=typeof m.id==='string'&&m.id.length<=256?'id:'+m.id:'seq:'+seq
    if(seq<=v.maxSeq || v.seen.has(id))return
    v.maxSeq=seq; v.count++;v.seen.add(id)
    if(v.seen.size>2048){const first=v.seen.values().next().value;if(first!==undefined)v.seen.delete(first)}
    if(this.turns.size>64){const first=this.turns.keys().next().value;if(first!==undefined)this.turns.delete(first)}
  }
  since(turn:number|undefined,base:number):boolean{return turn!==undefined&&(this.turns.get(turn)?.maxSeq??-1)>base}
  count(turn:number|undefined):number{return turn===undefined?0:this.turns.get(turn)?.count??0}
}

