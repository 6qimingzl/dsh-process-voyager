import {pictureLabel} from './operationStory.ts'
import type {IntentUnit,SessionJourney,ToolActivity,ToolIntentCategory} from '../core/types.ts'
import {taskBriefForJourney,type BriefItem,type BriefRef} from '../core/taskBrief.ts'
import {safePublicTarget} from '../core/fileOutcome.ts'
import {indexBriefEvidence,targetBriefRef} from './briefEvidence.ts'
import {readingSentence} from './liveReading.ts'
import {linkedSemanticReading} from './liveSemanticReading.ts'
import {material} from './briefSurface.ts'

/** One read-only ledger for live and map. Carries source refs, NEVER tool args,
 * raw result bodies, reasoning, model IDs, credentials or runnable commands.
 * A title describes an attempted activity; only an outcome can claim success.
 */
export type MeaningSource='fact'|'public-note'|'model-reading'
export type MeaningText={text:string;textEn:string;ref:BriefRef&{stepId?:string};source:MeaningSource;certainty:'confirmed'|'pending'|'reported';code:string}
export type MeaningPriority='normal'|'review'|'waiting'|'error'
export type MeaningCategory=ToolIntentCategory|'mixed'|'unspecified'
export type ActionMeaning={pictureLabel?:string;unitId:string;callIds:string[];stepIds:string[];memberCount:number;category:MeaningCategory;action:MeaningText;purpose?:MeaningText;reported?:MeaningText;interpretation?:MeaningText;outcome?:MeaningText;priority:MeaningPriority}
export type ActionMeaningGates={turnId:string;factsOnly:boolean;paused:boolean;historical:boolean;stale:boolean;now:number}
export interface ActionMeaningIndex{forUnit(id:string):ActionMeaning|undefined;forCall(unit:string,id:string):ActionMeaning|undefined;forStep(unit:string,id:string):ActionMeaning|undefined}
const none:ActionMeaningIndex={forUnit:()=>undefined,forCall:()=>undefined,forStep:()=>undefined}
const kinds:Record<ToolIntentCategory,[string,string]>={
 read:['查阅文件','Inspect a file'],search:['查找相关位置','Search for relevant locations'],edit:['修改文件','Edit a file'],test:['运行测试','Run tests'],build:['构建项目','Build the project'],command:['运行命令','Run a command'],web:['查询公开资料','Look up public information'],subagent:['委派子任务','Delegate a subtask'],ask_user:['请求确认或补充信息','Request confirmation or information'],other:['调用工具','Use a tool']}
const rank:Record<MeaningPriority,number>={error:3,waiting:2,review:1,normal:0}
export function meaningText(v:MeaningText|undefined,lang:'zh'|'en'):string{return v?(lang==='en'?v.textEn:v.text):''}
function baseName(s:unknown):string{
 if(typeof s!=='string'||!s||s.length>200||!safePublicTarget(s)||/^(?:[A-Za-z]:|[\\/]|~)|:|@|[%$]|[\u0000-\u001f\u007f]/u.test(s)||s.split(/[\\/]/u).some(k=>k==='..'))return ''
 const name=s.split(/[\\/]/u).at(-1)||''
 return /^[\p{L}\p{N}_. -]{1,48}$/u.test(name)?name:''
}
function keyRef(ref:BriefRef){return JSON.stringify([ref.turnId,ref.turnIndex,ref.unitId,ref.callIds??[],ref.eventSeq??null])}
function plain(ref:BriefRef,z:string,e:string,code:string):MeaningText{return {ref,text:z,textEn:e,code,source:'fact',certainty:'confirmed'}}
function activity(ts:readonly ToolActivity[],ref:BriefRef):{line:MeaningText;category:MeaningCategory}{
 const cats=new Set(ts.map(t=>t.intentCategory)),category:MeaningCategory=cats.size===1&&Object.hasOwn(kinds,ts[0]?.intentCategory)?ts[0].intentCategory:cats.size>1?'mixed':'unspecified'
 if(!ts.length)return {line:plain(ref,'记录到一个步骤','An action was recorded','recorded-action'),category}
 if(category==='mixed'){const z=[...cats].filter(x=>Object.hasOwn(kinds,x)).map(x=>kinds[x]);return {line:plain(ref,z.slice(0,2).map(x=>x[0]).join('、')+(z.length>2?'等操作':''),z.slice(0,2).map(x=>x[1]).join(' and ')+(z.length>2?' and other actions':''),'multiple-activities'),category}}
 const [z,en]=category==='unspecified'?kinds.other:kinds[category]
 const names=Array.from(new Set(ts.map(t=>baseName(t.targetPath)).filter(Boolean)))
 if(category==='read'||category==='edit'){
  const verb=category==='read'?'查阅':'修改',vEn=category==='read'?'Inspect':'Edit'
  if(ts.length===1&&names.length===1)return {line:plain(ref,verb+(/^[A-Za-z0-9]/u.test(names[0])?' ':'')+names[0],vEn+' '+names[0],'file-activity'),category}
  if(ts.length>1){const known=[...new Set(names.map(material))].filter(x=>x!=='文件'),noun=known.length?known.slice(0,2).join('和')+(known.length>2?'等资料':''):'相关文件'
   return {line:plain(ref,verb+noun,vEn+' related files','file-activities'),category}}
 }
 return {line:plain(ref,z,en,'tool-activity'),category}
}
const prio=(row:BriefItem):MeaningPriority=>row.kind==='intervention'||row.kind==='current'?'waiting':row.kind==='review'?(row.confidence==='confirmed'?'error':'review'):'normal'
export function buildActionMeaningIndex(journey:SessionJourney,g:ActionMeaningGates):ActionMeaningIndex{
 const turns=journey.turns.filter(t=>t.turnId===g.turnId)
 if(turns.length!==1||!g.turnId)return none
 const turn=turns[0],evidence=indexBriefEvidence(journey,g.turnId)
 if(!evidence||evidence.turnIndex!==turn.turnIndex)return none
 const units=new Map<string,IntentUnit>(),badUnits=new Set<string>(),steps=new Map<string,string[]>()
 for(const u of turn.units){
  if(!u.unitId||u.sessionId!==journey.sessionId||u.turnId!==turn.turnId)continue
  if(units.has(u.unitId)){badUnits.add(u.unitId);continue}units.set(u.unitId,u)
  for(const step of u.stepIds){const x=steps.get(step)||[];x.push(u.unitId);steps.set(step,x)}
 }
 const stable=(u:string)=>!badUnits.has(u)&&units.has(u)&&evidence.units.has(u)
 // Build facts once per selected turn. Even "facts only" is allowed its
 // deterministic evidence, but never interpret another member's outcome.
 const brief=taskBriefForJourney(journey,{turnId:g.turnId,factsOnly:true,now:g.now})
 const rows=[...brief.intervention,...brief.review,...brief.current,...brief.progress]
 const owned=(ref:BriefRef)=>!!ref.unitId&&stable(ref.unitId)&&ref.turnId===turn.turnId&&ref.turnIndex===turn.turnIndex&&!!targetBriefRef(evidence,ref)
 const facts=new Map<string,BriefItem[]>()
 for(const row of rows){
  if(!owned(row.ref)||!(row.confidence==='confirmed'||row.confidence==='pending'))continue
  const us=facts.get(row.ref.unitId!)||[];us.push(row);facts.set(row.ref.unitId!,us)
 }
 const sem=linkedSemanticReading(journey,g.turnId,evidence,{...g,level:'low'},brief.review,[])
 const byUnit=new Map<string,typeof sem>()
 for(const l of sem){const id=l.clause.ref.unitId;if(!stable(id))continue;const a=byUnit.get(id)||[];a.push(l);byUnit.set(id,a)}
 // Multiple phase, detail and evidence projections share a single per-unit
 // membership check. Reject duplicate call IDs, even when labels differ.
 const scopedTools=new Map<string,NonNullable<import('../core/types.ts').IntentUnit['tools']>>()
 function forUnitRange(id:string,callId?:string,stepId?:string):ActionMeaning|undefined{
  const u=units.get(id);if(!u||!stable(id))return
  if(stepId!==undefined&&(!stepId||steps.get(stepId)?.length!==1||steps.get(stepId)?.[0]!==id))return
  if(callId!==undefined&&(!callId||!u.toolCallIds.includes(callId)||evidence!.calls.get(callId)?.length!==1))return
  let src=scopedTools.get(id)
  if(!src){
   const counts=new Map<string,number>()
   for(const key of u.toolCallIds)counts.set(key,1+(counts.get(key)??0))
   src=(u.tools??[]).filter(t=>t.sessionId===journey.sessionId&&t.turnId===turn.turnId&&(!t.unitId||t.unitId===id)&&counts.get(t.toolCallId)===1&&evidence!.calls.get(t.toolCallId)?.length===1)
   scopedTools.set(id,src)
  }
  const ts=src.filter(t=>(callId===undefined||callId===t.toolCallId)&&(stepId===undefined||stepId===t.stepId))
  if(callId!==undefined&&ts.length!==1)return
  const stepIds=stepId?[stepId]:callId?[...new Set(ts.map(t=>t.stepId).filter(x=>steps.get(x)?.length===1&&steps.get(x)?.[0]===id))]:u.stepIds.filter(x=>steps.get(x)?.length===1&&steps.get(x)?.[0]===id)
  if((callId!==undefined||stepId!==undefined)&&!ts.length&&!stepIds.length)return
  const callIds=ts.map(t=>t.toolCallId),calls=new Set(callIds)
  const ref:BriefRef&{stepId?:string}={turnId:turn.turnId,turnIndex:turn.turnIndex,unitId:id,...(callIds.length===1?{callIds}:{}),...(stepId?{stepId}:{})}
  const {line,category}=activity(ts,ref)
  const local=(r:BriefRef)=>r.unitId===id&&((r.callIds?.length&&r.callIds.every(x=>calls.has(x)))||(!r.callIds?.length&&callId===undefined&&stepId===undefined))
  const relevant=(facts.get(id)||[]).filter(i=>local(i.ref))
  const byRank=relevant.slice().sort((a,b)=>rank[prio(b)]-rank[prio(a)])
  const pick=byRank[0],priority=pick?prio(pick):'normal'
  const action= {...line},out:ActionMeaning={unitId:id,callIds,stepIds,memberCount:ts.length,category,action,priority}
  if(ts.length===1&&pick?.code==='receipt-recorded'){
   const label=pictureLabel(ts[0])
   if(label)out.pictureLabel=label
  }
  if(pick)out.outcome={text:readingSentence(pick,'zh'),textEn:readingSentence(pick,'en'),ref:pick.ref,source:'fact',certainty:pick.confidence==='confirmed'?'confirmed':'pending',code:pick.code}
  // One validated, scoped child subject. A reply body, completed task and the reason for delay are not established.
  if(category==='subagent'&&ts.length===1&&pick?.code==='awaiting-receipt'&&pick.confidence==='pending'&&pick.ref.callIds?.length===1&&pick.ref.callIds[0]===ts[0].toolCallId&&out.outcome){
   const zh=/^(.{1,40}) 尚无回执$/u.exec(pick.text),en=/^(.{1,64}) has no receipt yet$/u.exec(pick.textEn)
   if(zh&&en)out.outcome={...out.outcome,code:'branch-awaiting-reply',text:'还在等「'+zh[1]+'」回复。',textEn:'Awaiting a reply from “'+en[1]+'”.'}
  }
  for(const {clause} of byUnit.get(id)||[]){const r=clause.ref;const bundle=(r.callIds?.length??0)>1;const exact=bundle?callId===undefined&&r.callIds!.every(c=>calls.has(c)):r.callIds?.length===1?calls.has(r.callIds[0]):!!r.stepId&&stepIds.includes(r.stepId)&&callId===undefined
   if(!exact)continue
   const l:MeaningText={text:clause.text,textEn:clause.text,ref:r,source:clause.kind==='purpose'||clause.kind==='reported'?'public-note':'model-reading',certainty:clause.confidence==='reported'?'reported':'confirmed',code:'semantic-'+clause.kind}
   if(clause.kind==='purpose'&&!out.purpose)out.purpose=l
   else if(clause.kind==='reported'&&!out.reported)out.reported=l
   else if(clause.kind==='activity'&&(callIds.length===1||ts.length===1))out.action=l
   else if(clause.kind==='result'){
    if(!out.outcome)out.outcome=l
    else if(!out.interpretation&&(bundle||keyRef(out.outcome.ref)===keyRef(r))&&l.text!==out.outcome.text)out.interpretation=l
   }
  }
  return out
 }
 const index=new Map<string,ActionMeaning|undefined>()
 const cached=(id:string,c?:string,s?:string)=>{const k=JSON.stringify([id,c??null,s??null]);if(!index.has(k))index.set(k,forUnitRange(id,c,s));return index.get(k)}
 return {forUnit:id=>cached(id),forCall:(id,c)=>cached(id,c),forStep:(id,s)=>cached(id,undefined,s)}
}