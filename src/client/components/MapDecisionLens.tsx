import {routeHighlights} from '../stageHighlights.ts'
import * as React from 'react'
import {decisionStage,admittedStageReadings} from '../decisionStage.ts'
import type {SemanticReadingLine} from '../../core/summarizer/semanticSurface.ts'
import type {SnapshotResponse,SummaryLevel} from '../../core/types.ts'
import {useLiveReadingGrant} from '../useLiveReadingGrant.ts'
import {meaningText,type ActionMeaning} from '../actionMeaning.ts'
import {routinePhaseLabel} from '../mapPhaseObjects.ts'
import {readScopeComplete,stageReceipts,type StageReceipt} from '../mapPhaseLandmarks.ts'
import {AcceptedMapText,type MapLang,type MapPhase,type MapReading} from './FishboneMeaning.tsx'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'
import {MapDeferredStages} from './MapDeferredStages.tsx'

const text=(lang:MapLang,zh:string,en:string)=>lang==='zh'?zh:en
type Open=(id:string,opts:EvidenceOpenOptions)=>void
export function useDecisionLines(s:SnapshotResponse){const allowed=useLiveReadingGrant(s.journey);return admittedStageReadings(s,allowed,Date.now())}
export function projectStage(p:MapPhase,lang:MapLang,publicLines:readonly SemanticReadingLine[]=[],snapshot?:SnapshotResponse){return decisionStage(p,lang,{publicLines,snapshot})}
type Decision=NonNullable<ReturnType<typeof projectStage>>
export const stageCaption=(kind:Decision['kind'],l:MapLang)=>({materials:text(l,'查阅材料','Materials'),issue:text(l,'未成功','Unsuccessful'),action:text(l,'步骤','Action'),decision:text(l,'方案取舍','Choice'),change:text(l,'修改','Change'),verification:text(l,'验证','Verification'),waiting:text(l,'仍在等待','Pending'),parallel:text(l,'分工','Delegated work'),reported:text(l,'解读','Reading')} as Record<string,string>)[kind]??text(l,'阶段','Stage')
export function actionStage(m:MapReading|undefined,lang:MapLang,lines:readonly SemanticReadingLine[]=[],snapshot?:SnapshotResponse){
 if(!m)return;return projectStage({key:m.node.id,turn:m.node.turnIndex,members:[m],category:'single',critical:m.critical},lang,lines,snapshot)
}
/** The exception-first turn view is *only* a reading lens over a completely enumerated set
 * of individually proven file reads. Partial or mixed data keeps its ordinary path; no
 * temporal ordering is upgraded to retry, recovery or a business goal. */
export function readBatch(rows:readonly MapPhase[]){
 if(!rows.length)return
 const calls:{r:StageReceipt;a:ActionMeaning;node:string}[]=[],seen=new Set<string>()
 for(const p of rows)for(const m of p.members){
  if(m.node.isBranch||m.node.childrenIds.length||m.atomic?.partial||m.primary.category!=='read'||m.members.some(v=>v.category!=='read'||v.purpose||v.reported||v.interpretation))return
  const atoms=m.atomic?.rows??m.members
  if(atoms.length!==m.members.reduce((s,a)=>s+a.memberCount,0))return
  for(const a of atoms){const refs=stageReceipts([a],a.action.ref.turnId,p.turn),r=refs[0]
   if(!r||a.category!=='read'||seen.has(r.call)||r.state==='waiting'&&r.outcome.certainty!=='pending'||r.state==='recorded'&&r.outcome.code!=='read-confirmed')return
   seen.add(r.call);calls.push({r,a,node:m.node.id})
  }
 }
 if(calls.length<3||!calls.some(x=>x.r.state==='recorded')||!calls.some(x=>x.r.state==='failed'||x.r.state==='waiting'))return
 return calls
}
const publicFailure=(r:StageReceipt,lang:MapLang)=>{
 const o=r.outcome,matched=/^Reading files — (.+) returned an error$/u.exec(o.textEn)
 if(o.code==='operation-error'&&matched&&o.text==='读取文件 '+matched[1]+' 返回错误')return text(lang,'没能读取 '+matched[1],'Could not read '+matched[1])
 return meaningText(o,lang)
}
const openReceipt=(r:StageReceipt,onReceipt?:Open)=>onReceipt?.(r.owner,{toolCallId:r.call,...(r.state==='waiting'?{}:{evidenceRole:r.state==='failed'?'error' as const:'receipt' as const}),evidenceToolCallIds:[r.call]})
export function MaterialTurn({batch,lang,turn,onNode,onReceipt,snapshot,level='high'}:{batch:NonNullable<ReturnType<typeof readBatch>>;lang:MapLang;turn:number;onNode:(id:string)=>void;onReceipt?:Open;level?:SummaryLevel;snapshot?:SnapshotResponse}){
 const failed=batch.filter(x=>x.r.state==='failed'),pending=batch.filter(x=>x.r.state==='waiting'),rest=batch.filter(x=>x.r.state==='recorded')
 const complete=readScopeComplete(batch.map(x=>x.r),snapshot?.journey,turn),names=routinePhaseLabel('read',turn,rest.map(x=>x.a),lang,!complete,'')
 const scope=complete?text(lang,'本轮文件查阅','File reads in this turn'):text(lang,'当前范围内的已确认读取记录','Verified read records in this view')
 return <section className="dsv-p027-materials" data-p027-materials={turn} data-r4-read-scope={complete?'turn':'visible'} aria-label={scope}>
 {!complete?<small className="dsv-r4-read-scope">{scope}</small>:null}
 <div className="dsv-read-tally" data-p028-read-counts="">
  <span data-read-state="recorded">{text(lang,'读取成功 '+rest.length+' 次',rest.length+' successful reads')}</span>
  {failed.length?<span data-read-state="failed">{text(lang,'失败 '+failed.length+' 次',failed.length+' failed')}</span>:null}
  {pending.length?<span data-read-state="waiting">{text(lang,pending.length+' 次还在等结果',pending.length+' pending')}</span>:null}
 </div>
 {failed.map(({r,node})=><button key={r.call} type="button" className="dsv-p027-exception" data-stage-target={node} data-p027-failed-call={r.call} onClick={()=>onReceipt?openReceipt(r,onReceipt):onNode(node)}><span aria-hidden="true">!</span><strong>{publicFailure(r,lang)}</strong><small>{text(lang,'查看记录','View record')}</small></button>)}
 {pending.map(({r,node})=><button className="dsv-p027-exception is-pending" key={r.call} type="button" data-stage-target={node} data-p027-pending-call={r.call} onClick={()=>onReceipt?openReceipt(r,onReceipt):onNode(node)}><span aria-hidden="true">…</span><strong>{meaningText(r.outcome,lang)}</strong><small>{text(lang,'查看记录','View record')}</small></button>)}
 {level==='medium'&&names?<p data-p027-material-note="">{names}</p>:null}
 <MapDeferredStages className="dsv-p027-material-fold" count={rest.length} summary={<>{text(lang,'查看成功记录','View successful reads')}</>}>{()=><ol>{rest.map(({r,node})=><li key={r.call}><button type="button" data-p027-read-call={r.call} data-stage-target={node} onClick={()=>onReceipt?openReceipt(r,onReceipt):onNode(node)}>{meaningText(r.outcome,lang)}</button></li>)}</ol>}</MapDeferredStages>
 </section>
}
/** A map index, not a second interpretation. It takes actual matched phases only.
 * The dotted guide marks reading order; fork treatment requires a recorded delegation
 * or an admitted relation. Selecting an item retains the graph's original node ID. */
function routeTitle(s:Decision,l:MapLang){
 if(l!=='zh'||s.source!=='fact'||s.kind!=='issue'||s.basis[1]?.source!=='fact'||!s.detail)return s.headline
 const context=/^(调取.{1,13}|检查工作环境)，结果待核实$/u.exec(s.detail)?.[1]
 return context?context+' · '+s.headline:s.headline
}
export function DecisionMap({turns,lang,lines,onSelect,level,report,snapshot}:{snapshot?:SnapshotResponse;turns:ReadonlyMap<number,MapPhase[]>;lang:MapLang;lines:readonly SemanticReadingLine[];onSelect:(id:string)=>void;level:SummaryLevel;report?:React.ReactNode}){
 const entries=Array.from(turns.values()).flat().map(p=>({p,s:projectStage(p,lang,lines,snapshot)})).filter((x):x is {p:MapPhase;s:Decision}=>!!x.s)
 if(!entries.length||!entries.some(({p,s})=>s.kind==='issue'||s.kind==='waiting'||s.kind==='parallel'||s.kind==='decision'||s.relations.some(r=>r.type!=='sequence')||p.members.some(m=>!!m.delegated||m.primary.category==='subagent'||!!m.accepted?.length)))return null
 const useful=entries.filter(({p,s})=>s.kind!=='materials'&&s.kind!=='action'||s.relations.some(r=>r.type!=='sequence')||p.members.some(m=>!!m.delegated||!!m.accepted?.length))
 const selected=routeHighlights(useful)
 if(!selected.length)return null
 const included=new Set(selected),omitted=useful.filter(x=>!included.has(x))
 const problems=omitted.filter(({p,s})=>s.kind==='issue'||p.members.some(m=>m.primary.priority==='error'||m.receipts?.some(r=>r.state==='failed'))).length
 const waits=omitted.filter(({p,s})=>s.kind==='waiting'||p.members.some(m=>m.primary.priority==='waiting'||m.receipts?.some(r=>r.state==='waiting'))).length
 const remainder=[text(lang,'查看另外 '+omitted.length+' 个关键阶段','View '+omitted.length+' more key stages'),...(problems?[text(lang,'含 '+problems+' 个有问题的阶段',problems+' with problems')]:[]),...(waits?[text(lang,'含 '+waits+' 个等待阶段',waits+' with pending items')]:[])].join(' · ')
 const target=(p:MapPhase,s:Decision)=>p.members.find(m=>m.node.unitIds.includes(s.basis[0]?.refs[0]?.unitId??''))?.node.id??p.members.find(m=>m.critical)?.node.id??p.members[0].node.id
 return <section className="dsv-p027-route" data-p027-decision-map="" aria-label={text(lang,'关键阶段与分工','Key stages and delegated work')} data-overlay-ui>
 <header><strong>{text(lang,'关键经过','Key stages')}</strong><small>{selected.length<useful.length?text(lang,'按时间选列 '+selected.length+' / '+useful.length+' 个阶段','Showing '+selected.length+' of '+useful.length+' stages in order'):text(lang,'按发生顺序','In time order')}</small></header>
 <ol>{selected.map(({p,s})=><li key={p.key} data-route-stage-kind={s.kind} data-route-stage-turn={p.turn}>
 <button type="button" onClick={()=>onSelect(target(p,s))} data-route-stage-id={target(p,s)}><small>{text(lang,'第 '+p.turn+' 轮','Turn '+p.turn)} · {stageCaption(s.kind,lang)}</small><strong>{s.kind==='parallel'&&p.members.some(m=>m.delegated)?text(lang,'分工进展','Delegated work'):routeTitle(s,lang)}</strong></button>
 {s.source!=='fact'?<small className="dsv-p027-attribution">{s.source==='local-evidence'?text(lang,'根据记录整理','From the records'):s.source==='public-note'?text(lang,'已知信息','Public statement'):text(lang,'AI 解读','AI reading')}</small>:null}
 <AcceptedMapText readings={p.members} lang={lang} level={level}/>
 {s.relations.filter(r=>r.type!=='sequence').map((r,i)=><span key={i} data-route-relation={r.type}>{r.label}</span>)}
 {p.members.flatMap(m=>m.delegated?.receipts??[]).map(r=><span key={r.call} className="dsv-p027-lane" data-p027-delegation={r.state}>{meaningText(r.outcome,lang)}</span>)}
 </li>)}</ol>
 {omitted.length?<MapDeferredStages className="dsv-r4-route-more" count={omitted.length} summary={<span data-r4-route-omitted={omitted.length} data-r4-omitted-issues={problems} data-r4-omitted-waits={waits}>{remainder}</span>}>{()=><ol>{omitted.map(({p,s})=><li key={p.key} data-route-stage-kind={s.kind} data-route-stage-turn={p.turn}><button type="button" data-r4-route-more-id={target(p,s)} onClick={()=>onSelect(target(p,s))}><small>{text(lang,'第 '+p.turn+' 轮','Turn '+p.turn)} · {stageCaption(s.kind,lang)}</small><strong>{s.headline}</strong></button><AcceptedMapText readings={p.members} lang={lang} level={level}/></li>)}</ol>}</MapDeferredStages>:null}
 {level!=='extreme'?report:null}
 </section>
}

