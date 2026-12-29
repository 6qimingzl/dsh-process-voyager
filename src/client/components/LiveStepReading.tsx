import * as React from 'react'
import type {SummaryLevel} from '../../core/types.ts'
import type {BriefRef} from '../../core/taskBrief.ts'
import {meaningText,type MeaningText} from '../actionMeaning.ts'
import {targetBriefRef,type BriefEvidenceIndex} from '../briefEvidence.ts'
import type {CurrentStep,LiveFocusRow} from '../liveStepFocus.ts'
import {CommandDisclosure,type CommandGrant} from './CommandDisclosure.tsx'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'
import {JumpButton,type T} from './parts.tsx'
export const STEP_CSS=`
.dsv-reader .dsv-live-step{margin:6px 0 12px;padding:10px 0 5px;border-top:1px solid var(--dsv-hairline)}
.dsv-live-step .dsv-step-kicker,.dsv-live-step .dsv-source-tag,.dsv-earlier-summary{color:var(--dsv-fg2);font-size:12px}
.dsv-live-step .dsv-step-kicker{display:flex;align-items:baseline;gap:8px;margin:0 0 5px;font-weight:600}
.dsv-live-step .dsv-step-kicker>small{margin-inline-start:auto;color:var(--dsv-fg2);font-weight:400}
.dsv-live-step .dsv-step-act{font-size:15px;font-weight:620;line-height:1.55;overflow-wrap:anywhere;margin:3px 0}
.dsv-live-step .dsv-step-finding,.dsv-live-step .dsv-step-purpose{margin:4px 0;line-height:1.65;overflow-wrap:anywhere}
.dsv-live-step .dsv-step-finding>span,.dsv-live-step .dsv-step-purpose>span{color:var(--dsv-fg2);margin-inline-end:.55em;font-size:12px}
.dsv-live-step .dsv-current-row[data-priority=error] .dsv-step-finding>span,.dsv-live-step .dsv-current-row[data-priority=waiting] .dsv-step-finding>span{color:var(--dsv-warn-text,var(--dsv-fg))}
.dsv-live-step .dsv-step-tools{display:flex;align-items:start;flex-wrap:wrap;gap:3px 12px;margin:3px 0 5px}
.dsv-live-step .dsv-step-tools button,.dsv-earlier-log>summary{min-height:28px}
.dsv-live-step .dsv-command-disclosure:has([aria-expanded=true]){flex-basis:100%}
.dsv-live-step .dsv-command-disclosure pre{padding:6px 9px;background:var(--dsw-alias-bg-hover,var(--dsv-bg));border:1px solid var(--dsv-hairline);border-radius:4px}
.dsv-live-step .dsv-current-row+.dsv-current-row{margin-top:7px;padding-top:6px;border-top:1px dotted var(--dsv-hairline)}
.dsv-earlier-log{border-top:1px solid var(--dsv-hairline);margin-top:7px;padding-top:3px}
.dsv-earlier-log>summary{cursor:pointer;line-height:1.6}.dsv-earlier-log>summary:focus-visible{outline:2px solid var(--dsv-accent,var(--dsv-fg));outline-offset:1px}
`
type Props={step:CurrentStep;lang:'zh'|'en';evidence:BriefEvidenceIndex|null;onEvidence:(id:string,opt?:EvidenceOpenOptions)=>void;onPath?:(ref:BriefRef)=>void;commandGrant?:CommandGrant;t:T;markPrimary:boolean;level:SummaryLevel;shownApprovals?:ReadonlySet<string>}
export function LiveStepReading({step,lang,evidence,onEvidence,onPath,commandGrant,t,markPrimary,level,shownApprovals}:Props){
 const zh=lang==='zh',copy=(z:string,e:string)=>zh?z:e,txt=(v:MeaningText)=>meaningText(v,lang)
 const src=(v:MeaningText)=>v.source==='public-note'?copy('原话','From the conversation'):v.source==='model-reading'?copy('模型解读','Model interpretation'):''
 const rank={error:3,waiting:2,review:1,normal:0},ranked=[...step.rows].sort((a,b)=>rank[b.meaning.priority]-rank[a.meaning.priority]||Number(b.open)-Number(a.open)||a.scope.seq-b.scope.seq)
 // The shortest view keeps every unresolved/error member; other returned
 // members are disclosed, never removed. The standard view adds facts about
 // the individual receipt boundaries, not model-generated completion claims.
 const critical=ranked.filter(r=>r.open||r.meaning.priority!=='normal')
 const cap=ranked.length>5?Math.max(3,critical.length):ranked.length
 const front=level==='extreme'&&critical.length?critical:ranked.slice(0,cap),rest=ranked.filter(r=>!front.includes(r))
 // One concise, named group for multiple ordinary confirmed reads in the
 // same exact step. The disclosure holds the original per-call controls once.
 const names=ranked.map(r=>{
  const o=r.meaning.outcome,a=r.meaning.action
  if(r.open||r.meaning.category!=='read'||r.meaning.memberCount!==1||r.meaning.priority!=='normal'||a.source!=='fact'||r.meaning.interpretation||
     !o||o.source!=='fact'||o.certainty!=='confirmed'||o.code!=='read-confirmed'||o.ref.turnId!==step.turnId||o.ref.unitId!==step.unitId||o.ref.callIds?.length!==1||o.ref.callIds[0]!==r.scope.callId)return ''
  return /^已查看 ([^\r\n]{1,46})$/u.exec(o.text)?.[1]??''
 })
 const namedReads=(level==='high'||level==='extreme')&&ranked.length>=2&&ranked.length<=3&&names.every(Boolean)&&new Set(names).size===names.length&&names.join('').length<=108
 const waiting=step.rows.filter(r=>r.open).length,returned=step.rows.filter(r=>!r.open&&r.receiptSeq!==undefined).length,unverified=step.rows.length-waiting-returned
 const stepRef=step.meaning.action.ref
 const publicLines=[step.meaning.purpose,step.meaning.reported].filter((l):l is MeaningText=>!!l&&l.source==='public-note'&&l.certainty==='reported'&&l.ref.stepId===step.stepId&&l.ref.turnId===step.turnId&&l.ref.unitId===step.unitId&&Number.isSafeInteger(l.ref.eventSeq))
 const capNote=level==='extreme'?0:level==='high'?1:2
 const note=(line:MeaningText)=><div key={line.code+'|'+line.ref.eventSeq} className="dsv-step-purpose" data-current-purpose={line.code==='semantic-purpose'?'purpose':'reported'} data-semantic-kind={line.code==='semantic-purpose'?'purpose':'reported'} data-semantic-certainty="reported" data-semantic-source="model">
  <span className="dsv-source-tag">{line.code==='semantic-purpose'?copy('说明的目的','Stated goal'):copy('公开说明','From the conversation')}</span> {txt(line)}
  <span className="dsv-semantic-ref"><small>{copy('第 '+step.turnIndex+' 轮，第 '+step.step+' 步，记录 '+line.ref.eventSeq,'Turn '+step.turnIndex+', step '+step.step+', event '+line.ref.eventSeq)}</small> <JumpButton sessionId={step.sessionId} turn={step.turnIndex} step={step.step} seq={line.ref.eventSeq} label={copy('打开来源轮次','Open source turn')} t={t} quiet/></span></div>
 const sentence=(r:LiveFocusRow,n:number)=>{
  const a=r.meaning.action,o=r.meaning.outcome,ref={...a.ref,unitId:step.unitId,callIds:[r.scope.callId]},hit=targetBriefRef(evidence,ref)
  const approvalShown=o?.code==='approval-request'&&shownApprovals?.has(r.scope.callId)===true
  const model=r.meaning.interpretation
  const picked=o?.source==='fact'&&o.certainty==='confirmed'&&r.meaning.priority==='normal'&&model?.source==='model-reading'&&model.certainty==='confirmed'?model:undefined
  const combined=!!o&&a.source==='fact'&&o.source==='fact'&&o.certainty==='confirmed'&&((a.code==='file-activity'&&o.code==='read-confirmed')||(a.code==='file-activity'&&o.code==='files-confirmed'))
  // A single factual outcome can identify this action. Keep independent links
  // to this exact call/receipt. A model or different member never substitutes.
  const alone=!!o&&a.source==='fact'&&(a.code==='tool-activity'||a.code==='file-activity'&&r.meaning.category==='read'&&o.code==='awaiting-receipt')&&o.source==='fact'&&!picked&&!model&&!approvalShown&&r.meaning.memberCount===1&&o.ref.callIds?.length===1&&o.ref.callIds[0]===r.scope.callId&&(
    o.code==='branch-awaiting-reply'||o.code==='awaiting-receipt'&&['test','command','build','read'].includes(r.meaning.category)||o.certainty==='confirmed'&&['command-exit-zero','command-nonzero','test-reported-pass','test-exit-zero'].includes(o.code))
  return <div className="dsv-current-row" data-meaning-member="" {...(picked?{'data-semantic-kind':'result','data-semantic-certainty':'evidence-backed','data-semantic-source':'model'}:{})} key={r.scope.callId} data-priority={r.meaning.priority}>
   <h4 className="dsv-step-act" {...(alone&&o?{'data-meaning-outcome':o.certainty,'data-reading-fact-head':o.code}:{})}>{picked&&combined?<small className="dsv-source-tag">{copy('模型解读 · 已有结果','Model interpretation · receipt linked')} · </small>:src(a)?<small className="dsv-source-tag">{src(a)} · </small>:null}{(combined||alone)&&o?txt(picked??o):approvalShown?copy('准备','Prepare to ')+txt(a):txt(a)}</h4>
   {o&&!combined&&!alone&&!approvalShown?<p className="dsv-step-finding" data-meaning-outcome={o.certainty}>{o.certainty==='pending'&&o.code!=='approval-request'?null:<span>{o.certainty==='reported'?copy('公开说明','From the conversation'):o.code==='approval-request'?copy('等待确认：','Awaiting confirmation:'):copy('结果：','Result:')}</span>}{picked?copy('模型解读 · ','Model interpretation · '):src(o)&&o.source!=='public-note'?src(o)+' · ':null}{txt(picked??o)}</p>:null}
   {level==='low'?<small className="dsv-source-tag" data-reading-evidence-detail="">{copy('请求记录 '+r.scope.seq,'Request event '+r.scope.seq)}{r.receiptSeq?copy(' · 结果记录 '+r.receiptSeq,' · receipt event '+r.receiptSeq):''}{r.durationMs!==undefined?copy(' · 间隔 '+(r.durationMs<1000?r.durationMs+' 毫秒':(r.durationMs/1000).toFixed(1)+' 秒'),' · '+(r.durationMs<1000?r.durationMs+' ms':(r.durationMs/1000).toFixed(1)+' s')):''}</small>:null}
   <div className="dsv-step-tools">{hit?<button type="button" className="dsv-task-inline-link" {...(markPrimary&&n===0?{'data-r12-open-brief-evidence':''}:{})} onClick={()=>onEvidence(hit.id,{...hit.options,...(r.shell?{commandScope:r.scope}:{})})}>{copy('查看这次记录','View this record')}</button>:null}
    {onPath&&step.rows.length>1?<button type="button" className="dsv-task-inline-link" onClick={()=>onPath(ref)}>{copy('定位这一项','Locate this action')}</button>:null}
    {r.shell?<CommandDisclosure scope={r.scope} grant={commandGrant} lang={lang}/>:null}
   </div>
  </div>
 }
 return <section className="dsv-live-step" {...(markPrimary?{'data-r12-current':''}:{})} data-r121-current-step="" data-current-step-index={step.step} aria-label={copy('当前步骤详情','Current step details')}>
  <style>{STEP_CSS}</style><div className="dsv-step-kicker"><span>{step.openCount?copy('正在处理的步骤','Current step'):copy('最近记录的步骤','Latest recorded step')}</span><small>{copy('第 '+step.step+' 步','Step '+step.step)}</small></div>
  {level==='medium'||level==='low'?step.rows.length>1?<p className="dsv-step-finding" data-current-receipt-balance=""><span>{copy('本步进展：','This step:')}</span>{[waiting?copy(waiting+' 项正在等结果',waiting+' awaiting results'):'',returned?copy(returned+' 项已返回',returned+' returned'):'',unverified?copy(unverified+' 项返回状态未知',unverified+' with unknown return status'):''].filter(Boolean).join(zh?'；':'; ')}</p>:null:null}
  {namedReads?<div className="dsv-episode" data-current-read-group=""><details><summary><span>{zh?'已查看'+names.map(n=>'「'+n+'」').join('、'):'Inspected '+names.join(', ')}</span> <small>{zh?names.length+' 项操作':names.length+' actions'}</small></summary>{front.map(sentence)}</details></div>:front.map(sentence)}{rest.length?<details data-more-step-actions=""><summary>{copy('本步其余 '+rest.length+' 项','Other '+rest.length+' actions in this step')}</summary>{rest.map((r,i)=>sentence(r,i+front.length))}</details>:null}
  {publicLines.slice(0,capNote).map(note)}
  {step.previous&&(level==='medium'||level==='low')?<p data-recent-step-context="" className="dsv-step-finding"><span>{copy('较早的第 '+step.previous.step+' 步：','Earlier step '+step.previous.step+':')}</span>{txt(step.previous.meaning.outcome!)}</p>:null}
  {publicLines.length>capNote?<details data-additional-stated-notes=""><summary>{copy('查看其他已知信息','More public source notes')}</summary>{publicLines.slice(capNote).map(note)}</details>:null}
  {onPath&&step.rows.length===1?<button type="button" className="dsv-task-inline-link" data-r121-locate-current="" {...(markPrimary?{'data-r12-open-brief-path':''}:{})} onClick={()=>onPath({...stepRef,unitId:step.unitId,callIds:[step.rows[0].scope.callId]})}>{copy('在图中定位这一步','Locate this step in the map')}</button>:null}
 </section>
}