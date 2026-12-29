import {restoreReadingFocus} from '../readingFocus.ts'
import {authorizedMapCompletionHeadline} from '../mapCompletion.ts'
import {noteDisplay} from '../quoteLead.ts'
import {progressBeats} from '../storyBeats.ts'
import {explicitChoiceParts} from '../stageHighlights.ts'
import {decisionReportFromQuote} from '../decisionStage.ts'
import * as React from 'react'
import type {SnapshotResponse} from '../../core/types.ts'
import {visibleSemanticReading,type SemanticReadingSegment} from '../../core/summarizer/semanticSurface.ts'
import {currentReadingCommit,useLiveReadingGrant} from '../useLiveReadingGrant.ts'
import {indexBriefEvidence,targetBriefRef} from '../briefEvidence.ts'
import {mapTurnQuote} from '../mapPhaseQuote.ts'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'
import {JumpButton,type T} from './parts.tsx'

const deniedSnapshots=new WeakSet<SnapshotResponse>()
const say=(l:'zh'|'en',z:string,e:string)=>l==='zh'?z:e
const noteText=(s:string)=>s.replace(/^(?:公开说明|公开报告|公开发现)[：:][ \t]*/u,'')
/** Source lines belong to this exact live panel, never to a whole route or a past
 * turn simply because the user opened its inspector. The raw delivery is not read.
 * A viewing change or a receipt click only reads, never asks a provider again. */
type TrailProps={lead?:boolean;s:SnapshotResponse;turn:number;units:ReadonlySet<string>;anchor?:readonly string[];lang:'zh'|'en';t:T;onReceipt?:(id:string,opts?:EvidenceOpenOptions)=>void}
export function MapStageTrail(props:TrailProps){
 const {s,turn,units,anchor}=props,j=s.journey
 const headline=props.lead&&!anchor?authorizedMapCompletionHeadline(s,turn,units):undefined
 if(headline)return <aside className="dsv-map-p025-notes dsv-p027-lead" data-map-final="">
   <small>{say(props.lang,'最终答复','Final reply')}</small>
   <p dir="auto">{headline}</p>
 </aside>
 // A plain historical/empty selection must not mount a semantic clock, subscribe to
 // a proof or claim the host surface supports an enhanced React API.
 if(j.turns.at(-1)?.turnIndex!==turn||!j.turnActive||!units.size||!s.panelActive||s.preferences.factsOnly||s.preferences.paused||!s.preferences.firstRunNoticeAck||s.hostCapabilityWarning||j.catchUp||j.pendingConfirmation)return null
 if(!j.semanticNarrative&&(anchor||!mapTurnQuote(s,Date.now())))return null
 return <CurrentMapStageTrail {...props}/>
}
function CurrentMapStageTrail({s,turn,units,anchor,lang,t,onReceipt,lead=false}:TrailProps){
 const [,setEpoch]=React.useState(0),j=s.journey,ttl=Math.max(45000,3*(s.preferences.refreshIntervalSec??15)*1000)
 const focusRef=React.useRef<{button:HTMLElement;fallback:HTMLElement}|null>(null)
 const restoreLostSource=()=>{
   const held=focusRef.current
   if(!held||held.button.isConnected)return
   focusRef.current=null
   restoreReadingFocus(held.fallback)
 }
 React.useLayoutEffect(()=>{restoreLostSource();return ()=>{if(focusRef.current)queueMicrotask(restoreLostSource)}})
 const rememberFocus=(e:React.FocusEvent<HTMLElement>)=>{const target=e.target;if(!(target instanceof HTMLElement))return
   const host=e.currentTarget.closest('.dsv-overlay-dialog,.dsv-fishbone-tab')
   const fallback=host?.querySelector<HTMLElement>('.dsv-overlay-head .dsv-iconbtn,.dsv-map-view-toggle,[data-map-filter-open]')
   if(fallback)focusRef.current={button:target,fallback}}
 const modelCurrent=useLiveReadingGrant(j),commit=currentReadingCommit()
 // The separately authorized turn quote has its own lifetime. Withdrawing model
 // ownership alone must not remove the quote; leaving the page invalidates both.
 React.useLayoutEffect(()=>{
   if(!commit||typeof document==='undefined')return
   let live=true,installing=true,timer:ReturnType<typeof setTimeout>|undefined
   const loseNote=()=>{if(!live||deniedSnapshots.has(s))return;deniedSnapshots.add(s)
     const refresh=()=>setEpoch(n=>n+1);if(installing)refresh();else commit(refresh)}
   const visibility=()=>{if(document.visibilityState==='hidden')loseNote()}
   const stale=()=>{if(!live)return;const remaining=s.serverNow+ttl-Date.now()
     if(!Number.isFinite(remaining)||remaining<=0){loseNote();return}
     timer=setTimeout(stale,Math.ceil(remaining))}
   document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',loseNote)
   visibility();stale();installing=false
   return ()=>{live=false;if(timer!==undefined)clearTimeout(timer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',loseNote)}
 },[s,ttl,commit])
 const now=Date.now(),current=j.turns.at(-1)
 if(!current||current.turnIndex!==turn||!j.turnActive||!units.size||s.panelActive!==true||s.preferences.factsOnly||s.preferences.paused||!s.preferences.firstRunNoticeAck||s.hostCapabilityWarning||j.catchUp||!Number.isFinite(s.serverNow)||now-s.serverNow>=ttl||s.serverNow>now+2000||
  typeof document==='undefined'||document.visibilityState==='hidden'||deniedSnapshots.has(s)||j.pendingConfirmation)return null
 const tid=current.turnId,i=indexBriefEvidence(j,tid)
 if(!i||i.turnIndex!==turn)return null
 const readings=modelCurrent?visibleSemanticReading(j,tid,{now}):[]
 const rows=s.preferences.aiParticipation==='local-only'?readings.filter(line=>line.source==='local-evidence'):readings
 const locate=(seg:SemanticReadingSegment)=>{
  const r=seg.ref;if(!r||!units.has(r.unitId)||!i.units.has(r.unitId)||r.turnIndex!==turn||r.turnId!==tid||!Number.isSafeInteger(seg.at)||seg.at<1||seg.at>j.latestSeq)return
  if(r.callIds?.length){const target=targetBriefRef(i,r);if(!target?.options||!onReceipt)return;return {target}}
  const m=/^t([1-9]\d*):s([1-9]\d*)$/u.exec(r.stepId??'')
  if(!m||Number(m[1])!==turn||!Number.isSafeInteger(Number(m[2]))||r.eventSeq!==seg.at)return
  return {step:Number(m[2])}
 }
 const admitted=rows.flatMap((line)=>{
  if(!line.segments.length||anchor&&!line.segments.some(seg=>anchor.includes(seg.ref.unitId)))return []
  const links=line.segments.map(locate);if(links.some(x=>!x))return []
  return [{line,links}]
 })
 // A turn quote intentionally has no action ownership. Never display it under a
 // selected node, a filtered subset, or as a model-derived conclusion.
 const allVisible=current.units.every(u=>units.has(u.unitId))
 const quote=!!commit&&!anchor&&allVisible?mapTurnQuote(s,now):undefined
 const report=lead?decisionReportFromQuote(quote,lang):undefined
 const beats=lang==='zh'&&quote&&report&&report.statements.every(x=>x.role==='statement')?progressBeats(noteText(quote.text)):undefined
 const dup=quote&&admitted.some(({line})=>line.segments.some(seg=>seg.ref.eventSeq===quote.ref.eventSeq&&seg.text===quote.text))
 if(!admitted.length&&(!quote||dup))return null
 return <aside onFocusCapture={rememberFocus} className={lead?"dsv-map-p025-notes dsv-p027-lead":"dsv-map-p025-notes"} data-p027-turn-report={lead?turn:undefined} aria-label={say(lang,'路径依据','Path sources')}>
  {admitted.map(({line,links},k)=><div key={k} data-map-verified-line={line.relation} data-map-reading-origin={line.source}>
   <strong>{line.relation==='possible-link'?say(lang,'可能相关，仍待核对','Possible connection, not yet verified'):line.relation==='parallel'?say(lang,'分工与结果','Delegated work and replies'):line.relation==='sequence'?say(lang,'记录的先后顺序','Records in time order'):say(lang,'相关的步骤记录','Related action records')}</strong>
   <small>{line.source==='local-evidence'?say(lang,'根据记录整理','From the records'):line.source==='model-worded'?say(lang,'AI 概括','AI summary'):say(lang,'AI 选出的关联','Connection selected by AI')}</small>
   {/* The same owner-checked, current projection used by LiveModelReading.
       If an older protocol has no verified summary, show only its records.
       Never infer an outcome here or substitute a generic completion claim. */}
   {line.summary?.[lang]&&!line.segments.some(seg=>(lang==='en'&&seg.textEn?seg.textEn:seg.text)===line.summary?.[lang])?<p data-map-reading-summary="">{line.summary[lang]}</p>:null}
   <ol>{line.segments.map((seg,n)=>{const loc=links[n]!,isNote=seg.confidence==='reported',text=isNote?(seg.basisText??seg.text):lang==='en'&&seg.textEn?seg.textEn:seg.text
    return <li key={n} data-map-segment-role={seg.role} data-map-segment-seq={seg.at}><span>{seg.role==='earlier-note'?say(lang,'当时的原话：','Earlier statement: '):isNote?say(lang,'原话：','As reported: '):''}{isNote?noteText(text):text}</span>{loc.target?<button type="button" className="dsv-btn is-quiet" onClick={()=>onReceipt?.(loc.target!.id,loc.target!.options)}>{say(lang,'核对记录','View record')}</button>:<JumpButton sessionId={j.sessionId} turn={turn} seq={seg.ref.eventSeq} step={loc.step} label={say(lang,'定位到该步骤','Locate this step')} t={t} quiet/>}</li>})}</ol>
  </div>)}
  {quote&&!dup?<div data-map-turn-quote={quote.ref.eventSeq} data-p027-statement-source="">
    <header><small>{report?.label??(quote.earlier?say(lang,'当时的说明','Earlier statement'):say(lang,'本轮说明','Statement from this turn'))}</small></header>
    {beats?beats.map(b=><div className="dsv-p027-report-line" key={b.role} data-p027-statement-role="statement"><small>{b.role}</small><p dir="auto">{noteDisplay(b.text)}</p></div>):report?report.statements.filter(v=>!quote.earlier||v.role!=='reported-limit').map((v,i)=>{
     const pair=!quote.earlier&&v.role==='reported-choice'?explicitChoiceParts(v.text):undefined
     if(pair)return <div key={i} data-p027-statement-role={v.role} data-p028-choice="">
      <div className="dsv-p027-report-line"><small>{say(lang,'为什么','Reason given')}</small><p dir="auto">{noteDisplay(pair.reason)}</p></div>
      <div className="dsv-p027-report-line"><small>{say(lang,'方案取舍','Choice as reported')}</small><p dir="auto">{noteDisplay(pair.choice)}</p></div>
     </div>
     return <div className="dsv-p027-report-line" key={i} data-p027-statement-role={v.role}>{v.role!=='statement'?<small>{v.role==='reported-choice'?(quote.earlier?say(lang,'当时说明的取舍','Earlier reported choice'):say(lang,'方案取舍','Choice as reported')):say(lang,'尚未确定','Still open')}</small>:null}<p dir="auto">{noteDisplay(v.text)}</p></div>
    }):<p dir="auto">{noteDisplay(noteText(quote.text))}</p>}
    <details data-p027-quote-proof="" className="dsv-p027-source-fold"><summary>{say(lang,'查看出处','View source')}</summary>
    <span>{say(lang,'第 '+turn+' 轮 · 公开消息 #'+quote.ref.eventSeq,'Turn '+turn+' · Public message #'+quote.ref.eventSeq)}</span>
    <blockquote data-p027-quote-original={quote.ref.eventSeq} dir="auto">{noteText(quote.text)}</blockquote>
    <JumpButton sessionId={j.sessionId} turn={turn} label={say(lang,'定位到第 '+turn+' 轮','Locate turn '+turn)} t={t} quiet/></details>
  </div>:null}
 </aside>
}
