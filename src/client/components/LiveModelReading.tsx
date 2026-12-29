import * as React from 'react'
import type {SnapshotResponse} from '../../core/types.ts'
import type {TaskBrief} from '../../core/taskBrief.ts'
import {visibleSemanticReading,type SemanticReadingLine,type SemanticReadingSegment} from '../../core/summarizer/semanticSurface.ts'
import {targetBriefRef,type BriefEvidenceIndex,type BriefEvidenceHit} from '../briefEvidence.ts'
import {JumpButton,type T} from './parts.tsx'
import {ReadGlyph} from './LivePublicNote.tsx'
type LinkedSeg={seg:SemanticReadingSegment;hit?:BriefEvidenceHit;step?:number}
export type LiveLinkedReading={line:SemanticReadingLine;links:LinkedSeg[]}
export function selectLiveModelReading(snapshot:SnapshotResponse,brief:TaskBrief,index:BriefEvidenceIndex|null,opts:{historical:boolean;stale:boolean;now:number}):LiveLinkedReading|undefined{
 const {journey:j,preferences:p}=snapshot,turnId=brief.turnId
 if(!turnId||snapshot.panelActive!==true||snapshot.hostCapabilityWarning||p.factsOnly||p.paused||!p.firstRunNoticeAck||j.catchUp||opts.historical||opts.stale||brief.intervention.length||!Number.isFinite(snapshot.serverNow)||snapshot.serverNow>opts.now+2000||!index||index.turnId!==turnId)return
 const lines=visibleSemanticReading(j,turnId,{now:opts.now});if(lines.length!==1||p.aiParticipation==='local-only'&&lines[0]?.source!=='local-evidence')return
 const line=lines[0]!,links:LinkedSeg[]=[]
 for(const seg of line.segments){
   const r=seg.ref;if(r.turnId!==turnId||r.turnIndex!==index.turnIndex||!index.units.has(r.unitId))return
   if(r.callIds?.length===1){
     const hit=targetBriefRef(index,r)
     if(!hit||hit.options?.toolCallId!==r.callIds[0]||hit.id!==r.unitId)return
     links.push({seg,hit})
   }else{
     const parsed=typeof r.stepId==='string'?/^t([1-9]\d*):s([1-9]\d*)$/u.exec(r.stepId):null
     const step=Number(parsed?.[2])
     if(!parsed||Number(parsed[1])!==r.turnIndex||!Number.isSafeInteger(step)||!Number.isSafeInteger(r.eventSeq)||r.eventSeq!==seg.at||seg.confidence!=='reported')return
     links.push({seg,step})
   }
 }
 return links.length>=2?{line,links}:undefined
}
type Props={headline?:boolean;disclosure?:{open:boolean;change:(v:boolean)=>void};reading:LiveLinkedReading;lang:'zh'|'en';session:string;t:T;onEvidence:(id:string,opts?:BriefEvidenceHit['options'])=>void}
export function LiveModelReading({reading,lang,session,t,onEvidence,headline=false,disclosure}:Props){
 const {line,links}=reading,zh=lang==='zh',record=React.useId(),button=React.useRef<HTMLButtonElement>(null),[localOpen,setLocalOpen]=React.useState(false)
 const expanded=disclosure?.open??localOpen
 const setExpanded=(next:boolean)=>disclosure?disclosure.change(next):setLocalOpen(next)
 // Model chooses a relation; both ends verify every anchor before this view.
 // A filename, task name, tool category, shared wording or timing alone is not proof.
 const local=line.source==='local-evidence',hypothesis=line.relation==='possible-link'
 // summary is emitted by the verified core projection; do not derive or translate
 // it from task names, missing files, or model text at render time.
 const bound=line.summary?.[lang]
 const Boundary=headline?'h2':'p'
 const roles={ 'earlier-note':zh?'此前原话':'Earlier statement','public-note':zh?'公开原话':'Public statement',fact:zh?'已记录':'Recorded',failure:zh?'失败记录':'Failure',pending:zh?'仍待结果':'Pending'}
 const relation=hypothesis?(zh?'待核对的关联':'Possible connection'):line.boundary==='not-established'?(zh?'还缺对应的核对结果':'The question still needs a matching result'):line.boundary==='partial-return'?(zh?'子任务回复进度':'Subtask responses'):line.relation==='parallel'?(zh?'同时进行':'In parallel'):line.relation==='sequence'?(zh?'按先后顺序':'In time order'):(zh?'此前的说明与后续进展':'Earlier statement and later developments')
 const text=(seg:SemanticReadingSegment)=>seg.confidence==='reported'?seg.text:!zh&&seg.textEn?seg.textEn:zh?seg.text.replace(/^测试 (?=执行失败|正常退出)/u,'测试'):seg.text
 const source=(seg:SemanticReadingSegment)=>seg.basisText??text(seg)
 return <section className="dsv-reading-link" data-r12-model-synthesis={local?undefined:''} data-p026-local-reading={local?'':undefined} data-reading-relation={line.relation} data-reading-boundary={line.boundary} data-reading-origin={line.source} aria-label={local?(zh?'根据记录整理':'From the recorded events'):(zh?'有依据的 AI 解读':'AI interpretation with sources')}>
  <div className="dsv-note-heading"><span className="dsv-context-label">{local?(zh?'根据记录整理':'From the records'):hypothesis?(zh?'AI 解读 · 待核对的关联':'AI interpretation · possible connection'):(zh?'AI 解读':'AI interpretation')}</span>
   <button type="button" ref={button} className="dsv-note-source" onKeyDown={e=>{if(expanded&&e.key==='Escape'){e.preventDefault();e.stopPropagation();setExpanded(false)}}} data-p025-model-sources="" onClick={()=>setExpanded(!expanded)} aria-expanded={expanded} aria-controls={record}><ReadGlyph kind="note"/>{expanded?(zh?'收起依据':'Hide sources'):(zh?'查看判断依据':'View supporting records')}</button></div>
  {bound?<Boundary className="dsv-reading-conclusion" data-reading-boundary-text="">{bound}</Boundary>:<><div className="dsv-reading-relation">{relation}</div>{links.map(({seg})=><p key={seg.at} className="dsv-reading-segment" dir="auto"><span>{roles[seg.role]} · </span>{text(seg)}</p>)}</>}
  {expanded?<div id={record} className="dsv-reading-record dsv-source-record" data-p025-model-record="" role="region" aria-label={zh?'解读依据':'Interpretation sources'} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setExpanded(false);button.current?.focus({preventScroll:true})}}}>
   <div className="dsv-source-identity">{relation}</div><ol>{links.map(({seg,hit,step})=><li key={seg.at} data-p025-reading-ref={seg.at} data-proof-role={seg.role}>
    <span className="dsv-reading-ref-title">{roles[seg.role]} · {zh?'记录 ':'Event '}{seg.at}</span><p dir="auto">{source(seg)}</p>
    {hit?<button type="button" className="dsv-live-evidence" data-p025-segment-call="" aria-label={(zh?'查看这次调用：':'Show this call: ')+source(seg)} onClick={()=>onEvidence(hit.id,hit.options)}>{zh?'查看操作记录':'View action record'}</button>:<JumpButton sessionId={session} turn={seg.ref.turnIndex} step={step} seq={seg.ref.eventSeq} t={t} label={zh?'去原对话':'Open original conversation'} quiet/>}
   </li>)}</ol>
  </div>:null}
 </section>
}
