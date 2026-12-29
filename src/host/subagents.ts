/**
 * Opt-in direct child observations. The desktop owner grants this *one root*
 * access through the authenticated HTTP handler; a session id in a URL is
 * not authority. No global session listing, recursive traversal, queued child
 * work, log replay, text/arguments/reasoning forwarding, or external fallback.
 * Contract references: DSH rc.2 dsh-subagent/src/{catalog,manager,types}.ts,
 * dsh-session-projection.getProjections and dsh-host-webserver.WebRoute.
 */
import type {LaneState} from '../core/collaborationLanes.ts'
import { createHash } from 'node:crypto'
import type { GenerationBudget } from '../core/summarizer/prompts.ts'

export type ChildStatus = '已关联' | '运行中' | '等待确认' | '发生报错' | '本轮结束' | '已中止' | '状态待核查'
export interface ChildEvidence { seq: number; kind: string; note: string }
export interface ChildPanelRow {
  childId: string; name: string; status: ChildStatus; updatedAt: number; readable: boolean
  source: 'facts' | 'ai'; progress: string; needsAttention: boolean; evidence: ChildEvidence[]
}
export interface ChildPanelSnapshot { enabled: boolean; available: boolean; total: number; rows: ChildPanelRow[]; message?: string }
export interface ChildPeer { id?: string; principal?: {kind?: string}; signal?: AbortSignal }
export interface ChildGate {
  visible: boolean; auto: boolean; factsOnly: boolean; paused: boolean; budgetStopped: boolean; primaryBusy: boolean
  /** Stable receiver + model, length, language and prompt version. Never a credential. */
  destinationKey: string; allowGroup: boolean; childAllowed?:(id:string)=>boolean; peer?: ChildPeer; parentEnded?: boolean; intervalMs?: number
}
export type ChildSelectionVerdict = {kind:'adopted'|'partial'|'unchanged'|'invalid';acceptedIds?:string[];reason?:string;structure?:'valid'|'invalid';facts?:'pass'|'partial'|'fail'|'not-assessed'}
export interface ChildSubmit {
  /** Child selection is one fixed lightweight protocol; never sent to the receiver. */
  outputBudget:GenerationBudget; minOutputTokens:number
  /** Pure prefix variant: planning/declining it consumes no attempts or ownership. */
  forCount?:(n:number)=>ChildSubmit|undefined
  /** Called by the shared manager only after admission and just before an actual stream. */
  onDispatched:()=>void
  applyDetailed:(text:string)=>ChildSelectionVerdict
  system: string; user: string; signal: AbortSignal; coverageKey: string
  /** Recheck immediately before the provider actually opens its stream. */
  canDispatch: () => boolean
  /** Called before accepting output; revalidates the lease and every child. */
  apply: (text:string) => boolean
}
interface Ctx { get(name: string): any; on(name: string, fn: (...args: any[]) => void): unknown }
interface Options {
  now?: () => number
  submit: (rootId: string, rootTurnId: string, args: ChildSubmit) => Promise<boolean>
}
interface CatalogRow { id:string; createdAt:number; mode:'continuable'|'one-shot'|'external'|'unknown'; name?:string }
interface Entry {
  id:string; name:string; createdAt:number; local:boolean; session?: any; descSeq?: number; readable:boolean; status:ChildStatus
  // Status comes from current-turn facts, then matched run/end, never from model text.
  ended:boolean; interrupted:boolean; updatedAt:number; seq:number; mark:number
  ask:Set<string>; evidence:ChildEvidence[]; attempted:string; tryKey?:string; tries?:number; summary?:string; summaryMark?:number; summarySource?:'ai'|'facts'
  stopDetail?:string; currentRun?:string; retired:Set<string>; laneEdge?:{id:string;state:LaneState}
}
interface Lease {
  rootId:string; root:any; turnId:string; gate:ChildGate; until:number; opened:number; rows:Map<string,Entry>
  abort?:AbortController; lastBatchAt:number; catalogError:boolean; peerOff:()=>void; nextAlias:number; parentClosed:boolean; pendingRuns:Map<string,{runId:string;local:boolean;end:boolean;stopReason?:string}>
}
interface Receipt { rootId:string; id:string; created:number; seq:number; dest:string; summary:string; source:'ai'|'facts'; descriptor:number; touched:number }
export const CHILD_LEASE_MS=5_000
export const CHILD_BATCH_MIN_MS=3_000
const MAX_CHILDREN=64, MAX_BATCH=10, MAX_EVIDENCE=8, MAX_RECEIPTS=256
const validId=(v:unknown):v is string=>typeof v==='string' && v.length>0 && v.length<=256 && !/[\u0000-\u001f]/.test(v)
const int=(v:unknown):v is number=>typeof v==='number' && Number.isSafeInteger(v) && v>=0
const own=(session:any,n:unknown):boolean=>int(n) && session?.isOwnSeq?.(n)===true
const owner=(p?:ChildPeer)=>!!p && p.principal?.kind==='owner' && !!p.signal && p.signal.aborted===false
const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,32)
const clipped=(s:string)=>s.slice(0,100)
function ownProjection(ctx:Ctx,session:any,keys:string[]):Record<string,any>|undefined {
  try { const p=ctx.get('sessionProjections')?.getProjections(session,keys); return p && !('error' in p) ? p.values : undefined } catch { return undefined }
}
function isRoot(ctx:Ctx,session:any,id:string):boolean {
  if (!session || session.id!==id || session.header?.id!==id || session.header.origin==='subagent' || (session.header.delegationDepth??0)!==0) return false
  try { const a=ctx.get('agents')?.get(id), svc=ctx.get('subagents')
    if(a && svc?.rootOf){ if(a.session!==session||svc.rootOf(a)!==a) return false }
    // Missing identity projection is not evidence that a historical child is a root.
    const p=ownProjection(ctx,session,['subagent'])
    return !!p && Object.hasOwn(p,'subagent') && (p.subagent===null || !own(session,p.subagent?.seq))
  } catch {return false}
}
function projectedCatalog(ctx:Ctx,session:any):CatalogRow[]|undefined {
  const rows=ownProjection(ctx,session,['subagentCatalog'])?.subagentCatalog
  if(!Array.isArray(rows)) return undefined
  const seen=new Set<string>(), out:CatalogRow[]=[]
  for(const row of rows) {
    if(!row || !validId(row.id) || row.id===session.id || !int(row.createdAt) || !['continuable','one-shot','external','unknown'].includes(row.mode) || seen.has(row.id)) return undefined
    seen.add(row.id); out.push({id:row.id,createdAt:row.createdAt,mode:row.mode,
      ...(typeof row.name==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(row.name)?{name:row.name}:{})})
  }
  return out
}
function addEvidence(row:Entry,seq:number,kind:string,note:string,at:number) {
  row.seq=Math.max(row.seq,seq);row.mark++;row.updatedAt=Math.max(row.updatedAt,at)
  row.evidence.push({seq,kind,note});if(row.evidence.length>MAX_EVIDENCE)row.evidence.shift()
}
/** The model can only rank anchored labels, not author new child facts. Routine
 * edges or at most two outstanding interesting observations already fit locally. */
function candidates(e:Entry):ChildEvidence[] {
  const seen=new Set<string>(), unique:ChildEvidence[]=[]
  for(const item of [...e.evidence].reverse()){
    if(seen.has(item.note))continue
    seen.add(item.note);unique.unshift(item)
  }
  const salient=unique.filter(v=>!(v.kind==='turn/start'||v.kind==='tool/call'||v.kind==='subagentTiming'||v.kind==='tool/result'&&v.note==='工具已返回'))
  return (salient.length?salient:unique).slice(-4)
}
function beforeSelection(e:Entry):string {
  const c=candidates(e)
  return clipped((c.length>2?c.slice(-1):c.slice(-2)).map(x=>x.note).join('；')||e.status)
}
function hasChoice(e:Entry):boolean {
  const facts=candidates(e)
  if(facts.length<3)return false
  // Never spend just to re-order routine start/call/result markers.
  return facts.every(v=>v.kind!=='turn/start'&&v.kind!=='tool/call'&&v.kind!=='subagentTiming'&&!(v.kind==='tool/result'&&v.note==='工具已返回'))
}
function fresh(row:CatalogRow,at:number):Entry {
  return {id:row.id,name:row.name??row.id,createdAt:row.createdAt,local:row.mode==='continuable'||row.mode==='one-shot',readable:false,
    status:'已关联',ended:false,interrupted:false,updatedAt:at,seq:-1,mark:0,ask:new Set(),evidence:[],attempted:'',retired:new Set()}
}
function readIdentity(ctx:Ctx,lease:Lease,e:Entry):{session:any;seq:number;timing:any}|undefined {
  if(!e.local) return undefined
  try{
    const s=ctx.get('sessions')?.get(e.id), h=s?.header
    if(!s||s.id!==e.id||h?.id!==e.id||h.createdAt!==e.createdAt||h.origin!=='subagent'||h.parentSession!==lease.rootId||h.delegationDepth!==1)return undefined
    const p=ownProjection(ctx,s,['subagent','subagentTiming']),d=p?.subagent
    if(!p||!d||!['one-shot','continuable'].includes(d.mode)||!own(s,d.seq))return undefined
    return {session:s,seq:d.seq,timing:p.subagentTiming}
  }catch{return undefined}
}
// Native end reasons outrank selected historical steps. No child output or
// model-written label can imply acceptance by the parent.
function stopDetail(reason:unknown):string|undefined {
  switch(reason){
    case 'max-tokens':return '已达到输出上限，子任务尚未完成。'
    case 'refusal':return '模型拒绝了这项请求。'
    case 'blocked':return '这项请求被阻止了。'
    case 'interrupted':case 'aborted':return '子任务已中止。'
    case 'error':return '子任务出错，尚未确认结果。'
    case 'completed':return undefined
    default:return '子任务已结束，结果还需核实。'
  }
}
function terminal(status:unknown):ChildStatus {
  if(status==='completed')return '本轮结束'
  if(status==='aborted'||status==='interrupted')return '已中止'
  return status==='error'||status==='max-tokens'||status==='refusal'||status==='blocked'?'发生报错':'状态待核查'
}
const blank=(enabled:boolean,message?:string):ChildPanelSnapshot=>({enabled,available:false,total:0,rows:[],...(message?{message}:{})})
export class SubagentCoordinator {
  private ctx:Ctx; private now:()=>number; private submit:Options['submit']; private lease?:Lease
  private receipts=new Map<string,Receipt>();private disposers:(()=>void)[]=[];private started=false
  constructor(ctx:Ctx,options:Options) {this.ctx=ctx;this.now=options.now??Date.now;this.submit=options.submit}
  start():()=>void {
    if(!this.started){this.started=true
      for(const [name,fn] of [
        ['subagent/start',(v:any)=>this.lifecycle(v,false)],['subagent/end',(v:any)=>this.lifecycle(v,true)],
        ['session/event',(s:any,ev:any)=>this.event(s,ev)],['session/disposed',(s:any)=>this.disposed(s)],
        ['api-session/removed',(s:any)=>this.disposed(s)],
      ] as const){try{const off=this.ctx.on(name,fn);if(typeof off==='function')this.disposers.push(off as ()=>void)}catch{/* unavailable host seam: facts only */}}
    }
    return ()=>this.stop()
  }
  stop():void {this.close();for(const off of this.disposers.splice(0)){try{off()}catch{}}this.receipts.clear();this.started=false}
  close(id?:string):void {
    const l=this.lease;if(!l||(id!==undefined && id!==l.rootId && !l.rows.has(id)))return
    this.lease=undefined;l.peerOff();l.abort?.abort(new Error('child-panel-left'))
  }
  /** Abort an in-flight child batch when primary work or a budget gate wins.
   * Keep the lease and its latest free facts. True until the provider releases
   * its slot; manager must not mark a primary request as sent in that gap. */
  preempt(rootOrChildId:string):boolean {
    const l=this.current()
    if(!l || !(l.rootId===rootOrChildId||l.rows.has(rootOrChildId)) || !l.abort)return false
    l.abort.abort(new Error('child-batch-preempted'))
    return true
  }
  /** Clear only plugin-derived memory on the existing user-authorized clear path. */
  forget(id?:string):void {this.close(id); for(const [k,r] of this.receipts){if(!id || r.rootId===id || r.id===id)this.receipts.delete(k)}}
  private disposed(s:any):void {
    const id=typeof s==='string'?s:s?.id??s?.sessionId, l=this.lease;if(!l||!validId(id))return
    if(id===l.rootId){this.close();return}
    const e=l.rows.get(id);if(e){e.session=undefined;e.readable=false;l.abort?.abort(new Error('child-disposed'))}
  }
  private current():Lease|undefined {
    const l=this.lease;if(!l)return undefined
    if(this.now()>=l.until||!owner(l.gate.peer)||this.ctx.get('sessions')?.get(l.rootId)!==l.root){this.close();return undefined}
    return l
  }
  rootOf(id:string):string|undefined {
    const l=this.current(), e=l?.rows.get(id)
    if(e?.readable && l && readIdentity(this.ctx,l,e))return l.rootId
    // A child opened after leaving its parent still belongs to the same budget.
    try{const s=this.ctx.get('sessions')?.get(id), h=s?.header, rootId=h?.parentSession
      if(!validId(rootId)||h?.origin!=='subagent'||h.delegationDepth!==1)return undefined
      const root=this.ctx.get('sessions')?.get(rootId),p=ownProjection(this.ctx,s,['subagent'])
      if(!isRoot(this.ctx,root,rootId)||!own(s,p?.subagent?.seq))return undefined
      if(projectedCatalog(this.ctx,root)?.some(c=>c.id===id && c.createdAt===h.createdAt && (c.mode==='continuable'||c.mode==='one-shot')))return rootId
    }catch{}return undefined
  }
  /** A known child whose direct root cannot be proved has no independent
   * billing allowance. Block paid work rather than opening a fresh ledger.
   * The optional header is the current Session's server-read header on
   * cold hydration, never a POST/GET-supplied object. */
  unverifiedDelegated(id:string,serverHeader?:{id?:string;origin?:string;delegationDepth?:number}):boolean {
    const live=this.ctx.get('sessions')?.get(id),h=live?.header??serverHeader
    if(h?.id!==id || !(h.origin==='subagent' || typeof h.delegationDepth==='number' && h.delegationDepth>0))return false
    return this.rootOf(id)===undefined
  }
  covered(id:string,seq:number,destinationKey:string):boolean {
    if(!int(seq)||!destinationKey)return false
    try{const r=this.receipts.get(id+'\u0000'+destinationKey), s=this.ctx.get('sessions')?.get(id)
      return !!r && this.rootOf(id)===r.rootId && r.created===s?.header?.createdAt && r.seq>=seq && own(s,r.seq) && ownProjection(this.ctx,s,['subagent'])?.subagent?.seq===r.descriptor
    }catch{return false}
  }
  view(rootId:string,g:ChildGate,rootTurnId:string|number=''):ChildPanelSnapshot {
    if(!owner(g.peer))return blank(g.auto,'无法读取子任务详情：当前连接没有子会话读取授权')
    if(!this.started||!g.visible||!g.auto){this.close(rootId);return blank(false)}
    const root=this.ctx.get('sessions')?.get(rootId)
    // Entering a child, switching to a non-root, or the root object being
    // replaced is a handoff, never permission to follow grandchildren.
    if(!isRoot(this.ctx,root,rootId)){this.close();return blank(true,'无法读取子任务详情：没有可核实的当前主会话')}
    const now=this.now(),tid=String(rootTurnId)
    let l=this.current()
    if(l&&(l.root!==root||l.gate.peer?.signal!==g.peer?.signal||l.turnId!==tid)){this.close();l=undefined}
    if(!l){l={rootId,root,turnId:tid,gate:{...g},until:now+CHILD_LEASE_MS,opened:now,rows:new Map(),lastBatchAt:now,catalogError:false,peerOff:()=>{},nextAlias:0,parentClosed:false,pendingRuns:new Map()}
      const onAbort=()=>{if(this.lease===l)this.close()};g.peer!.signal!.addEventListener('abort',onAbort,{once:true})
      l.peerOff=()=>g.peer!.signal!.removeEventListener('abort',onAbort);this.lease=l
    }
    const changedDestination=l.gate.destinationKey!==g.destinationKey
    l.gate={...g};l.until=now+CHILD_LEASE_MS
    if(changedDestination){
      l.abort?.abort(new Error('child-destination-changed'))
      // A change affects future work. Preserve authoritative facts, but never
      // send old observations to the new receiver or present stale commentary.
      for(const e of l.rows.values()){e.summary=undefined;e.summaryMark=undefined;e.attempted=this.key(e,l)}
    }
    if(!this.canSend(l))l.abort?.abort(new Error('child-gate-closed'))
    this.sync(l)
    // A child can independently disable inference. Retain its current facts,
    // hide model-derived rows, and mark this evidence so opening settings later
    // cannot purchase the already observed child batch.
    for(const e of l.rows.values())if(g.childAllowed?.(e.id)===false){e.summary=undefined;e.summaryMark=undefined;e.attempted=this.key(e,l)}
    if(l.catalogError)return blank(true,'无法读取子任务详情：当前宿主没有可核实的直属目录')
    const rows:ChildPanelRow[]=[...l.rows.values()].map(e=>({
      childId:e.id,name:e.name,status:e.status,updatedAt:e.updatedAt,readable:e.readable,
      progress:!e.readable?'无法读取子任务详情':e.stopDetail?e.stopDetail:!g.factsOnly && g.childAllowed?.(e.id)!==false && e.summaryMark===e.mark && e.summary?e.summary:beforeSelection(e),
      source:!e.stopDetail && !g.factsOnly && g.childAllowed?.(e.id)!==false && e.readable && e.summaryMark===e.mark && e.summary?(e.summarySource??'facts'):'facts',
      evidence:e.readable?e.evidence.map(x=>({...x})):[],needsAttention:e.status==='发生报错'||e.status==='等待确认'||e.status==='状态待核查'&&e.ended
    }))
    return {enabled:true,available:true,total:rows.length,rows,
      ...(!g.allowGroup||!g.destinationKey?{message:'仅显示事实：尚未确定共享概括的接收端'}:
      g.budgetStopped?{message:'预算已到：事实继续更新，不再发起自动概括'}:(g.parentEnded||l.parentClosed)?{message:'主轮已结束：继续显示子任务事实，不再后台概括'}:{})}
  }
  private sync(l:Lease):void {
    const catalog=projectedCatalog(this.ctx,l.root)
    if(!catalog){l.catalogError=true;l.abort?.abort();l.rows.clear();return}
    l.catalogError=false
    const seen=new Set<string>()
    for(const row of catalog){
      seen.add(row.id)
      let e=l.rows.get(row.id)
      if(e && e.createdAt!==row.createdAt){l.abort?.abort();l.rows.delete(row.id);this.forgetReceipts(row.id);e=undefined}
      if(!e){
        // Never open cold historical sessions. Only resident active children
        // or those created during this visible lease are eligible.
        if(l.rows.size>=MAX_CHILDREN)continue
        if(row.createdAt<l.opened && !this.ctx.get('sessions')?.get(row.id))continue
        e=fresh(row,row.createdAt)
        const identity=readIdentity(this.ctx,l,e)
        if(row.createdAt<l.opened && !identity?.timing?.active)continue
        l.rows.set(row.id,e)
        const pending=l.pendingRuns.get(e.id)
        if(pending){l.pendingRuns.delete(e.id);if(pending.local===e.local){
          if(pending.local&&!pending.end)e.laneEdge={id:pending.runId,state:'started'}
          e.currentRun=pending.runId;e.ended=pending.end;e.status=pending.end?terminal(pending.stopReason):'运行中'
          if(pending.end){e.stopDetail=stopDetail(pending.stopReason);this.retire(e,pending.runId);e.interrupted=e.status==='已中止'}
        }}
      }
      const p=readIdentity(this.ctx,l,e)
      if(!p){
        // A stopped session can disappear after its authenticated terminal
        // fact. Keep only the fact, no further access or AI transfer.
        if(e.readable)l.abort?.abort(new Error('child-read-lost'))
        e.readable=false;e.session=undefined;continue
      }
      if(e.session && (e.session!==p.session||e.descSeq!==p.seq)){l.abort?.abort();this.forgetReceipts(e.id);e=fresh(row,this.now());l.rows.set(row.id,e)}
      e.readable=true;e.session=p.session;e.descSeq=p.seq
      if(!e.ended && e.mark===0 && p.timing?.active && int(p.session.seq) && p.session.seq>p.seq){
        e.status='运行中';addEvidence(e,p.session.seq-1,'subagentTiming','子轮正在运行',int(p.timing.active.through)?p.timing.active.through:this.now())
        // Enabling auto isn't a request to regenerate all current history.
        e.attempted=this.key(e,l)
      }
      const r=this.receipts.get(e.id+'\u0000'+l.gate.destinationKey)
      if(r && e.summaryMark!==e.mark && r.rootId===l.rootId&&r.created===e.createdAt&&r.descriptor===e.descSeq&&r.seq===e.seq&&own(p.session,r.seq)){e.summary=r.summary;e.summaryMark=e.mark;e.summarySource=r.source}
    }
    for(const id of l.rows.keys())if(!seen.has(id)){l.abort?.abort();l.rows.delete(id);this.forgetReceipts(id)}
  }
  private forgetReceipts(id:string):void {for(const [k,r] of this.receipts)if(r.id===id)this.receipts.delete(k)}
  private key(e:Entry,l:Lease):string {return JSON.stringify([e.createdAt,e.descSeq??-1,e.currentRun??'',e.seq,e.mark,l.gate.destinationKey])}
  private canSend(l:Lease):boolean {
    const g=l.gate
    return !!g.destinationKey && g.visible && g.auto && g.allowGroup && !g.factsOnly && !g.paused && !g.budgetStopped && !g.primaryBusy && !g.parentEnded && !l.parentClosed && owner(g.peer)
  }
  /** Pure peek of an already-authorized, still-live observation. No query/observation/renewal/cleanup. */
  peekLaneReceipt(root:object,peer:ChildPeer,id:string,createdAt:number):LaneState|undefined{
    const l=this.lease,e=l?.rows.get(id)
    if(!l||l.root!==root||!owner(peer)||l.gate.peer?.signal!==peer.signal||this.now()>=l.until||!e?.local||!e.readable||e.createdAt!==createdAt||!e.laneEdge||e.laneEdge.id!==e.currentRun)return
    return e.laneEdge.state
  }
  private lifecycle(info:any,end:boolean):void {
    const l=this.current();if(!l||info?.parentSessionId!==l.rootId||!validId(info.id)||!validId(info.runId))return
    this.sync(l);const e=l.rows.get(info.id)
    if(!e){
      // rc.2 publishes local subagent/start BEFORE the parent's durable
      // catalog event. Buffer epoch identity only (never its payload/log).
      if(!l.pendingRuns.has(info.id)&&l.pendingRuns.size>=MAX_CHILDREN)return
      const previous=l.pendingRuns.get(info.id)
      if(previous && (previous.runId===info.runId ? previous.end : end))return
      l.pendingRuns.set(info.id,{runId:info.runId,local:info.local===true,end,stopReason:typeof info.stopReason==='string'?info.stopReason:undefined});return
    }
    if(info.local!==e.local)return
    if(e.retired.has(info.runId))return
    if(end){
      if(e.currentRun && e.currentRun!==info.runId){this.retire(e,info.runId);return}
      const conflict=e.ended&&e.status!==terminal(info.stopReason)
      this.retire(e,info.runId);e.currentRun=info.runId;e.ended=true;e.ask.clear()
      e.status=conflict?'状态待核查':terminal(info.stopReason)
      e.stopDetail=conflict?'两条结束记录不一致，结果还需核实。':stopDetail(info.stopReason)
      e.interrupted=e.status==='已中止'
      if(e.interrupted)l.abort?.abort(new Error('child-aborted'))
    }else{
      if(e.currentRun===info.runId)return
      if(e.currentRun){this.retire(e,e.currentRun);l.abort?.abort(new Error('child-new-run'))}
      // A continuable child can be launched again before its new turn/start
      // enters the log. Never show the last run's paid interpretation in that gap.
      this.forgetReceipts(e.id);e.summary=undefined;e.summaryMark=undefined;e.summarySource=undefined;e.tryKey=undefined;e.tries=0;e.attempted='';e.mark++
      e.currentRun=info.runId;e.stopDetail=undefined;e.ended=false;e.interrupted=false;e.ask.clear();e.evidence=[];e.status='运行中'
    }
    // Pair only a witnessed start of this precise activation with its end. End-only is not a match.
    if(e.local&&e.readable){
      if(!end)e.laneEdge={id:info.runId,state:'started'}
      else if(e.laneEdge?.id===info.runId)e.laneEdge={id:info.runId,state:e.status==='状态待核查'?'ended-unknown':info.stopReason==='completed'?'completed':info.stopReason==='aborted'||info.stopReason==='interrupted'?'cancelled':['error','max-tokens','refusal','blocked'].includes(info.stopReason)?'failed':'ended-unknown'}
    }
    e.updatedAt=this.now()
    // No fake Session seq for a run lifecycle edge. Its per-run status is
    // factual; terminal summaries are grounded in the matching turn/end.
  }
  private retire(e:Entry,id:string){e.retired.add(id);if(e.retired.size>32)e.retired.delete(e.retired.values().next().value!)}
  private event(s:any,ev:any):void {
    const l=this.current();if(!l||!s||!ev||typeof ev.type!=='string')return
    if(s===l.root && ev.type==='subagent/catalog'){if(own(s,ev.seq))this.sync(l);return}
    if(s===l.root && ev.type==='turn/end' && own(s,ev.seq)){l.parentClosed=true;l.abort?.abort(new Error('parent-ended'));return}
    let e=l.rows.get(s.id)
    if(!e || !e.local || e.interrupted || e.currentRun && e.retired.has(e.currentRun))return
    if(!e.session){this.sync(l);e=l.rows.get(s.id)}
    if(!e||!e.readable||e.session!==s||!own(s,ev.seq)||ev.seq<=(e.descSeq??-1)||ev.seq<=e.seq || !int(ev.time))return
    if(e.ended&&ev.type!=='turn/start')return
    const d=ev.data??{};let note='',kind=ev.type
    switch(kind){
      case 'turn/start': e.stopDetail=undefined;e.status='运行中';e.ended=false;e.ask.clear();note='子轮开始';break
      case 'tool/call': note='发起工具调用';break
      case 'tool/result': {
        const code=typeof d.error?.code==='string' && d.error.code.trim()!=='' 
        const bad=d.message?.isError===true||code;note=bad?'工具返回错误':'工具已返回'
        if(bad)e.status='发生报错';break
      }
      case 'approval/asked': if(!validId(d.id)||e.ask.has(d.id))return;e.ask.add(d.id);e.status='等待确认';note='出现待确认项';break
      case 'approval/decided': if(!validId(d.id)||!e.ask.delete(d.id))return;e.status=e.ask.size?'等待确认':'运行中';note='已有确认决定';break
      case 'llm/retry':note='宿主记录模型重试';break
      case 'turn/end':e.stopDetail=stopDetail(d.reason?.kind);e.status=terminal(d.reason?.kind);e.ended=true;e.interrupted=e.status==='已中止';e.ask.clear();note='子轮：'+e.status;if(e.interrupted)l.abort?.abort(new Error('child-aborted'));break
      default:return // no private text, model reasoning, prompts, file paths, or arguments
    }
    if(e.ask.size && !e.ended)e.status='等待确认'
    addEvidence(e,ev.seq,kind,note,ev.time)
  }
  private cover(l:Lease,e:Entry,summary:string,source:'facts'|'ai'):void {
    e.summary=summary;e.summaryMark=e.mark;e.summarySource=source
    if(e.descSeq===undefined)return
    const receipt:Receipt={rootId:l.rootId,id:e.id,created:e.createdAt,descriptor:e.descSeq,seq:e.seq,summary,source,dest:l.gate.destinationKey,touched:this.now()}
    const k=e.id+'\u0000'+receipt.dest;this.receipts.delete(k);this.receipts.set(k,receipt)
    if(this.receipts.size>MAX_RECEIPTS)this.receipts.delete(this.receipts.keys().next().value!)
  }
  /** Explicit owner action after a receiver pause, not a new background retry. */
  resume(rootId:string):void{
    const l=this.current();if(!l||l.rootId!==rootId||l.abort)return
    for(const e of l.rows.values())if(e.tryKey===this.key(e,l)&&e.summaryMark!==e.mark){e.tries=0;e.attempted=''}
  }
  /** Called on the shared Host tick, on one currently visible owner lease. */
  tick():void {
    const l=this.current();if(!l||l.abort||l.catalogError||!this.canSend(l))return
    const now=this.now(),freq=Math.max(CHILD_BATCH_MIN_MS,Math.min(60_000,l.gate.intervalMs??10_000))
    if(now-l.lastBatchAt<freq)return
    const eligible=[...l.rows.values()].filter(e=>l.gate.childAllowed?.(e.id)!==false&&e.readable&&!e.interrupted&&e.mark>0&&e.evidence.length>0&&e.summaryMark!==e.mark&&e.attempted!==this.key(e,l))
    const batch:Entry[]=[]
    for(const e of eligible){
      if(!hasChoice(e)){this.cover(l,e,beforeSelection(e),'facts');continue}
      if(batch.length<MAX_BATCH)batch.push(e)
    }
    if(!batch.length)return
    const ctl=new AbortController();l.abort=ctl;l.lastBatchAt=now
    const all=batch.map((e,index)=>{
      const key=this.key(e,l),alias='c'+(index+1),choices=candidates(e).map((v,i)=>({id:alias+'.'+i,note:v.note}))
      return {e,alias,choices,key,seq:e.seq,mark:e.mark,baseline:beforeSelection(e)}
    })
    const system='按每个子任务独立的当前状态，从该项匿名事实中选择最值得注意的一至两个编号。只返回 JSON {"items":[{"id":"子任务代号","facts":["该项的事实编号"]}]}。不写新事实，不跨项，不添加字段。'
    let active=true,dispatched=false,consumed=false
    const prepare=(n:number):ChildSubmit|undefined=>{
      if(!Number.isSafeInteger(n)||n<1||n>all.length)return undefined
      const captures=all.slice(0,n)
      const user=JSON.stringify({children:captures.map(c=>({id:c.alias,state:c.e.status,facts:c.choices}))})
      const coverageKey=hash(JSON.stringify([l.rootId,l.turnId,...captures.map(c=>[c.e.id,c.key])]))
      // Conservative planning reservation in tokens: one unit per ASCII byte of
      // the shortest complete JSON for these actual aliases; not measured usage.
      const shortest=JSON.stringify({items:captures.map(c=>({id:c.alias,facts:[c.choices[0].id]}))})
      const minOutputTokens=Buffer.byteLength(shortest,'utf8')
      const outputBudget:GenerationBudget={phase:'live',length:'concise',targetCount:n,fixedJsonTokens:minOutputTokens,visibleTargetTokens:12+9*n}
      let sentHere=false
      const canDispatch=():boolean=>{
        if(!active||this.current()!==l||ctl.signal.aborted||!this.canSend(l)||!isRoot(this.ctx,l.root,l.rootId))return false
        const catalog=projectedCatalog(this.ctx,l.root)
        return !!catalog&&captures.every(({e,key})=>l.gate.childAllowed?.(e.id)!==false&&(dispatched||this.key(e,l)===key)&&catalog.some(row=>row.id===e.id&&row.createdAt===e.createdAt&&(row.mode==='continuable'||row.mode==='one-shot'))&&
          l.rows.get(e.id)===e&&!e.interrupted&&(()=>{const p=readIdentity(this.ctx,l,e);return !!p&&p.session===e.session&&p.seq===e.descSeq})())
      }
      const onDispatched=():void=>{
        if(dispatched||!canDispatch()||captures.some(c=>this.key(c.e,l)!==c.key))throw new Error('child-selection-stale')
        dispatched=true;sentHere=true
        for(const {e,key} of captures){e.tries=e.tryKey===key?(e.tries??0)+1:1;e.tryKey=key;e.attempted=key}
      }
      const applyDetailed=(raw:string):ChildSelectionVerdict=>{
        if(!active||!sentHere||consumed||!canDispatch())return {kind:'invalid',reason:'inactive child batch'}
        consumed=true
        // Only uncovered *actually sent* children are eligible for one bounded
        // follow-up on a rejected/missing row. No global retry and no borrowed IDs.
        const miss=(covered:Set<string>)=>{
          for(const {e,key,alias} of captures)if(!covered.has(alias)&&e.tryKey===key&&e.attempted===key&&this.key(e,l)===key&&(e.tries??0)<2)e.attempted=''
        }
        const invalid=(reason:string,structure:'valid'|'invalid'='invalid',facts:'fail'|'not-assessed'='not-assessed'):ChildSelectionVerdict=>{if(structure==='valid'&&facts==='fail')miss(new Set());return {kind:'invalid',reason,structure,facts}}
        if(typeof raw!=='string'||!raw||raw.length>16384)return invalid('invalid child output size')
        let payload:any;try{payload=JSON.parse(raw)}catch{return invalid('invalid child JSON')}
        if(!payload||typeof payload!=='object'||!Array.isArray(payload.items)||payload.items.length>2*MAX_BATCH||Object.keys(payload).length!==1)return invalid('invalid child response shape')
        const counts=new Map<string,number>()
        for(const r of payload.items)if(r&&typeof r.id==='string')counts.set(r.id,(counts.get(r.id)??0)+1)
        const covered=new Set<string>();let useful=0,extraneous=false,shapeBroken=false,badEvidence=false
        for(const row of payload.items){
          if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.id!=='string'||Object.keys(row).some(k=>!['id','facts'].includes(k))||
            !Array.isArray(row.facts)||row.facts.length<1||row.facts.length>2||!row.facts.every((id:unknown)=>typeof id==='string')||new Set(row.facts).size!==row.facts.length||counts.get(row.id)!==1){shapeBroken=true;continue}
          const c=captures.find(x=>x.alias===row.id)
          if(!c){extraneous=true;badEvidence=true;continue}
          const chosen=row.facts.map((id:string)=>c.choices.find(f=>f.id===id));if(chosen.some((x:unknown)=>!x)){badEvidence=true;continue}
          const e=l.rows.get(c.e.id);if(e!==c.e||this.key(e,l)!==c.key||e.interrupted||!e.readable||!readIdentity(this.ctx,l,e))continue
          const text=clipped(chosen.map((v:{note:string})=>v.note).join('；')),changed=text!==c.baseline
          this.cover(l,e,text,changed?'ai':'facts');covered.add(c.alias);if(changed)useful++
        }
        if(!covered.size)return invalid('no valid child item',shapeBroken||!payload.items.length?'invalid':'valid',badEvidence?'fail':'not-assessed')
        // Partially answered rows may be recovered; never reopen an unchanged
        // entire batch merely because JSON/envelope parsing failed.
        miss(covered)
        const partial=covered.size!==captures.length||extraneous||shapeBroken;return {kind:partial?'partial':useful?'adopted':'unchanged',acceptedIds:[...covered],structure:shapeBroken?'invalid':'valid',facts:partial?'partial':'pass'}
      }
      const apply=(text:string):boolean=>applyDetailed(text).kind!=='invalid'
      return {system,user,signal:ctl.signal,coverageKey,canDispatch,apply,onDispatched,applyDetailed,outputBudget,minOutputTokens,forCount:smaller=>smaller<=n?prepare(smaller):undefined}
    }
    const request=prepare(all.length)!
    void Promise.resolve().then(()=>request.canDispatch()?this.submit(l.rootId,l.turnId,request):false)
      .catch(()=>false).finally(()=>{active=false;if(l.abort===ctl)l.abort=undefined})
  }
}
