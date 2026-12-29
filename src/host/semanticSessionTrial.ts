import {randomBytes} from 'node:crypto'
import {SemanticTurnGuard} from './semanticTurnGuard.ts'
import {revokeSemanticRequest,type SemanticRequest,type SemanticAssessment} from '../core/summarizer/semanticRequest.ts'
import type {SemanticOnceView,SemanticReadingProtocol} from '../core/semanticOnceView.ts'
export type TrialScope={root:object;signal:AbortSignal;session:string;turn:string;ordinal:number;start:number;at:number;endpoint?:string;ticket:string;epoch:number;dest:string;mode:'follow'|'configured'|'local';label:string}
type RecordState={scope:TrialScope;id:string;state:SemanticOnceView['state'];expires:number;seq?:number;readingProtocol?:SemanticReadingProtocol;abort?:()=>void;dispatched?:boolean;measured?:SemanticOnceView['measured'];request?:SemanticRequest;answer?:SemanticAssessment}
const same=(a:TrialScope,b:TrialScope)=>a.root===b.root&&a.signal===b.signal&&!b.signal.aborted&&a.session===b.session&&a.turn===b.turn&&a.ordinal===b.ordinal&&a.start===b.start&&a.at===b.at&&a.ticket===b.ticket&&a.epoch===b.epoch&&a.dest===b.dest&&a.mode===b.mode&&a.label===b.label
export class SemanticSessionTrial{
 private readonly floor:SemanticTurnGuard
 constructor(dir:string|undefined,writable:()=>boolean){this.floor=new SemanticTurnGuard(dir,writable)}
 private readonly records=new WeakMap<object,RecordState>()
 private readonly spent=new WeakMap<object,{root:object;turn:string;seq:number}>()
 get(rt:object){return this.records.get(rt)}
 private valid(r:RecordState|undefined,s:TrialScope|undefined,now:number){return !!r&&!!s&&Number.isFinite(now)&&now<r.expires&&same(r.scope,s)}
 drop(rt:object){const r=this.get(rt);if(!r)return;this.records.delete(rt);if(r.request)revokeSemanticRequest(r.request);r.abort?.()}
 current(rt:object,r:RecordState,s:TrialScope|undefined,now:number){return this.get(rt)===r&&this.valid(r,s,now)}
 view(rt:object,s:TrialScope|undefined,now:number,seq:number):SemanticOnceView|undefined{
  if(!s){this.drop(rt);return}
  let r=this.get(rt)
  if(!this.valid(r,s,now)){this.drop(rt);r=undefined}
  if(r?.seq!==undefined&&seq!==r.seq&&(r.state==='adopted'||r.state==='covered-locally'||r.state==='no-new-reading'))this.outdated(rt,r)
  if(!r){const f=this.floor.read(s.session);if(!f)return
   if(f.turn>=s.ordinal)return {id:'closed',state:'closed',mode:s.mode,model:s.label,endpoint:s.endpoint,turnId:s.turn,expiresAt:now+90_000,maxOutputTokens:512}
   r={scope:s,id:randomBytes(18).toString('hex'),state:'offered',expires:now+90_000};this.records.set(rt,r)}
  return {id:r.id,state:r.state,mode:s.mode,model:s.label,endpoint:s.endpoint,turnId:s.turn,expiresAt:r.expires,maxOutputTokens:512,...(r.readingProtocol?{readingProtocol:r.readingProtocol}:{}),dispatched:r.dispatched===true,...(r.measured?{measured:{...r.measured}}:{})}
 }
 canArm(rt:object,s:TrialScope,now:number,id:string){const r=this.get(rt);return !!r&&r.state==='offered'&&r.id===id&&this.current(rt,r,s,now)}
 decide(rt:object,s:TrialScope|undefined,now:number,id:string,action:'arm'|'cancel',seq:number,readingProtocol?:SemanticReadingProtocol){
  const r=this.get(rt);if(!r||!this.current(rt,r,s,now)||r.id!==id)return false
  if(action==='arm'&&r.state==='offered'){if(!s||!this.floor.commit(s.session,s.ordinal,seq,true)){this.drop(rt);return false}r.state='armed';r.readingProtocol=readingProtocol;r.expires=now+120_000;return true}
  if(action==='cancel'&&['armed','working','sent','adopted'].includes(r.state)){
   if(r.state==='armed'&&s){this.floor.commit(s.session,s.ordinal,seq,false);r.seq=seq;this.spent.set(rt,{root:s.root,turn:s.turn,seq})}
   r.state='cancelled';if(r.request)revokeSemanticRequest(r.request);r.request=undefined;r.answer=undefined;r.abort?.();r.abort=undefined;return true}
  return false
 }
 begin(rt:object,r:RecordState,s:TrialScope|undefined,now:number,seq:number,abort:()=>void){if(r.state!=='armed'||!this.current(rt,r,s,now)||this.used(rt,s!.root,s!.turn,seq,s!.ordinal)||!this.floor.commit(s!.session,s!.ordinal,seq,false))return false;r.state='working';r.seq=seq;r.abort=abort;this.spent.set(rt,{root:s!.root,turn:s!.turn,seq});return true}
 used(rt:object,root:unknown,turn:string,seq:number,ordinal:number){
  const x=this.spent.get(rt);if(x&&x.root===root&&x.turn===turn&&seq<=x.seq)return true
  // A waiting opt-in still owns its original ordinary slot. Loss of that live
  // grant or a process/runtime restart cannot purchase the consumed slot again.
  const r=this.get(rt);if(r?.state==='armed'&&r.scope.root===root&&r.scope.turn===turn)return false
  const id=(root as {id?:string}|undefined)?.id;if(!id)return false
  const f=this.floor.read(id);return !!f&&(f.turn>ordinal||f.turn===ordinal&&seq<=f.seq)
 }
 awaitEligible(rt:object,r:RecordState,seq:number){if(this.get(rt)!==r||r.state!=='working'||r.dispatched||r.seq!==seq)return
  this.spent.delete(rt);r.state='armed';r.abort=undefined;r.seq=undefined}
 sent(rt:object,r:RecordState,s:TrialScope|undefined,now:number){if(r.state!=='working'||!this.current(rt,r,s,now))return false;r.dispatched=true;r.state='sent';return true}
 receipt(rt:object,r:RecordState,usage:unknown){if(this.get(rt)!==r||!r.dispatched||!usage||typeof usage!=='object')return
  const measured:NonNullable<SemanticOnceView['measured']>={}
  for(const k of ['inputTokens','outputTokens','reasoningTokens','cacheReadTokens','cacheWriteTokens','totalTokens'] as const){const v=(usage as any)[k];if(Number.isSafeInteger(v)&&v>=0)measured[k]=v}
  if(Object.keys(measured).length)r.measured=measured
 }
 coveredLocally(rt:object,r:RecordState,s:TrialScope|undefined,now:number){
  if(r.state!=='working'||r.dispatched||!this.current(rt,r,s,now))return false
  r.request=undefined;r.answer=undefined;r.abort=undefined;r.state='covered-locally';return true
 }
 // The provider sent a valid abstention: retain the dispatch and meter, but
 // issue no reading, no evidence grant, no retry and no route-quality penalty.
 noGain(rt:object,r:RecordState,s:TrialScope|undefined,now:number){if(r.state!=='sent'||!r.dispatched||!this.current(rt,r,s,now))return false;r.state='no-new-reading';r.abort=undefined;r.request=undefined;r.answer=undefined;return true}
 reject(rt:object,r:RecordState){if(this.get(rt)!==r||r.state==='cancelled'||r.state==='no-new-reading')return;if(r.request)revokeSemanticRequest(r.request);r.request=undefined;r.answer=undefined;r.abort=undefined;r.state=r.dispatched?'rejected':'not-sent'}
 outdated(rt:object,r:RecordState){if(this.get(rt)!==r||r.state!=='adopted'&&r.state!=='covered-locally'&&r.state!=='no-new-reading')return;if(r.request)revokeSemanticRequest(r.request);r.request=undefined;r.answer=undefined;r.state='outdated'}
 adopt(rt:object,r:RecordState,s:TrialScope|undefined,now:number,q:SemanticRequest,a:SemanticAssessment){if(r.state!=='sent'||!this.current(rt,r,s,now))return false;r.state='adopted';r.request=q;r.answer=a;r.abort=undefined;return true}
}
