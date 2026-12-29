/** Numeric accounting only. A request has one owner (the root), one terminal classification and no retained input/output text. */
export type UsageKind = 'semantic-audit'|'live'|'closeout'|'backfill'|'manual'|'child-batch'|'trial'|'quality-trial'|'semantic-once'
export type UsageOutcome = 'adopted'|'partial'|'unchanged'|'invalid'|'failed'|'cancelled'
export type TokenField = 'inputTokens'|'outputTokens'|'reasoningTokens'|'cacheReadTokens'|'cacheWriteTokens'|'totalTokens'
export type TokenValues = Partial<Record<TokenField,number>>
const detail = ['inputTokens','outputTokens','reasoningTokens','cacheReadTokens','cacheWriteTokens'] as const
export interface UsageBucket {
  sent:number; adopted:number; invalid:number; failed:number; cancelled:number; coalesced:number; truncated:number; retries:number; pending:number; durationMs:number
  measured:TokenValues; estimated:Partial<Record<'inputTokens'|'outputTokens',number>>; unknown:Record<typeof detail[number],number>
  reasoningIncludedReports:number
  protocolPassed?:number; qualitySamplePassed?:number; partial?:number; unchanged?:number; transportCompleted?:number; structureValid?:number; factsPassed?:number; factsPartial?:number; useful?:number; rejected?:number
}
export interface LegacyUsage {callCount:number;failedCount:number;inputTokens:number;outputTokens:number;tokenSource:string}
export interface UsageReport { historyMayBeTruncated?:boolean; totals:UsageBucket; byModel:Record<string,UsageBucket>; byTurn:Record<string,UsageBucket>; byKind:Record<string,UsageBucket>; byScope:Record<string,UsageBucket>;
  budget:{outputLimit:number|null;spent:number;near:boolean;stopped:boolean;reason?:string;unknownRequests:number;unknownRequestLimit:number|null}; legacy?:LegacyUsage }
export interface UsageMeta { model:string; turn:string; kind:UsageKind; scope:'main'|'children'; retry?:boolean; estimateInput:number; stage?:{sessionKey:string;through:number;fingerprint?:string} }
export interface UsageReceipt {transportCompleted?:boolean;quality?:{structure?:'valid'|'invalid';facts?:'pass'|'partial'|'fail'|'not-assessed'};usage?:TokenValues&{reasoningIncludedInOutput?:boolean}; visibleChars?:number; finishKind?:string; durationMs?:number}
interface InFlight {id:string; meta:UsageMeta; previousStage?:{through:number;fingerprint?:string}}
export interface LedgerState {v:2; totals:UsageBucket; byModel:Record<string,UsageBucket>; byTurn:Record<string,UsageBucket>; byKind:Record<string,UsageBucket>; byScope:Record<string,UsageBucket>;
  outputLimit:number|null; guardSpent:number; guardUnknown:number; unresolvedDispatch?:boolean; legacy?:LegacyUsage; active?:InFlight;
  /** Bounded non-content scheduling watermark, shared by all visible windows. */
  stageThrough?:Record<string,{through:number;fingerprint?:string}> }
export function blankBucket():UsageBucket {return {sent:0,adopted:0,invalid:0,failed:0,cancelled:0,coalesced:0,truncated:0,retries:0,pending:0,durationMs:0,protocolPassed:0,qualitySamplePassed:0,partial:0,unchanged:0,transportCompleted:0,structureValid:0,factsPassed:0,factsPartial:0,useful:0,rejected:0,measured:{},estimated:{},unknown:{inputTokens:0,outputTokens:0,reasoningTokens:0,cacheReadTokens:0,cacheWriteTokens:0},reasoningIncludedReports:0}}
export function createLedger(legacy?:LegacyUsage):LedgerState {
  const keep=!!legacy&&(legacy.callCount>0||legacy.failedCount>0||legacy.inputTokens>0||legacy.outputTokens>0)
  return {v:2,totals:blankBucket(),byModel:{},byTurn:{},byKind:{},byScope:{},outputLimit:null,guardSpent:0,guardUnknown:0,...(keep?{legacy:{callCount:legacy!.callCount,failedCount:legacy!.failedCount,inputTokens:legacy!.inputTokens,outputTokens:legacy!.outputTokens,tokenSource:legacy!.tokenSource}}:{})}
}
function number(v:unknown):v is number{return typeof v==='number' && Number.isSafeInteger(v)&&v>=0}
function dimension(map:Record<string,UsageBucket>,key:string,max:number):UsageBucket {
  if(!key || ['__proto__','constructor','prototype'].includes(key))key='(other)'
  key=key.slice(0,350)
  if(!Object.hasOwn(map,key)){
    const labels=Object.keys(map).filter(k=>k!=='(older)')
    if(labels.length>=max){
      const old=labels.find(k=>map[k].pending===0)
      if(old){
        const b=map[old],sum=map['(older)']??=blankBucket()
        for(const k of ['sent','adopted','invalid','failed','cancelled','coalesced','truncated','retries','pending','durationMs','reasoningIncludedReports'] as const)sum[k]+=b[k]
        for(const k of ['protocolPassed','qualitySamplePassed','partial','unchanged','transportCompleted','structureValid','factsPassed','factsPartial','useful','rejected'] as const)sum[k]=(sum[k]??0)+(b[k]??0)
        for(const group of ['measured','estimated','unknown'] as const){
          const out=sum[group] as Record<string,number>;for(const [k,v] of Object.entries(b[group]))out[k]=(out[k]??0)+v
        }
        delete map[old]
      }else key='(older)'
    }
    if(!Object.hasOwn(map,key))map[key]=blankBucket()
  }
  return map[key]
}
function buckets(s:LedgerState,m:UsageMeta){return [s.totals,dimension(s.byModel,m.model,24),dimension(s.byTurn,m.turn,48),dimension(s.byKind,m.kind,9),dimension(s.byScope,m.scope,2)]}
export function usageReport(s:LedgerState):UsageReport {
  const spent=(s.legacy?.outputTokens??0)+s.guardSpent+(s.totals.measured.outputTokens??0)+(s.totals.estimated.outputTokens??0)
  const limit=s.outputLimit, unknownRequests=s.totals.unknown.outputTokens+s.guardUnknown
  const unknownRequestLimit=limit===null?null:Math.max(1,Math.ceil(limit/512))
  const reason=s.unresolvedDispatch?'interrupted-unsettled':limit!==null && spent>=limit ? 'output-limit' : unknownRequestLimit!==null && unknownRequests>=unknownRequestLimit ? 'unknown-request-limit' : undefined
  return {totals:s.totals,byKind:s.byKind,byTurn:s.byTurn,byScope:s.byScope,byModel:s.byModel,...(s.legacy?{legacy:s.legacy}:{}),budget:{outputLimit:limit,spent,near:limit!==null&&spent>=limit*.8,stopped:!!reason,reason,unknownRequests,unknownRequestLimit}}
}
export function recordDispatch(s:LedgerState,id:string,meta:UsageMeta):void{
  if(s.active)throw new Error('root-summary-in-flight')
  if(usageReport(s).budget.stopped)throw new Error('summary-budget-exhausted')
  s.active={id,meta:{...meta}}
  if(meta.stage&&/^[a-f0-9]{64}$/.test(meta.stage.sessionKey)&&number(meta.stage.through)){
    const m=meta.stage,rows=s.stageThrough??={}
    const previous=rows[m.sessionKey]
    if(previous)s.active.previousStage={...previous}
    if(!previous||m.through>=previous.through){
      delete rows[m.sessionKey];rows[m.sessionKey]={through:m.through,...(m.fingerprint&&/^[a-f0-9]{8,64}$/.test(m.fingerprint)?{fingerprint:m.fingerprint}:{})}
    }
    while(Object.keys(rows).length>128)delete rows[Object.keys(rows)[0]]
  }
  for(const b of buckets(s,meta)){b.sent++;b.pending++;if(meta.retry)b.retries++}
}
export function undoUndispatched(s:LedgerState,id:string){
  if(s.active?.id!==id)return
  const m=s.active.meta,previous=s.active.previousStage;delete s.active
  if(m.stage&&s.stageThrough){if(previous)s.stageThrough[m.stage.sessionKey]=previous;else delete s.stageThrough[m.stage.sessionKey]}
  for(const b of buckets(s,m)){b.sent=Math.max(0,b.sent-1);b.pending=Math.max(0,b.pending-1);if(m.retry)b.retries=Math.max(0,b.retries-1)}
}
export function recordCoalesced(s:LedgerState,meta:UsageMeta):void{for(const b of buckets(s,meta))b.coalesced++}
export function recordTerminal(s:LedgerState,id:string,outcome:UsageOutcome,res:UsageReceipt):boolean{
  if(s.active?.id!==id)return false
  const meta=s.active.meta;delete s.active
  const u=res.usage??{}
  // Explicit separate reasoning is additional actual consumption; never add
  // it when the supplier reports it included in output or does not define it.
  if(u.reasoningIncludedInOutput===false&&number(u.reasoningTokens))s.guardSpent+=u.reasoningTokens
  if(u.outputTokens===0 && res.visibleChars && res.visibleChars>0)s.guardUnknown++ // unreliable for protection; keep the reported zero
  for(const b of buckets(s,meta)){
    b.pending=Math.max(0,b.pending-1)
    if(outcome==='adopted'&&meta.kind==='trial')b.protocolPassed=(b.protocolPassed??0)+1
    else if(outcome==='adopted'&&meta.kind==='quality-trial')b.qualitySamplePassed=(b.qualitySamplePassed??0)+1
    else b[outcome]=(b[outcome]??0)+1
    if(res.transportCompleted)b.transportCompleted=(b.transportCompleted??0)+1
    if(res.quality?.structure==='valid')b.structureValid=(b.structureValid??0)+1
    if(res.quality?.facts==='pass')b.factsPassed=(b.factsPassed??0)+1
    if(res.quality?.facts==='partial')b.factsPartial=(b.factsPartial??0)+1
    if(meta.kind!=='semantic-audit'&&meta.kind!=='trial'&&meta.kind!=='quality-trial'&&meta.kind!=='semantic-once'&&(outcome==='adopted'||outcome==='partial'))b.useful=(b.useful??0)+1
    if(outcome==='invalid')b.rejected=(b.rejected??0)+1
    for(const k of [...detail,'totalTokens'] as const){if(number(u[k]))b.measured[k]=(b.measured[k]??0)+u[k]!
      else if(k!=='totalTokens')b.unknown[k]++}
    if(!number(u.inputTokens)&&meta.estimateInput>0)b.estimated.inputTokens=(b.estimated.inputTokens??0)+meta.estimateInput
    if(!number(u.outputTokens)&&number(res.visibleChars)&&res.visibleChars>0)b.estimated.outputTokens=(b.estimated.outputTokens??0)+Math.ceil(res.visibleChars/3.5)
    if(number(res.durationMs))b.durationMs+=res.durationMs
    if(u.reasoningIncludedInOutput===true&&number(u.reasoningTokens))b.reasoningIncludedReports++
    if(res.finishKind==='length'||res.finishKind==='max_tokens'||res.finishKind==='max-tokens')b.truncated++
  }
  return true
}
export function closeInterrupted(s:LedgerState){ if(s.active)recordTerminal(s,s.active.id,'cancelled',{}) }
