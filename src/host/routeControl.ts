/** Production wire admission and bounded per-profile route health. Never owns session prose. */
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import type {GenerationBudget,GenerationModelCapabilities} from '../core/summarizer/prompts.ts'
import type {LocalControlCode} from './localControl.ts'
export type WireProtocol='summary'|'child-selection'|'self-check'
export interface BudgetAdmission {
  state:'hard'|'soft'|'no-room'|'unknown-hard-cap';remaining:number|null;message:string;maxTokens?:number;minimum?:number
}
type Budget={outputLimit:number|null;spent:number;stopped:boolean;reason?:string}
export function planWireBudget(plan:GenerationBudget, caps:GenerationModelCapabilities, budget:Budget, minOutputTokens?:number, story=false):BudgetAdmission {
 const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0
 const remaining=budget.outputLimit===null?null:Math.max(0,budget.outputLimit-budget.spent)
 const e=(state:BudgetAdmission['state'],message:string,minimum?:number,maxTokens?:number):BudgetAdmission=>({state,remaining,message,...(minimum!==undefined?{minimum}:{}),...(maxTokens!==undefined?{maxTokens}:{})})
 if(budget.stopped)return e('no-room',budget.reason==='storage-unavailable'?'账本不可用，未调用模型':'预算或可信会话保护已停止调用')
 if(!positive(plan.fixedJsonTokens)||!positive(plan.visibleTargetTokens))return e('no-room','无法确认有效 JSON 的最小开销，未调用模型')
 const hasHeadroom=caps.reasoning===false||caps.reasoning===true&&positive(caps.reasoningHeadroom)
 const head=caps.reasoning===true&&positive(caps.reasoningHeadroom)?caps.reasoningHeadroom:0
 const floor=head+(positive(minOutputTokens)?minOutputTokens:plan.fixedJsonTokens+16+8*Math.max(1,plan.targetCount))
 const ceiling=Math.min(remaining??Infinity,caps.maxOutputTokens??Infinity)
 if(ceiling<floor)return e('no-room','剩余额度或模型容量不足以容纳有效 JSON 和推理余量，未发出请求',floor)
 if(caps.supportsOutputCap!==true||!hasHeadroom){
   if(remaining!==null)return e('unknown-hard-cap','当前模型不能可靠约束输出或推理余量；已启用预算，未发出请求',floor)
   return e('soft','未设置根预算；当前模型只有结构和篇幅软目标，无法保证硬上限',floor)
 }
 if(story)return Number.isFinite(ceiling)
   ?e('hard','仅受剩余预算和模型容量限制',floor,ceiling)
   :e('soft','由模型决定回复长度',floor)
 const cap=Math.min(ceiling,Math.max(floor,Math.ceil(plan.fixedJsonTokens+plan.visibleTargetTokens+head)))
 return e('hard','按根预算剩余、模型容量与协议开销限制本次输出',floor,cap)
}
export function routeId(provider:string,model:string,destination:string,protocol:WireProtocol):string{
 return createHash('sha256').update(JSON.stringify([provider,model,destination,protocol])).digest('hex')
}
export interface RoutePause {paused:boolean;protocol:WireProtocol;reason?:'rejected'|'truncated'|'storage-unavailable'|'control-rejected'|'cap-exceeded';controlCode?:LocalControlCode;nativeFinishKind?:'stop'|'length'|'max_tokens';consecutive:number;measuredOutput:number;estimatedOutput:number;unknownOutputRequests:number;canResume:boolean}
type ControlFinish='stop'|'length'|'max_tokens'
const codes:readonly LocalControlCode[]=['off-thinking-observed','off-usage-unknown','off-cap-exceeded','off-truncated','off-invalid-receipt']
const native=(v:unknown):v is ControlFinish=>v==='stop'||v==='length'||v==='max_tokens'
type RecordState={consecutive:number;reason?:'rejected'|'truncated'|'control-rejected'|'cap-exceeded';controlCode?:LocalControlCode;nativeFinishKind?:ControlFinish;measuredOutput:number;estimatedOutput:number;unknownOutputRequests:number}
const fresh=():RecordState=>({consecutive:0,measuredOutput:0,estimatedOutput:0,unknownOutputRequests:0})
export class AdmissionBlocked extends Error {}
// A structurally valid but unusable narrative still consumes usage; never
// apply it or credit coverage. Only explicit presentation/no-gain diagnostics
// belong here. In particular, some factual failures also use parser content
// diagnostics: never exempt an unknown code, unsupported-state, a lost required
// fact or foreign reference just because the assessor reports not-assessed.
const presentationOnly=new Set(['echo','repetition','incomplete','placeholder-title','vague-action-body',
  'telegraphic-prose','no-action-information','empty-or-no-useful-content','vague-done-summary','empty-turn-summary','body-too-long'])
export function redundantReview(q:{status:string;structure:string;facts:string;reasonCodes?:readonly string[]}):boolean{
 return q.status==='rejected'&&q.structure==='valid'&&(q.facts==='pass'||q.facts==='not-assessed')&&
   !!q.reasonCodes?.length&&q.reasonCodes.every(code=>presentationOnly.has(code))
}
type Outcome='adopted'|'partial'|'unchanged'|'invalid'|'failed'|'cancelled'
export class RouteControl{
 private readonly records=new Map<string,RecordState>()
 private readonly active=new Map<string,{id:string;epoch:number}>()
 private readonly epochs=new Map<string,number>();private broken=false
 readonly file?:string
 private readonly guard?:{admit:()=>boolean;settle:()=>boolean}
  constructor(dir?:string,guard?:{admit:()=>boolean;settle:()=>boolean}){this.guard=guard;this.file=dir?path.join(dir,'route-quality-v1.json'):undefined
  this.reload()}
 private reload(){
   if(!this.file)return
   try{if(!fs.existsSync(this.file))return
     const st=fs.lstatSync(this.file);if(!st.isFile()||st.isSymbolicLink()||st.size>131072)throw Error()
     const raw=JSON.parse(fs.readFileSync(this.file,'utf8'));if(raw?.version!==1||!Array.isArray(raw.routes)||raw.routes.length>256)throw Error()
     this.records.clear();for(const [id,v] of raw.routes){
       if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)||!v||![0,1,2].includes(v.consecutive)||!['rejected','truncated','control-rejected','cap-exceeded',undefined].includes(v.reason)||v.controlCode!==undefined&&!codes.includes(v.controlCode)||v.nativeFinishKind!==undefined&&!native(v.nativeFinishKind)||v.reason==='control-rejected'&&!v.controlCode)throw Error()
       for(const k of ['measuredOutput','estimatedOutput','unknownOutputRequests'])if(!Number.isSafeInteger(v[k])||v[k]<0)throw Error()
       this.records.set(id,v)
     }
   }catch{this.broken=true}}
 private save(){if(this.guard&&!this.guard.settle())throw new AdmissionBlocked('档案只读，未保存路线更改');if(!this.file)return
   try{fs.mkdirSync(path.dirname(this.file),{recursive:true});const temp=this.file+'.'+randomUUID()+'.tmp';const fd=fs.openSync(temp,'wx',0o600);try{try{fs.writeFileSync(fd,JSON.stringify({version:1,routes:[...this.records]}));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(temp,this.file)}finally{try{fs.unlinkSync(temp)}catch{}}}
   catch{this.broken=true;throw new AdmissionBlocked('路线保护记录不可用，未启用自动概括')}}
 state(id:string,protocol:WireProtocol):RoutePause {
   if(this.guard&&!this.guard.admit()){if(!this.guard.settle())this.reload();const v=this.records.get(id)??fresh();return {...v,protocol,paused:true,canResume:false,reason:'storage-unavailable'}}
   const v=this.records.get(id)??fresh()
   // Two ordinary summary-quality rejections are a warning, not a permanent
   // route lock. Existing persisted summary strikes carry forward as warnings.
   // Hard control/cap/storage stops and the separate auxiliary protocols retain
   // their previous restrictions. This does not grant admission or change prefs.
   const hold=Boolean(v.controlCode)||v.reason==='cap-exceeded'||protocol!=='summary'&&v.consecutive>=2
   return {...v,protocol,paused:this.broken||hold,canResume:!this.broken&&hold,...(this.broken?{reason:'storage-unavailable' as const}:{})}
 }
 reserve(id:string,protocol:WireProtocol){
   if(this.state(id,protocol).paused)throw new AdmissionBlocked('此路线已暂停自动概括，请先查看原因并手动恢复')
   if(this.active.has(id))throw new AdmissionBlocked('同一路线已有请求正在核销，请稍后再试')
   if(!this.records.has(id)&&this.records.size>=256)throw new AdmissionBlocked('可追踪路线已达上限，未发出请求')
   const t={id:randomUUID(),epoch:this.epochs.get(id)??0};this.active.set(id,t);return t
 }
 release(id:string,t:{id:string;epoch:number}){if(this.active.get(id)?.id===t.id)this.active.delete(id)}
 finish(id:string,t:{id:string;epoch:number},outcome:Outcome,receipt:{usage?:{outputTokens?:number};visibleChars?:number;finishKind?:string;controlCode?:LocalControlCode;nativeFinishKind?:string;hardCapExceeded?:boolean}){
   if(this.active.get(id)?.id!==t.id)return
   this.active.delete(id);if(t.epoch!==(this.epochs.get(id)??0))return
   const truncated=['length','max_tokens','max-tokens'].includes(receipt.finishKind??'')
   if(!receipt.hardCapExceeded&&(outcome==='cancelled'||outcome==='failed'))return // cannot erase a recorded quality failure
   if(!receipt.hardCapExceeded&&outcome!=='invalid'){if(this.records.delete(id))try{this.save()}catch{};return}
   const old=this.records.get(id)??fresh(),n=receipt.usage?.outputTokens
   old.consecutive=Math.min(2,old.consecutive+1);old.reason=receipt.hardCapExceeded?'cap-exceeded':truncated?'truncated':'rejected'
   // A declared hard control failed after a real response: stop on the first witnessed breach.
   // Ordinary summary rejections retain the two-strike warning across restart;
   // other protocol strikes still gate their separate contracts.
   if(receipt.controlCode&&codes.includes(receipt.controlCode)){
     old.controlCode=receipt.controlCode;if(!receipt.hardCapExceeded)old.reason=truncated?'truncated':'control-rejected'
     if(native(receipt.nativeFinishKind))old.nativeFinishKind=receipt.nativeFinishKind
   }
   if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)old.measuredOutput+=n
   else{old.unknownOutputRequests++;old.estimatedOutput+=Math.ceil((receipt.visibleChars??0)/3.5)}
   this.records.set(id,old);try{this.save()}catch{}
 }
 resume(id:string,protocol:WireProtocol){
   if(this.guard&&!this.guard.admit())throw new AdmissionBlocked('档案只读，不能恢复路线');
   if(this.broken)throw new AdmissionBlocked('路线保护记录不可用，不能恢复')
   if(this.active.has(id))throw new AdmissionBlocked('路线仍有请求正在核销，不能恢复')
   if(!this.state(id,protocol).paused)throw new AdmissionBlocked('该路线没有暂停，无需恢复')
   const old=this.records.get(id)!;this.records.delete(id);try{this.save()}catch(e){this.records.set(id,old);throw e}
   // No active request remains; changing the epoch makes stale completion harmless.
   this.epochs.set(id,(this.epochs.get(id)??0)+1)
   if(this.epochs.size>256)this.epochs.delete(this.epochs.keys().next().value!)
   return this.state(id,protocol)
 }
}
