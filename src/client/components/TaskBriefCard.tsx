import {overlapsNumbers} from '../noteOverlap.ts'
import {StoryTaskBrief} from './StoryBriefContent.tsx'
import {earlierEmphasis} from '../quoteLead.ts'
import {progressReadings,earlierObservation} from '../storyBeats.ts'
import {workHeadline,foldedLabel,returnedLabel,revisionStory,pictureLabel,materialSummary} from '../operationStory.ts'
import * as React from 'react'
import {taskBriefForJourney,type BriefItem,type BriefRef} from '../../core/taskBrief.ts'
import { readingModes,readingModesInOrder,readingPolicy,readingSentence,episodeLabel,isGenericOutcome,priorInterruptedContext,laterVisibleTest,readingClauseKey,samePriorPublicQuote } from '../liveReading.ts'
import {linkedSemanticReading} from '../liveSemanticReading.ts'
import {buildActionMeaningIndex} from '../actionMeaning.ts'
import {selectCurrentStep} from '../liveStepFocus.ts'
import {LiveStepReading} from './LiveStepReading.tsx'
import {LivePublicNote,ReadGlyph} from './LivePublicNote.tsx'
import {useRemovedReadingFocus} from '../readingFocus.ts'
import {LiveModelReading,selectLiveModelReading} from './LiveModelReading.tsx'
import {useLiveReadingGrant} from '../useLiveReadingGrant.ts'
import {useReadingDisclosure} from '../useReadingDisclosure.ts'
import {readingDisclosureScope} from '../readingDisclosureScope.ts'
import type {CommandGrant} from './CommandDisclosure.tsx'
import { LIVE_READER_CSS } from '../liveReadingStyles.ts'
import {retryOutcome,processHint,briefSurface,type PublicBriefQuote} from '../briefSurface.ts'
import {indexBriefEvidence,targetBriefItem,targetBriefRef} from '../briefEvidence.ts'
import type {SnapshotResponse} from '../../core/types.ts'
import type {EvidenceOpenOptions} from './EvidenceDrawer.tsx'
import {settingsLang} from './settingsStrings.ts'
import {JumpButton,type T} from './parts.tsx'
import {readProgressTitle} from '../stageHighlights.ts'
import {acceptedUnitReadings} from '../acceptedUnitReading.ts'
import {verifiedChangeTitle} from '../../core/fileOutcome.ts'
import {completionOutcomeSummary,type CompletionOutcomeSummary,type CloseoutLine} from '../../core/liveView.ts'
import {foldLiveRows,liveResultGroups,buildLiveOverview,publicOverviewNote,earlierTestFailure,samePublicStatement,type LiveOverview} from '../liveOverview.ts'

function ActionIcon({item}:{item:BriefItem}){
 const code=item.code
 const d=code.startsWith('read')?'M5 2h9l5 5v15H5z M14 2v6h5 M9 12h6 M9 16h5':
  code.startsWith('search')?'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6':
  code.includes('files')?'M3 21l1-5L17 3l4 4L8 20z M14 6l4 4':
  code==='test-failed'?'M4 4h16v16H4z M9 9l6 6 M15 9l-6 6':
  code.startsWith('test')?'M4 4h16v16H4z M8 9h8 M8 13h5':
  code.startsWith('branch')?'M6 4v16 M6 14Q18 14 18 4 M3 7l3-3 3 3 M15 7l3-3 3 3':
  code.startsWith('command')?'M3 4h18v16H3z M7 9l3 3-3 3 M13 15h4':'M3 12h5l3-8 4 16 2-8h4'
 return <svg className="dsv-action-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d}/></svg>
}
type Props={actionView?:{open:boolean;toggle:()=>void};returnOwner?:{from:number;to:number;actionId?:string};readingVisible?:boolean;commandGrant?:CommandGrant;onBriefLevel?:(level:keyof typeof readingModes)=>void;snapshot:SnapshotResponse;now:number;t:T;onEvidence:(id:string,options?:EvidenceOpenOptions)=>void;onPath?:(ref:BriefRef)=>void;selectedTurnId?:string;onChooseTurn?:(turnId?:string)=>void}
const copy={
 zh:{eyebrow:'任务概览',untitled:'当前任务',pending:'需要你',waiting:'等待结果',review:'需要检查',done:'本轮已结束',working:'进行中',interrupted:'已中断',reply:'已答复',now:'最新进展',why:'为什么',progress:'已取得的进展',issues:'待核实',excluded:'本次检索未找到',next:'下一步',action:'需要你处理',none:'暂时没有需要你确认的事。',unknown:'当前信息不完整，尚不能核实是否需要你处理。',reference:'查看操作记录',path:'在路径中定位',possible:'模型推测，未证实',fact:'已确认',unconfirmed:'尚未确认',noCurrent:'还没有足够的可见进展。',more:'查看其余经过',collapse:'收起经过',history:'查看轮次记录',closeHistory:'收起历史记录',detail:'详细状态与解读',request:'查看原请求'},
 en:{eyebrow:'Task brief',untitled:'Current task',pending:'Your input is needed',waiting:'Awaiting results',review:'Needs review',done:'Turn ended',working:'In progress',interrupted:'Interrupted',reply:'Reply sent',now:'Current progress',why:'Why',progress:'Confirmed progress',issues:'Still to check',excluded:'Not found in this search',next:'Next step',action:'Needs your input',none:'No request for your input has been received.',unknown:'The record is incomplete; whether you need to act is not confirmed.',reference:'View action record',path:'Locate on the path',possible:'Model interpretation, unverified',fact:'Confirmed',unconfirmed:'Not confirmed',noCurrent:'There is not enough recorded progress yet.',more:'See context and evidence',collapse:'Hide context',history:'Show turn history',closeHistory:'Hide turn history',detail:'Detailed status and interpretation',request:'Open original request'}
} as const
export const r12BriefCopy=()=>copy[settingsLang()]
const closeoutCopy={
 zh:{final:'其他结论',reasons:'判断依据',deliverables:'交付内容',confirmed:'已确认的操作',limits:'范围与限制',pending:'待核实',evidenceLimits:'还不能确认的结果',verification:'验证情况',plans:'计划（未确认完成）',interpretation:'AI 解读（非独立事实）',speculation:'推测（未证实）',reported:'来自答复，未独立核实',facts:'操作记录',mixed:'操作结果或公开答复',pendingTag:'待核实',evidenceTag:'结果说明',planTag:'尚未确认完成',aiTag:'非独立事实',specTag:'未证实',full:'查看最终答复全文（公开答复 · 未独立核实）',secondary:'本轮统计 · '},
 en:{final:'Final conclusions',reasons:'Key reasons',deliverables:'Reported deliverables',confirmed:'Confirmed facts & delivery',limits:'Unfinished requirements & limits',pending:'To verify',evidenceLimits:'Evidence limits (not independently verified)',verification:'Verification claims in the public reply',plans:'Plans (not confirmed done)',interpretation:'AI interpretation (not independent facts)',speculation:'Speculation (unverified)',reported:'Public reply · not independently verified',facts:'Tool receipts / records',mixed:'Receipts or public reply',pendingTag:'To verify',evidenceTag:'Receipt limits',planTag:'Not confirmed done',aiTag:'Not independent facts',specTag:'Unverified',full:'View the full final reply (public reply · not independently verified)',secondary:'Secondary: '},
} as const
/**
 * FIX14 closeout block: business conclusion first; confirmed receipts and
 * reported statements carry explicit, separate attribution; file/tool counts
 * are only a secondary footnote. Plans are never rendered as done work.
 */
export function CloseoutOutcomeBlock({summary,lang,showHeadline=true}:{summary:CompletionOutcomeSummary;lang:'zh'|'en';showHeadline?:boolean}){
 const c=closeoutCopy[lang]
 // A short scenario table may already be rendered in its entirety in the
 // heading. Drop only rows whose every labelled value remains visible.
 const coveredByHeading=(x:CloseoutLine)=>{
  const h=summary.headline.text
  if(h.includes(x.text))return true
  if(x.code!=='reply-verdict')return false
  const cells=x.text.replace(/[。；]+$/u,'').split('；').map(v=>v.trim())
  return cells.length>=2&&cells.every(v=>{
   const m=/^(?:情景|场景|条件|阶段|班次|时间段|组别|批次|地区|类别|同时在场|人数|规模|数量|判定|结论|复核结论|结果)[：:]\s*(.+)$/u.exec(v)
   return !!m&&h.includes(m[1]!)
  })
 }
 const section=(key:string,title:string,tag:string,items:CloseoutLine[],certainty:string)=>items.length?<section key={key} className={`dsv-closeout-section is-${key}`} data-closeout-section={key} data-closeout-certainty={certainty}>
  <h4 className="dsv-closeout-title">{title}<span className="dsv-closeout-tag" data-closeout-attribution> · {tag}</span></h4>
  <ul className="dsv-closeout-list">{items.map(l=><li key={l.key} className={`dsv-closeout-item is-${l.certainty}`} data-closeout-item={l.code} data-closeout-certainty={l.certainty}>{l.text}</li>)}</ul>
 </section>:null
 return <div className="dsv-closeout" data-r12-closeout="v1" data-closeout-status={summary.status} data-closeout-headline-certainty={summary.headline.certainty}>
  {showHeadline?<p className="dsv-closeout-headline" data-closeout-headline={summary.headline.certainty}>{summary.headline.text}</p>:null}
  {section('conclusions',c.final,c.reported,summary.conclusions.filter(x=>!coveredByHeading(x)&&!summary.headline.text.includes(x.text.replace(/[。.!！]+$/u,''))),'reported')}
  {section('reasons',c.reasons,c.reported,summary.reasons.filter(x=>!summary.headline.text.includes(x.text)),'reported')}
  {section('deliverables',c.deliverables,c.reported,summary.deliverables.filter(x=>summary.headline.certainty!=='reported'||!coveredByHeading(x)),'reported')}
  {section('confirmed',c.confirmed,c.facts,summary.confirmed.filter(x=>x.code!=='reply-recorded'),'confirmed')}
  {section('limits',c.limits,c.mixed,summary.limits.filter(x=>x.certainty!=='reported'||!summary.headline.text.includes(x.text)),'mixed')}
  {section('pending',c.pending,c.pendingTag,summary.pending,'pending')}
  {section('evidenceLimits',c.evidenceLimits,c.evidenceTag,summary.evidenceLimits,'pending')}
  {section('verification',c.verification,c.reported,summary.verification,'reported')}
  {section('plans',c.plans,c.planTag,summary.plans,'reported')}
  {section('interpretation',c.interpretation,c.aiTag,summary.interpretation,'ai-interpretation')}
  {section('speculation',c.speculation,c.specTag,summary.speculation,'inference')}
  {summary.aiWithheld&&summary.staleAiNotice?<p className="dsv-closeout-note" data-closeout-ai-withheld="">{summary.staleAiNotice}</p>:null}
  <p className="dsv-closeout-stats" data-closeout-stats="">{c.secondary}{summary.statsText}</p>
  <details className="dsv-closeout-full" data-closeout-full-reply=""><summary>{summary.reply.truncated?(lang==='zh'?'查看答复节选（部分内容已省略）':'View excerpt (some content omitted)'):c.full}</summary><div className="dsv-closeout-reply" style={{whiteSpace:'pre-wrap'}} data-closeout-reply-text="">{summary.reply.text}</div></details>
 </div>
}
export function TaskBriefCard(props:Props){
 // The product has one live reading surface. Historical experiments cannot
 // become an alternative default when a ticket or model result is absent.
 return <StoryTaskBrief {...props}/>
}
function LegacyTaskBriefCard({readingVisible=true,commandGrant,onBriefLevel,snapshot,now,t,onEvidence,onPath,selectedTurnId,onChooseTurn}:Props){
 const {journey:rawJourney,preferences}=snapshot,lang=settingsLang(),c=copy[lang],factsOnly=preferences.factsOnly||!preferences.firstRunNoticeAck
 const issuedReading=useLiveReadingGrant(rawJourney)
 const grantCurrent=readingVisible&&issuedReading
 const journey=React.useMemo(()=>{if(grantCurrent||!rawJourney.semanticNarrative)return rawJourney;const clean={...rawJourney};delete clean.semanticNarrative;return clean},[rawJourney,grantCurrent])
 const latest=journey.turns.at(-1),historical=selectedTurnId!==undefined&&selectedTurnId!==latest?.turnId
 // This projection does not read the clock. Freshness is evaluated below, without rebuilding all receipt facts on each timer tick.
 const brief=React.useMemo(()=>taskBriefForJourney(journey,{turnId:selectedTurnId,factsOnly}),[journey,selectedTurnId,factsOnly])
 const [expanded,setExpanded]=React.useState(false);const detailId=React.useId(),currentId=React.useId()
 React.useEffect(()=>setExpanded(false),[brief.turnId])
 const text=(item:BriefItem)=>readingSentence(item,lang)
 const seq=React.useMemo(()=>{
  const index=new Map<string,number>()
  for(const u of journey.turns.find(t=>t.turnId===brief.turnId)?.units??[])for(const call of u.tools??[]){
   if(call.turnId===brief.turnId&&call.sessionId===journey.sessionId)index.set(JSON.stringify([u.unitId,call.toolCallId]),call.resultSeq??call.seq)
  }
  return index
 },[journey,brief.turnId])
 const order=React.useMemo(()=>new Map([...seq.values()].sort((a,b)=>a-b).map((s,i)=>[s,i])),[seq])
 const sequence=(i:BriefItem)=>(i.ref.callIds??[]).reduce((n,id)=>Math.max(n,seq.get(JSON.stringify([i.ref.unitId,id]))??0),0)
 const level=preferences.liveSummaryLevel,policy=readingPolicy(level),limit=(readingModes[level]??readingModes.high).groups
 const mayExplain=!historical&&!preferences.paused&&now-snapshot.serverNow<=Math.max(45000,3*(preferences.refreshIntervalSec??15)*1000)
 // The surface sorts the entire evidence list. Clock ticks are irrelevant
 // unless the explanation permission or freshness actually changes.
 const {urgent,primary:prime,firstReport,heroReport,extraReports,visibleReview,otherReview,notices,progressGroups,visibleProgress,restProgress,firstWhy,firstExcluded,firstNext,otherWhy,otherExcluded,otherNext,otherCurrent,hasMore}=React.useMemo(()=>briefSurface(brief,lang,!!factsOnly,{sequence,order,limit,explain:mayExplain}),[brief,lang,factsOnly,order,seq,limit,mayExplain])
 const evidenceIndex=React.useMemo(()=>indexBriefEvidence(journey,brief.turnId),[journey,brief.turnId])
 const evidenceTarget=(ref:BriefRef)=>targetBriefRef(evidenceIndex,ref)
 const itemTarget=(item:BriefItem)=>targetBriefItem(evidenceIndex,item)
 const open=(item:BriefItem)=>{const hit=itemTarget(item);if(hit)onEvidence(hit.id,hit.options)}
 const selected=React.useMemo(()=>journey.turns.filter(t=>t.turnId===brief.turnId),[journey.turns,brief.turnId])
 const replyFact=selected.length===1?selected[0].finalAnswer:undefined
 // A recorded answer and a successful job are different. If the only
 // observed action was replying and no concrete work/issue remains, don't
 // make the absence of a task receipt sound like a failed ordinary answer.
 const replyOnly=brief.state==='reply-sent'&&replyFact?.present===true&&replyFact.hasReply!==false&&replyFact.turnStatus==='completed'&&
   Number.isSafeInteger(replyFact.seq)&&replyFact.seq!>0&&replyFact.seq!<=journey.latestSeq&&
   replyFact.remainingWork?.state!=='known'&&replyFact.hasUnfinishedWork!==true&&selected[0].units.every(u=>!u.toolCallIds.length&&!(u.tools??[]).length)&&
   !brief.intervention.length&&!brief.review.length&&!brief.current.length&&brief.progress.every(i=>i.code==='reply-recorded')&&
   brief.next.every(isGenericOutcome)&&!brief.excluded.length
 // Receiving no quotable reply in this brief is not proof the user received
 // none. A turn with no work records should not read like a failed delivery.
 const unansweredView=brief.state==='ended'&&selected.length===1&&selected[0].units.every(u=>!u.toolCallIds.length&&!(u.tools??[]).length)&&
  !brief.intervention.length&&!brief.current.length&&!brief.review.length&&!brief.progress.length&&!brief.reported.length&&!brief.excluded.length&&
  brief.next.every(isGenericOutcome)&&!replyFact?.present&&brief.turnIndex!==undefined
 const stateLabel=brief.state==='waiting-user'?c.pending:brief.state==='waiting-receipt'?c.waiting:brief.state==='needs-review'?c.review:brief.state==='interrupted'?c.interrupted:brief.state==='reply-sent'?c.reply:brief.state==='ended'?c.done:brief.state==='working'?c.working:''
 const refreshWindow=Math.max(45000,3*(preferences.refreshIntervalSec??15)*1000),stale=Number.isFinite(snapshot.serverNow)&&now-snapshot.serverNow>refreshWindow
 // Same ledger as the map; live keeps the current step complete and compresses
 // earlier calls. Do not rebuild all deterministic facts on a ticking clock.
 const priorStop=!historical&&!stale&&!preferences.paused&&snapshot.panelActive===true&&!snapshot.hostCapabilityWarning&&!journey.catchUp?priorInterruptedContext(journey,brief.turnId,brief.goal):undefined
 const hasClockProof=journey.semanticNarrative!==undefined,proofClock=hasClockProof?now:snapshot.serverNow
 const meaning=React.useMemo(()=>brief.turnId?buildActionMeaningIndex(journey,{turnId:brief.turnId,factsOnly:!!factsOnly,paused:!!preferences.paused,historical,stale,now:proofClock}):undefined,[journey,brief.turnId,factsOnly,preferences.paused,historical,stale,proofClock])
 const focus=React.useMemo(()=>!historical&&!stale&&Number.isFinite(snapshot.serverNow)&&meaning?selectCurrentStep(journey,brief.turnId,meaning):undefined,[journey,brief.turnId,meaning,historical,stale,snapshot.serverNow])
 // Hide only the exact same approval already rendered above. Different
 // calls or missing ownership remain independent (no name-based dedup).
 const shownApprovals=new Set(urgent.flatMap(i=>{
  const hit=i.code==='approval-request'&&i.ref.callIds?.length===1?itemTarget(i):null
  return focus&&hit?.id===focus.unitId&&hit.options?.toolCallId===i.ref.callIds![0]?[hit.options.toolCallId]:[]
 }))
 const inFocus=(r:BriefRef)=>!!focus&&r.unitId===focus.unitId&&r.turnId===focus.turnId&&!!r.callIds?.length&&r.callIds.every(k=>focus.rows.some(x=>x.scope.callId===k))
 const uncertain=!historical&&stale||brief.state==='no-turn'||!journey.turns.length||!!(!historical&&journey.pendingConfirmation&&journey.turnActive&&!urgent.length)
 const pair=lang==='zh'?retryOutcome(prime,firstWhy,visibleReview):undefined
 const linked=pair&&prime&&itemTarget(prime)&&itemTarget(pair.retry)?pair:undefined
 const laterCandidate=!linked&&!urgent.length?laterVisibleTest(evidenceIndex,focus?brief.review.find(i=>i.code==='command-nonzero'&&i.confidence==='confirmed'&&!inFocus(i.ref)):prime,visibleProgress,journey.latestSeq):undefined
 // Keep chronological wording on the same first confirmed failing row that
 // the brief actually displays, including the still-active latest step.
 const laterTest=(!focus||laterCandidate&&inFocus(laterCandidate.ref))?laterCandidate:undefined
 const earlierPrimeIsProven=!!laterTest&&!!prime&&prime.kind==='review'&&laterVisibleTest(evidenceIndex,prime,[laterTest],journey.latestSeq)===laterTest
 const recent=progressGroups.at(-1)??[]
 const mostRecent=recent.at(-1)
 const joined=!!prime&&recent.length>1&&mostRecent===prime
 const canExplain=Number.isFinite(snapshot.serverNow)&&lang==='zh'&&!historical&&!stale&&!factsOnly&&!preferences.paused&&journey.turnActive&&!urgent.length&&!brief.current.length&&
   mostRecent&&order.get(sequence(mostRecent))===order.size-1&&(joined||!prime||sequence(prime)<sequence(recent[0]))&&firstWhy?.confidence!=='ai-interpretation'
 const hint=canExplain&&recent.every(i=>!!itemTarget(i))?processHint(brief.goal,recent,prime):''
 function episode(rows:BriefItem[]){
  const item=rows[0]
  if(rows.length===1)return line(item,true)
  return <li className="dsv-episode" key={item.key} data-action-count={rows.length}>
   <details><summary {...(joined&&rows.at(-1)===prime?{id:currentId,'data-r12-current':''}:{})}><ActionIcon item={item}/><span>{episodeLabel(rows,lang)}</span><small>{rows.length}{lang==='zh'?' 项操作':' actions'}</small></summary>
    {policy.evidence?<span className="dsv-reader-source">{lang==='zh'?'逐项依据':'Supporting actions'}</span>:null}<ul>{rows.map(i=>line(i,true))}</ul>
   </details>
  </li>
 }
 function line(item:BriefItem,compact=false){
   const hit=itemTarget(item),rowText=(item===laterTest?(lang==='zh'?'随后一条测试记录：':'A later test record: '):'')+text(item)
   if(compact&&hit)return <li key={item.key} data-r12-kind={item.kind} data-r12-certainty={item.confidence} data-dsv-fact-unit={item.ref.unitId} data-dsv-call-ids={JSON.stringify(item.ref.callIds??[])}>
    <button type="button" className="dsv-action-row" title={c.reference} aria-label={rowText+' · '+c.reference} onClick={()=>open(item)}>
     <ActionIcon item={item}/><span>{rowText}</span><span aria-hidden="true">›</span>
    </button>
   </li>
   return <li key={item.key} data-r12-kind={item.kind} data-r12-certainty={item.confidence} data-dsv-fact-unit={item.confidence==='confirmed'?item.ref.unitId:undefined} data-dsv-call-ids={JSON.stringify(item.ref.callIds??[])}>
   {compact?<ActionIcon item={item}/>:null}
   <span>{item.confidence==='ai-interpretation'?<span className="dsv-task-source">{c.possible} · </span>:null}{text(item)}</span>
   {hit?<button type="button" className="dsv-task-inline-link" aria-label={c.reference+'：'+text(item)} onClick={()=>open(item)}>{c.reference}</button>:null}
   {item.code==='retry-linked'?(item.related??[]).map(r=>{const o=evidenceTarget(r);return o?<button key={r.unitId+'|'+(r.callIds??[]).join('|')} className="dsv-task-inline-link" type="button" onClick={()=>onEvidence(o.id,o.options)}>{lang==='en'?'See this retry':'查看这次重试'}</button>:null}):null}
  </li>}
 function reviewList(items:BriefItem[]){
  const rows=items.map(item=>({key:item.key,kind:'partial' as const,text:text(item),item,code:item.code,confidence:item.confidence,tone:'pending' as const}))
  return foldLiveRows(rows).map(group=>{
   const head=group[0]!
   return group.length===1?line(head.item!):<li key={head.key}><details className="dsv-f7-fold" data-f7-count={group.length}>
    <summary>{head.text} <strong>×{group.length}</strong></summary>
    <ul>{group.map(r=>line(r.item!))}</ul>
   </details></li>
  })
 }
 function group(title:string,items:BriefItem[],key:string){return items.length?<section className="dsv-task-group" data-r12-brief-group={key}><h4>{title}</h4><ul>{key==='progress'?progressGroups.map(episode):key==='review'||key==='review-more'?reviewList(items):items.map(i=>line(i))}</ul></section>:null}
 function levelPicker(){return onBriefLevel?<div className="dsv-reader-levels" role="group" aria-label={t('level.label')} title={t('level.noCall')}>
  <span>{lang==='zh'?'显示内容':'View detail'}</span>{readingModesInOrder.map(key=><button type="button" key={key} className="dsv-reader-level" data-summary-level={key} aria-pressed={key===level}
   title={(lang==='zh'?readingModes[key].hintZh:readingModes[key].hintEn)+' · '+t('level.noCall')} onClick={()=>onBriefLevel(key)}>{readingModes[key][lang]}</button>)}</div>:null}
 const firstRef=prime&&itemTarget(prime)
 const pathItem=prime??urgent.find(i=>!!itemTarget(i)),pathHit=pathItem?itemTarget(pathItem):undefined
 const pathRef=pathItem?(pathHit?{...pathItem.ref,unitId:pathHit.id,callIds:pathHit.options?.evidenceToolCallIds}:pathItem.ref):brief.turnId&&brief.turnIndex!==undefined?{turnId:brief.turnId,turnIndex:brief.turnIndex}:null
 const visibleFocusNotes=focus?[focus.meaning.purpose,focus.meaning.reported].filter(v=>!!v&&v.source==='public-note'&&v.certainty==='reported'&&v.ref.stepId===focus.stepId&&v.ref.turnId===focus.turnId&&v.ref.unitId===focus.unitId&&Number.isSafeInteger(v.ref.eventSeq)).slice(0,level==='extreme'?0:level==='high'?1:2):[]
 const quote=(i:PublicBriefQuote,front=false)=>{if(semantic.some(x=>x.clause.confidence==='reported'&&samePublicStatement(i,x.clause)))return null
  if(focus&&visibleFocusNotes.some(v=>!!v&&samePriorPublicQuote(journey.sessionId,focus,v,i)))return null
  const earlier=i.code==='prior-public-note',label=lang==='en'?(earlier?(front?'Latest public note in this turn':'Earlier public note'):'Original reply'):(earlier?(front?'本轮最新信息':'此前的说明'):'原答复称')
  return <div key={i.key} className="dsv-task-quote" data-recent-public-note={front?'turn':undefined} data-r12-source={i.code} data-r12-certainty="reported" data-event-seq={i.ref.eventSeq}><div className="dsv-task-quote-label">{label}<span> · {lang==='en'?'not independently verified':'未独立核实'}</span></div><div dir="auto">{i.text}</div><JumpButton sessionId={journey.sessionId} turn={i.ref.turnIndex} seq={i.ref.eventSeq} label={lang==='zh'?'打开来源轮次':'Open source turn'} t={t} quiet/></div>
 }
 // A reported reply is the answer someone gave, not proof the task was completed.
 // On an ordinary Q&A turn show that quote first, not a synthetic "still unknown".
 const userReply=!!firstReport&&(!prime||isGenericOutcome(prime))&&brief.state==='reply-sent'
 const plainReply=replyOnly&&!firstReport
 const urgentOnly=!!urgent.length&&!prime&&!firstReport
 const contextual=(i:BriefItem)=>isGenericOutcome(i)&&brief.state==='working'&&!!(prime||visibleProgress.length)
 const eligibleNotices=replyOnly?notices.filter(i=>!isGenericOutcome(i)):notices,quietNotices=eligibleNotices.filter(contextual),frontNotices=eligibleNotices.filter(i=>!contextual(i))
 const reviewRows=visibleReview.filter(i=>i!==linked?.retry&&!inFocus(i.ref))
 const frontReview=reviewRows.filter(i=>policy.extraReview||i.confidence==='confirmed'||i.code==='awaiting-receipt'||i.code==='approval-unclear')
 const extraCurrent=[...(userReply&&prime?[prime]:[]),...otherCurrent].filter(i=>!replyOnly||!isGenericOutcome(i))
 const moreWhy=[...(!linked&&firstWhy&&!policy.purpose?[firstWhy]:[]),...otherWhy]
 const moreExcluded=[...(firstExcluded&&!policy.purpose?[firstExcluded]:[]),...otherExcluded]
 const moreNext=[...quietNotices,...(firstNext&&!policy.next?[firstNext]:[]),...otherNext].filter(i=>!replyOnly||!isGenericOutcome(i))
 const moreReview=[...reviewRows.filter(i=>!frontReview.includes(i)),...otherReview]
 const frontQuote=firstReport&&!userReply&&!heroReport&&policy.report
 const recentQuote=focus&&frontQuote&&firstReport?.code==='prior-public-note'?firstReport:undefined
 // Newer turn-level public statement, NOT a receipt attached to a command.
 // Keep its attribution and link; never combine it with the tool as a verified cause.
 const frontReport=recentQuote&&focus&&!urgent.length&&!historical&&!stale&&!preferences.paused&&
   recentQuote.ref.turnId===focus.turnId&&recentQuote.ref.turnIndex===focus.turnIndex&&Number.isSafeInteger(recentQuote.ref.eventSeq)&&
   focus.rows.length>0&&focus.rows.every(r=>recentQuote.ref.eventSeq!>(r.receiptSeq??r.scope.seq))?recentQuote:undefined
 const moreReports=[...(firstReport&&!userReply&&!heroReport&&!frontQuote?[firstReport]:[]),...extraReports]
 const showMore=!!(hasMore||extraCurrent.length||moreWhy.length||moreExcluded.length||moreNext.length||moreReview.length||moreReports.length)
 // Only pass already attributed local proofs. The ordinary HTTP snapshot has no
 // in-process grant and therefore renders no model row. Never bridge it here.
 const semantic0=linkedSemanticReading(journey,brief.turnId,evidenceIndex,{level,factsOnly:!!factsOnly,paused:!!preferences.paused,historical,stale:stale||!Number.isFinite(snapshot.serverNow),now},[...brief.intervention,...brief.review],[...(prime?[prime]:[]),...frontReview,...visibleProgress,...urgent])
 const inStepKeys=new Set(focus?[focus.meaning.purpose,focus.meaning.reported,...focus.rows.flatMap(r=>[r.meaning.action,r.meaning.outcome,r.meaning.interpretation])].flatMap(v=>v&&v.source!=='fact'?[readingClauseKey(journey.sessionId,v.ref,v.code.replace(/^semantic-/u,''),v.text)]:[]):[])
 const semantic=semantic0.filter(({clause:v})=>!inStepKeys.has(readingClauseKey(journey.sessionId,v.ref,v.kind,v.text)))
 const hasAttributedPurpose=!!focus?.meaning.purpose||semantic.some(x=>x.clause.kind==='purpose')
 const focusOwnsPrime=!!focus&&!!prime&&!linked&&(inFocus(prime.ref)||isGenericOutcome(prime))
 // Scope advice to the current observation. Missing permission metadata,
 // inactive/stale windows, catch-up or a request for user input may not be
 // interpreted as a verified absence of a request.
 const waitingOnTool=brief.state==='waiting-receipt'&&focus?.rows.some(r=>r.open)&&journey.activeStatus==='waiting_tool'&&
   journey.pendingConfirmation===null&&!urgent.length&&!historical&&!stale&&!preferences.paused&&snapshot.panelActive===true&&
   Number.isFinite(now)&&Number.isFinite(snapshot.serverNow)&&now>=snapshot.serverNow&&snapshot.serverNow<=Date.now()+2000&&!snapshot.hostCapabilityWarning&&!journey.catchUp
 const reviewFront=[...frontReview,...frontNotices]
 const observedProblem=(v:BriefItem)=>v.confidence==='confirmed'&&['command-nonzero','files-failed','command-failed','test-failed'].includes(v.code)
 const reviewTitle=reviewFront.length&&reviewFront.every(observedProblem)?(lang==='zh'?'已记录的问题':'Recorded problems'):
   reviewFront.some(observedProblem)?(lang==='zh'?'已记录的问题与待核实事项':'Problems and items to check'):c.issues
 const foldPrime=!!focus&&!!prime&&prime.kind==='progress'&&!focusOwnsPrime&&!linked
 // One named return from another call matters while its peer is still
 // waiting. Use exact scoped receipt identity, never its raw report or a
 // nearby child name; verified receipt != completion of that child's task.
 const otherBranchReturns=level!=='extreme'&&focus?.rows.some(r=>r.open&&r.meaning.category==='subagent')?visibleProgress.filter(i=>{
  if(i.code!=='branch-return'||i.confidence!=='confirmed'||i.ref.callIds?.length!==1||!i.ref.unitId||inFocus(i.ref))return false
  const h=itemTarget(i),entry=h?.options?.toolCallId?evidenceIndex?.calls.get(h.options.toolCallId)?.[0]:undefined
  const t=entry?.tool
  return !!t&&entry?.unitId===i.ref.unitId&&t.intentCategory==='subagent'&&t.endedAt!==undefined&&Number.isFinite(t.endedAt)&&
    Number.isSafeInteger(t.resultSeq)&&t.resultSeq!>t.seq&&t.resultSeq!<=journey.latestSeq
 }).slice(-2):[]
 // Current actions have their own evidence control. Exclude only exact
 // attributed calls from earlier groups, never matching by text or filename.
 const beforeGroups=focus?progressGroups.map(rs=>rs.filter(i=>!inFocus(i.ref)&&!otherBranchReturns.includes(i))).filter(rs=>rs.length>0):[]
 const foldedSingles=[...beforeGroups.filter(rs=>rs.length===1).flat(),...(foldPrime&&prime&&!beforeGroups.some(rs=>rs.includes(prime))?[prime]:[])].sort((a,b)=>sequence(a)-sequence(b))
 function previous(){
  const groups=beforeGroups.filter(rs=>rs.length>1)
  // For one earlier read use its already-scoped, confirmed object rather than
  // a numeric count. Never use the earlier file's name to explain a later task.
  const singleRead=foldedSingles.length===1&&foldedSingles[0].code==='read-confirmed'&&foldedSingles[0].confidence==='confirmed'&&itemTarget(foldedSingles[0])?text(foldedSingles[0]):undefined
  if(!groups.length&&!foldedSingles.length)return null
  return <section className="dsv-earlier-log" data-live-earlier="" aria-label={lang==='zh'?'操作记录':'Action history'}>
   <ul>{groups.map(rs=><li key={rs[0].key} className="dsv-episode" data-action-count={rs.length}><details>
    <summary>{episodeLabel(rs,lang)} <small>{lang==='zh'?rs.length+' 项操作'+(rs.some(i=>inFocus(i.ref))?' · 含本步操作':''):rs.length+' actions'+(rs.some(i=>inFocus(i.ref))?' · includes current work':'')}</small></summary>
    <ul>{rs.map(i=>line(i,true))}</ul>{hint&&!hasAttributedPurpose&&rs===beforeGroups.at(-1)?<p className="dsv-story-hint" data-r12-certainty="inference"><strong>推测</strong>{hint.replace(/^可能/u,'')}</p>:null}
   </details></li>)}</ul>
   {foldedSingles.length?<details><summary className="dsv-earlier-summary">{singleRead?(lang==='zh'?'此前：':'Earlier: ')+singleRead:lang==='zh'?'此前经过 · '+foldedSingles.length+' 项':'Earlier work · '+foldedSingles.length+' actions'}</summary><ul>{foldedSingles.map(i=>line(i,true))}</ul></details>:null}
  </section>
 }
 const progressTitle=lang==='en'?'Recent work':historical||!journey.turnActive?'本轮经过':'近期进展'
 // R12.2 P023: ordinary live view starts as a compact, plain-language overview
 // of the verified brief. The full checked record (all old hooks/text) stays
 // one real button away; `detailed` (low) opens it by default. Historical
 // turns keep their full record. No core projection is changed here.
 const compactEligible=!historical&&brief.state!=='no-turn'
 const overview: LiveOverview|null=React.useMemo(()=>compactEligible?buildLiveOverview(brief,journey,{lang,level}):null,[compactEligible,brief,journey,lang,level])
 const [fullOpen,setFullOpen]=React.useState(level==='low')
 React.useEffect(()=>{setFullOpen(level==='low')},[level,brief.turnId,selectedTurnId])
 const rootRef=React.useRef<HTMLElement|null>(null)
 useRemovedReadingFocus(rootRef,'[data-reading-origin], [data-r12-context-note]','[data-r12-live-more]')
 // Expanding/collapsing swaps the two real views; move focus to the visible
 // toggle of the new view so keyboard/AT users keep their place.
 const toggleFull=(next:boolean)=>{setFullOpen(next);if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>requestAnimationFrame(()=>{const b=rootRef.current?.querySelector<HTMLElement>('[data-r12-live-more]');b?.focus({preventScroll:true})}))}
 const checkedReading=!grantCurrent||level==='extreme'?undefined:selectLiveModelReading(snapshot,brief,evidenceIndex,{historical,stale,now})
 const firstReading=!!checkedReading?.line.summary
 const disclosureScope=readingDisclosureScope(snapshot,brief.turnId,JSON.stringify([level,fullOpen]),readingVisible&&!historical&&!stale&&level!=='extreme'&&!brief.intervention.length)
 const readingDisclosure=useReadingDisclosure(snapshot,disclosureScope,checkedReading?.line)
 const modelView=checkedReading?<LiveModelReading key={JSON.stringify([journey.sessionId,brief.turnId,checkedReading.line])} reading={checkedReading} lang={lang} session={journey.sessionId} onEvidence={onEvidence} t={t} headline={!!checkedReading.line.summary} disclosure={readingDisclosure}/>:null
 const ordinary=readingVisible&&!historical&&!stale&&level!=='extreme'?acceptedUnitReadings(snapshot,brief.turnId,now).filter(r=>!brief.reported.some(q=>q.text.trim()===r.text.trim())):[]
 const ordinaryShown=fullOpen||level==='low'?ordinary:lang==='zh'&&!firstReading&&!brief.intervention.length?progressReadings(ordinary,journey):ordinary.slice(-1)
 const ordinaryView=ordinaryShown.length?<section className="dsv-reader-layers" data-r4-ordinary-insights="" data-reading-origin="ordinary-ai" aria-label={lang==='zh'?'AI 解读（非独立事实）':'AI interpretation (not independent facts)'}><h4>{lang==='zh'?'AI 解读 · 供参考':'AI interpretation · check the records'}</h4>{ordinaryShown.map(r=><div key={r.unitId} className="dsv-semantic-line" data-r4-ordinary-unit={r.unitId}><p dir="auto">{r.text}</p><button type="button" className="dsv-task-inline-link" onClick={()=>onEvidence(r.unitId,{evidenceToolCallIds:r.callIds})}>{c.reference}</button></div>)}</section>:null
 // Only display an exact named subject as a local task label. A clipped
 // request is never fed back as evidence or promoted to a verified outcome.
 const subject=brief.goal.match(/《[^《》\r\n]{1,32}》/u)?.[0]
 const goalLabel=selected[0]?.publicUserGoal?.truncated&&brief.goal.length>=70?(subject||(lang==='zh'?'本轮任务':'This turn')):brief.goal
 const compactMode=compactEligible&&!fullOpen
 // FIX14: ended turn with an admitted public final reply -> render the
 // deterministic outcome summary (conclusion first) instead of the old
 // file-count/partial fallback. Turns without a public final reply are unchanged.
 // Expanding the latest turn must not trade a reported result for an
 // empty generic warning. Do not carry any text across reader/turn changes.
 const detailEligible=fullOpen&&compactEligible&&readingVisible&&!journey.turnActive&&!urgent.length&&
   !journey.catchUp&&!journey.pendingConfirmation&&snapshot.panelActive===true&&
   !snapshot.hostCapabilityWarning&&Number.isFinite(snapshot.serverNow)&&!stale&&!factsOnly&&!preferences.paused&&
   selected.length===1&&selected[0]===latest&&replyFact?.present===true&&replyFact.turnStatus==='completed'
 const closeout=React.useMemo(()=>!historical&&(compactMode||detailEligible)&&selected.length===1?completionOutcomeSummary(selected[0],{factsOnly:!!factsOnly,paused:!!preferences.paused,fallbackStatus:journey.activeStatus}):undefined,[historical,compactMode,detailEligible,selected,factsOnly,preferences.paused,journey.activeStatus])
 const detailResult=detailEligible&&closeout?.status==='completed'&&closeout.headline.certainty==='reported'&&
   closeout.headline.code==='headline-conclusion'?closeout.headline.text:undefined
 const ovAction=overview?.action,ovNow=overview?.now
 // TaskBrief has no currentUnitId field (core unchanged); derive the exact
 // current unit from the live focus / active unit / current item ref only.
 const liveCurrentUnitId=focus?.unitId??journey.activeUnitId??ovNow?.item?.ref.unitId??ovAction?.item.ref.unitId??brief.current[0]?.ref.unitId
 if(compactMode&&overview){
  if(closeout){
   const turnLabel=brief.turnIndex!==undefined?(lang==='en'?`Turn ${brief.turnIndex}`:t('nav.turn').replace('{n}',String(brief.turnIndex))):''
   return <section ref={rootRef} className="dsv-task-card dsv-reader dsv-live-card" aria-label={c.eyebrow} data-r12-task-brief="" data-reading-mode={level} data-brief-state={brief.state} data-turn-id={brief.turnId} data-r12-brief-scope="latest" data-anchor-key={journey.turnActive?'judgment:active':'judgment:done'} data-r12-live-mode="closeout" data-r12-live-level={level} data-r12-live-state="closeout">
    <style>{LIVE_READER_CSS}</style>
    <div className="dsv-live-overview" data-r12-live-overview="" data-r12-closeout-view="v1">
     <div className="dsv-live-head">
      <div className="dsv-task-eyebrow"><span>{c.eyebrow}</span>{turnLabel?<span>{turnLabel}</span>:null}</div>
      {closeout.statusLine?<span className="dsv-task-state" data-state={brief.state} data-r12-closeout-state="">{closeout.headline.certainty==='reported'&&closeout.status==='completed'&&closeout.headline.code!=='headline-plan'?(lang==='zh'?'答复已收到 · 结论未独立核实':'Reply received · unverified'):closeout.statusLine}</span>:null}
     </div>
     <h2 className="dsv-task-goal dsv-live-goal" data-r12-goal="" data-closeout-headline={closeout.headline.certainty}>{closeout.headline.text}</h2>
     <CloseoutOutcomeBlock summary={closeout} lang={lang} showHeadline={false}/>
     <div className="dsv-live-more-row"><button type="button" className="dsv-live-more" data-r12-live-more="" aria-expanded={false} aria-label={lang==='zh'?'展开本轮经过，查看完整简报与依据':'Show this turn’s history and supporting records'} onClick={()=>toggleFull(true)}><ReadGlyph kind="more"/>{lang==='zh'?'展开本轮经过':'Show this turn’s history'}</button></div>
     {levelPicker()}
    </div>
   </section>
  }
  const dot=lang==='en'?'.':'。',comma=lang==='en'?', ':'，',semi=lang==='en'?'; ':'；'
  const period=(s:string)=>/[.!?。！？]$/u.test(s.trim())?'':dot
  const note=level==='extreme'?undefined:publicOverviewNote(snapshot,brief,firstReport,now,historical,stale)
  const linkedNote=note&&journey.semanticNarrative?linkedSemanticReading(journey,brief.turnId,evidenceIndex,
   {level,overview:true,factsOnly:!!factsOnly,paused:!!preferences.paused,historical,stale,now},brief.review,[])
   .find(x=>samePublicStatement(note,x.clause)):undefined
  const statement=linkedNote?.clause
  const zh=lang==='zh'
  const timeOrder=earlierTestFailure(journey,brief,overview)
  const noteEarlier=!!note&&Number.isSafeInteger(note.ref.eventSeq)&&[...seq.values()].some(v=>v>note.ref.eventSeq!)
  const longGoal=[...brief.goal].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0)>54
  // An attributed, current public statement describes the task; a lone filename does not.
  // If the reader must act, the actionable request still takes precedence. Do not use
  // an earlier/wrong-turn quotation in place of the current outcome or omit failed calls.
  const goalPreview=/^(.{5,72}?)[，；。;!?！？]\s*.+$/u.exec(brief.goal)?.[1]
  const noteLeads=!firstReading&&!!note&&!noteEarlier&&!ovAction&&!timeOrder&&!!brief.goal
  const headlineAction=!firstReading&&!noteLeads&&!!(ovAction||ovNow?.item)&&(longGoal||!!ovAction)
  const headlineFailure=!(noteEarlier&&note&&journey.turnActive)&&!firstReading&&!noteLeads&&!ovAction&&!ovNow?.item&&!timeOrder&&overview.failure.length===1&&overview.failure[0]?.confidence==='confirmed'?overview.failure[0]:undefined
  const changeTitle=!journey.turnActive&&!stale&&selected.length===1&&longGoal&&!headlineAction&&!headlineFailure&&!firstReading&&!noteLeads&&!timeOrder?verifiedChangeTitle(selected[0],!zh):''
  const workTitle=level!=='extreme'&&zh&&longGoal&&!stale&&!historical&&!firstReading&&!noteLeads&&!headlineAction&&!headlineFailure&&!timeOrder
   ?workHeadline(brief,!!journey.turnActive,subject,changeTitle).replace(/》 · 矢量图和报告已更新$/u,'》图稿和报告已更新'):''
  const revision=workTitle&&selected.length===1?revisionStory(brief,item=>{
   const id=item.ref.callIds?.length===1?item.ref.callIds[0]:undefined
   const hits=id?evidenceIndex?.calls.get(id):undefined
   if(!hits||hits.length!==1||hits[0].unitId!==item.ref.unitId||item.ref.turnId!==brief.turnId)return
   const t=hits[0].tool
   if(t.sessionId===journey.sessionId&&t.turnId===brief.turnId&&t.resultSeq&&t.resultSeq>t.seq&&t.resultSeq<=journey.latestSeq)return [t.seq,t.resultSeq,pictureLabel(t)]
  }):''
  const storyHint=zh&&!stale&&!historical&&level!=='extreme'&&level!=='high'&&journey.turnActive&&!factsOnly&&!preferences.paused&&preferences.firstRunNoticeAck&&!firstReading&&!note&&!ovAction&&!brief.current.length&&!overview.failure.length&&!ordinaryView&&
   !!revision&&revision.includes('调取')&&/检查|核验|预览|核对|对比|比较|验证/u.test(brief.goal)?'可能在对照预览，检查修改后的效果。':''
  // An incidental edit should not become the title of an unrelated
  // investigation. Keep the user's own complete opening sentence when
  // available and retain all actionable messages above it.
  const taskLead=zh&&journey.turnActive&&ordinaryShown.length>0&&!stale&&!historical&&!ovAction&&
    !firstReading&&!noteLeads&&!headlineAction&&!headlineFailure&&!timeOrder&&!subject&&
    !overview.failure.length&&goalPreview&&goalPreview.length<=32&&
    brief.goal.startsWith(goalPreview+'。')&&!/[“”「」？]|^(?:如果|假如|除非|只要|不要|请先)/u.test(goalPreview)
    ?goalPreview:''
  const secondaryGoal=!!brief.goal&&((goalLabel!==brief.goal&&!noteLeads)||!!workTitle||!!changeTitle||firstReading||headlineAction||timeOrder||!!headlineFailure)
  const remainingFailures=overview.failure.filter(l=>l!==headlineFailure)
  const NowText=headlineAction?'h2':'span'
  // A checked reading already provides an expandable source and an actual jump to this exact note.
  // Do not collapse a different event with the same wording, or a different public note at this time.
  const citedNote=firstReading&&!!note&&!!checkedReading?.links.some(({seg,step})=>step!==undefined&&seg.confidence==='reported'&&seg.ref.eventSeq===seg.at&&samePublicStatement(note,{ref:seg.ref,text:seg.basisText??seg.text}))
  const earlierPreview=zh&&revision&&noteEarlier&&!journey.turnActive&&note?.code==='prior-public-note'&&!statement&&!citedNote?(earlierObservation(note.text)??earlierEmphasis(note.text)):undefined
  const originalNote=note&&!citedNote?<LivePublicNote key={JSON.stringify([journey.sessionId,note.ref.turnId,note.ref.eventSeq,note.text])} note={note} earlier={noteEarlier} selected={statement} lead={noteLeads} step={linkedNote?.step} lang={lang} session={journey.sessionId} t={t}/>:null
  const publicNoteEl=originalNote&&noteEarlier&&note&&!firstReading&&level==='high'&&ordinaryShown.some(r=>
   r.coveredSeq>=Number(note.ref.eventSeq)&&overlapsNumbers(note.text,r.text))
   ?<details className="dsv-live-goal-source" key={note.ref.eventSeq}><summary>{zh?'查看当时的说明及出处':'View the earlier update and source'}</summary>{originalNote}</details>:originalNote
  const hideIdle=!!ovNow&&!ovNow.item&&((ovNow.kind==='working'&&!!(note||overview.result.length||overview.failure.length))||
    (!!workTitle&&!journey.turnActive&&!!overview.failure.length&&ovNow.kind==='partial'&&!!revision))
  const genericPending=(line:LiveOverview['partial'][number])=>!!note&&journey.turnActive&&line.code==='final-result-unverified'
  const partial=overview.partial.filter(l=>!genericPending(l))
  const why=overview.why.filter(l=>l.item?.confidence!=='reported')
  const readResults=overview.result.filter(l=>l.code==='read-confirmed')
  const foldReadResults=readResults.length>1&&(!!note||readResults.length>3)
  const reads=foldReadResults?readResults:overview.findings.filter(l=>l.code==='read-confirmed')
  const readTitle=!brief.goal&&!stale&&foldReadResults?readProgressTitle(overview,evidenceIndex,lang):undefined
  // Fold repetitive receipts, but don't leave an explicit goal with no visible
  // outcome. Count only exact confirmed references, never inferred file totals.
  const readIds=readResults.map(l=>l.item&&l.item.confidence==='confirmed'?itemTarget(l.item)?.options?.toolCallId:undefined)
  const foldedReadSummary=foldReadResults&&!note&&!readTitle&&readIds.every(Boolean)&&new Set(readIds).size===readResults.length?(zh?'当前范围已确认成功读取 '+readIds.length+' 次':'Confirmed '+readIds.length+' successful reads in this scope'):undefined
  const readTopic=zh&&!stale&&readIds.every(Boolean)&&readIds.length===reads.length?materialSummary(reads):''
  const readNames=reads.slice(0,2).map(l=>l.text.replace(/^(?:已读取|Read)\s+/u,'')).join(zh?'、':', ')
  const otherFindings=overview.findings.filter(l=>l.code!=='read-confirmed')
  const findingRow=(line:LiveOverview['findings'][number])=><li key={line.key} data-r12-live-finding="" data-live-item-code={line.code}>
   <span>{line.text}</span>
   {line.item&&line.evidence&&itemTarget(line.item)?<button type="button" className="dsv-live-evidence" data-r12-live-evidence="" aria-label={c.reference+' · '+line.text} onClick={()=>open(line.item!)}>{zh?'操作记录':'Action record'}</button>:null}
  </li>
  const sourceLabel=(n:number)=>zh?`查看测试记录 ${n}`:`View test record ${n}`
  const factSource=(line:LiveOverview['failure'][number]|undefined,index?:number)=>line?.item?.ref.callIds?.length&&itemTarget(line.item)?<button type="button" key={line.key} className="dsv-fact-source" data-p025-fact-source="" aria-label={index?sourceLabel(index):c.reference+'：'+line.text} title={index?sourceLabel(index):c.reference+'：'+line.text} onClick={()=>open(line.item!)}><ReadGlyph kind="receipt"/>{index}</button>:null
  type Row=LiveOverview['failure'][number]
  const reportsMoveUp=!!noteEarlier&&!!note&&journey.turnActive&&!ovAction
  const bundles=[remainingFailures,partial,overview.result.filter(l=>
    (!foldReadResults||l.code!=='read-confirmed')&&(!reportsMoveUp||!['coord-query','coord-send','coord-wait'].includes(l.code??''))),overview.waiting].map(foldLiveRows)
  const repeats=!timeOrder&&bundles.some(gs=>gs.some(rs=>rs.length>1))
  const returned=bundles[1].filter(rows=>returnedLabel(rows[0]!))
  const storyMode=zh&&repeats&&returned.length>1&&returned.some(rows=>rows.length>=3)
  const leadWithInterpretation=!!ordinaryView&&!ovAction&&!firstReading&&!timeOrder&&(repeats||!!noteEarlier||journey.turnActive)
  function bundle(rows:Row[],short=false){
   const first=rows[0]!,failure=first.kind==='failure',pending=first.kind==='partial',waiting=first.kind==='waiting'
   const cls=failure?'dsv-live-issue is-failed':pending?'dsv-live-issue is-partial':waiting?'is-waiting':'is-done'
   const entry=(l:Row,i:number)=><div key={l.key} className={'dsv-live-line '+cls} data-live-item-code={l.code}
    data-r12-live-failure={failure?'':undefined} data-r12-live-partial={pending?'':undefined} data-r12-live-waiting={waiting?'':undefined} data-r12-live-result={l.kind==='result'?'':undefined}>
    {rows.length>1?(i+1)+'. ':''}{rows.length>1&&l.item&&l.code==='command-receipt-unknown'?text(l.item):l.text}{period(l.text)}
    {l.item&&itemTarget(l.item)?<button className="dsv-live-evidence" type="button" data-f7-record="" onClick={()=>open(l.item!)} aria-label={c.reference+' '+(i+1)+' · '+l.text}>{zh?'操作记录':'Record'}</button>:null}
   </div>
   const summary=short?returnedLabel(first):foldedLabel(rows,zh)
   if(rows.length===1&&!short)return entry(first,0)
   return <details key={first.key} className="dsv-f7-fold" data-f7-count={rows.length}>
    <summary className={cls}>{summary}{rows.length>1?<strong> ×{rows.length}</strong>:null}</summary>
    {rows.map(entry)}
   </details>
  }
  const turnLabel=brief.turnIndex!==undefined?(lang==='en'?`Turn ${brief.turnIndex}`:t('nav.turn').replace('{n}',String(brief.turnIndex))):''
  return <section ref={rootRef} className="dsv-task-card dsv-reader dsv-live-card" aria-label={c.eyebrow} data-r12-task-brief="" data-reading-mode={level} data-brief-state={brief.state} data-turn-id={brief.turnId} data-r12-brief-scope="latest" data-anchor-key={journey.turnActive?'judgment:active':'judgment:done'} data-r12-live-mode="overview" data-r12-live-level={level} data-r12-live-state={ovNow?.kind??(ovAction?ovAction.kind:brief.state)}>
   <style>{LIVE_READER_CSS}</style>
   <div className="dsv-live-overview" data-r12-live-overview="" data-p026-story={noteLeads?'task-first':undefined}>
    <div className="dsv-live-head">
     <div className="dsv-task-eyebrow"><span>{c.eyebrow}</span>{turnLabel?<span>{turnLabel}</span>:null}</div>
     {overview.stateLabel&&!ovAction?<span className="dsv-task-state" data-state={brief.state} data-r12-live-state-label="">{stale?(zh?'上次记录：':'Last seen: '):''}{overview.stateLabel}</span>:null}
    </div>
    {firstReading?modelView:timeOrder?<h2 className="dsv-task-goal dsv-live-goal" data-p025-headline="">{zh?'两次测试的结果':'What the two test runs reported'}</h2>:headlineFailure?<h2 className="dsv-task-goal dsv-live-goal is-failure" data-p025-headline="" data-r12-live-issues=""><span data-r12-live-failure="" data-live-kind="failed" data-live-item-code={headlineFailure.code}>{headlineFailure.text}</span>{factSource(headlineFailure)}</h2>:!headlineAction&&!noteLeads?<h2 className="dsv-task-goal dsv-live-goal" data-r12-goal={readTitle||changeTitle?undefined:""} data-p028-read-progress={readTitle?"":undefined}>{taskLead?taskLead:((earlierPreview&&workTitle)||(ordinaryShown.length&&!workTitle&&!changeTitle&&goalLabel!==brief.goal))&&goalPreview&&goalPreview.length<=26&&!stale?goalPreview+'…':(reportsMoveUp&&goalPreview&&goalPreview.length<=26&&brief.goal.startsWith(goalPreview+'。')&&!/^(?:如果|只有|必须|请勿|禁止|不要)/u.test(goalPreview)?goalPreview:workTitle||changeTitle||goalLabel||readTitle||c.untitled)}</h2>:null}
    {noteLeads?<>{publicNoteEl}<div className="dsv-brief-goal-context" data-p026-goal-context="">{longGoal?<details><summary>{goalPreview?<>{zh?'任务：':'Task: '}{goalPreview}…</>:(zh?'查看任务原文':'View original task')}</summary><p dir="auto" data-r12-goal="">{brief.goal}</p></details>:<p data-r12-goal=""><strong>{zh?'任务':'Task'}</strong><span dir="auto">{brief.goal}</span></p>}</div></>:null}
    {ovAction?<div className={`dsv-live-now is-action is-${ovAction.kind}${headlineAction?' is-headline':''}`} data-r12-intervention={stale?'last-known':'required'} data-r12-live-now="" data-r12-live-action-row="">
     <span className="dsv-live-mark" aria-hidden="true"/>
     <NowText className="dsv-live-now-text" data-r12-live-action-text="">{ovAction.text}</NowText>
     <button type="button" className="dsv-live-primary" data-r12-live-action="" data-r12-live-action-kind={ovAction.kind} data-r12-live-action-tool={ovAction.toolCallId} onClick={()=>open(ovAction.item)} disabled={!itemTarget(ovAction.item)}>{ovAction.label}</button>
    </div>:ovNow&&!hideIdle?<div className={`dsv-live-now is-${ovNow.kind}${headlineAction?' is-headline':''}`} data-r12-current="" data-r12-live-now="" data-r12-live-current-kind={ovNow.kind} data-r12-current-unit={liveCurrentUnitId}>
     <span className="dsv-live-mark" aria-hidden="true"/>
     <NowText className="dsv-live-now-text" data-r12-live-current-text="">{ovNow.text}</NowText>
     {ovNow.item&&itemTarget(ovNow.item)?<button type="button" className="dsv-live-evidence" data-r12-live-current-evidence="" aria-label={`${c.reference}：${ovNow.text}`} onClick={()=>open(ovNow.item!)}>{lang==='zh'?'操作记录':'Action record'}</button>:null}
    </div>:null}
    {secondaryGoal&&[...brief.goal].length<=64?<p className="dsv-short-original" data-r12-goal=""><strong>{zh?'任务':'Goal'}</strong><span dir="auto">{brief.goal}</span></p>:secondaryGoal?<details key={brief.goal} className="dsv-live-goal-source"><summary><span className="dsv-goal-caption">{zh?'任务原文':'Task goal'}</span><span className="dsv-goal-preview" data-r12-goal="">{taskLead||workTitle&&subject?'':goalLabel!==brief.goal?(goalPreview?goalPreview+'…':'…'):brief.goal}</span></summary><p dir="auto">{brief.goal}{selected[0]?.publicUserGoal?.truncated?'…':''}</p></details>:null}
    {leadWithInterpretation?ordinaryView:null}
    {storyHint?<p className="dsv-story-hint" data-r12-certainty="inference"><strong>推测</strong>{storyHint}</p>:null}
    {revision&&!leadWithInterpretation?<p className="dsv-f8-revision" data-f8-revision="">{revision}</p>:null}
    {!noteLeads&&(!noteEarlier||repeats||reportsMoveUp)?(revision&&noteEarlier&&!journey.turnActive&&publicNoteEl?<details className="dsv-live-goal-source"><summary aria-label={earlierPreview?'查看此前的说明（未核实）· '+earlierPreview:undefined}>{earlierPreview?'此前说明（未核实）· '+earlierPreview:'查看此前的说明'}</summary>{publicNoteEl}</details>:publicNoteEl):null}
    {level!=='extreme'&&!note&&!firstReading&&hint&&!storyHint&&!hasAttributedPurpose&&zh&&!ordinaryView?<p className="dsv-story-hint" data-r12-certainty="inference"><strong>推测</strong>{hint.replace(/^可能/u,'')}</p>:null}
    {level==='extreme'&&overview.anomaly.length?<div className="dsv-live-alerts" data-r12-live-alerts="">
     {overview.anomaly.map(line=><p key={line.key} className={`dsv-live-alert is-${line.tone}`} data-r12-live-anomaly="" data-live-kind={line.tone==='failed'?'failed':'partial'} data-live-item-code={line.code}>{line.text}{period(line.text)}</p>)}
    </div>:null}
    {level!=='extreme'?<>
     {(overview.result.length||overview.failure.length||partial.length||overview.waiting.length)?<div className="dsv-live-body" data-r12-live-body="">
      {repeats?<>{storyMode?<div className="dsv-f8-story">
        {bundles[2].length?<section><h4>{journey.turnActive?'最近的进展':'文件与结果'}</h4>{bundles[2].map(rows=>bundle(rows))}</section>:null}
        {bundles[3].map(rows=>bundle(rows))}
        {bundles[0].length||bundles[1].some(g=>!returned.includes(g))?<section data-r12-live-issues=""><h4>需要核对</h4>{bundles[0].map(rows=>bundle(rows))}{bundles[1].filter(g=>!returned.includes(g)).map(rows=>bundle(rows))}</section>:null}
        <section><h4>已返回，结果未核实</h4><div className="dsv-f8-receipts">{returned.map(rows=>bundle(rows,true))}</div></section>
       </div>:bundles.flat().map(rows=>bundle(rows))}{foldedReadSummary?<p className="dsv-live-line is-done">{foldedReadSummary}</p>:null}</>:<>
      {timeOrder?<div className="dsv-chronology"  data-r12-live-issues=""><div className="dsv-count-row"><span data-r12-live-failure="" className="dsv-live-issue is-failed">{zh?'先前的测试出错了。':'An earlier test run failed.'}</span>{factSource(overview.failure[0])}</div><div className="dsv-count-row"><span data-r12-live-result="">{zh?'另一次运行正常结束，但通过了多少项还没核实。':'A later run ended normally. Its pass count is still unverified.'}</span>{factSource(overview.result[0])}</div></div>:null}
            {!timeOrder&&(remainingFailures.length||partial.length)?<p className="dsv-live-line dsv-live-issues" data-r12-live-issues="">
       {remainingFailures.map((line,i)=><span key={line.key} className="dsv-live-issue is-failed" data-r12-live-failure="" data-live-kind="failed" data-live-item-code={line.code}>{line.text}{i===remainingFailures.length-1?(partial.length?comma:dot):semi}{factSource(line)}</span>)}
       {partial.map((line,i)=><span key={line.key} className="dsv-live-issue is-partial" data-r12-live-partial="" data-live-kind="partial" data-live-item-code={line.code}>{line.text}{i===partial.length-1?dot:semi}</span>)}
      </p>:null}
      {foldedReadSummary?<p className="dsv-live-line is-done" data-r12-live-result="" data-live-item-code="read-confirmed">{foldedReadSummary}{period(foldedReadSummary)}</p>:null}
      {!timeOrder&&liveResultGroups(overview.result.filter(l=>!foldReadResults||l.code!=='read-confirmed'),lang).map(({text,rows})=>
       <p key={rows[0].key} className="dsv-live-line is-done" data-r12-live-result="" data-live-item-code={rows[0].code}>{text}{period(text)}{rows.length===1?factSource(rows[0]):<span style={{display:'inline-flex',flexWrap:'wrap',maxWidth:'100%',verticalAlign:'middle'}}>{rows.map((r,i)=>factSource(r,i+1))}</span>}</p>)}
      {overview.waiting.map(line=><p key={line.key} className="dsv-live-line is-waiting" data-r12-live-waiting="" data-live-item-code={line.code}>{line.text}{period(line.text)}{line.item&&line.evidence&&itemTarget(line.item)?<button type="button" className="dsv-live-evidence" data-r12-live-waiting-evidence="" aria-label={`${c.reference}：${line.text}`} onClick={()=>open(line.item!)}>{lang==='zh'?'操作记录':'Action record'}</button>:null}</p>)}
     </>}
     </div>:null}
     {why.length||overview.turning.length?<div className="dsv-live-notes" data-r12-live-notes="">
      {why.map(line=><p key={line.key} className="dsv-live-note" data-r12-live-why="" data-live-item-code={line.code}><span className="dsv-live-label">{lang==='zh'?'为什么':'Why'}</span><span className="dsv-live-note-text">{line.text}</span>{line.item&&line.evidence&&itemTarget(line.item)?<button type="button" className="dsv-live-evidence" aria-label={`${c.reference}：${line.text}`} onClick={()=>open(line.item!)}>{lang==='zh'?'操作记录':'Action record'}</button>:null}</p>)}
      {overview.turning.map(line=><p key={line.key} className="dsv-live-note" data-r12-live-turning="" data-live-item-code={line.code}><span className="dsv-live-label">{lang==='zh'?'转折':'Turning point'}</span><span className="dsv-live-note-text">{line.text}</span>{line.item&&line.evidence&&itemTarget(line.item)?<button type="button" className="dsv-live-evidence" aria-label={`${c.reference}：${line.text}`} onClick={()=>open(line.item!)}>{lang==='zh'?'操作记录':'Action record'}</button>:null}</p>)}
     </div>:null}
     {(reads.length||otherFindings.length)?<div className="dsv-live-findings" data-r12-live-findings="">
       {reads.length>1?<details className="dsv-live-materials">
        <summary>{readTopic||<>{readTitle?(zh?'查看记录':'View records'):(zh?'查阅材料':'Sources read')} · {readNames}{reads.length>2?(zh?' 等':' …'):''}</>} ({reads.length})</summary>
        <ul>{reads.map(findingRow)}</ul>
       </details>:reads.length?<><h4 className="dsv-live-label">{zh?'查阅材料':'Sources read'}</h4><ul>{reads.map(findingRow)}</ul></>:null}
       {otherFindings.length?<><h4 className="dsv-live-label">{zh?'检索结果':'Search results'}</h4><ul>{otherFindings.map(findingRow)}</ul></>:null}
     </div>:null}
    </>:null}
    {noteEarlier&&!repeats&&!reportsMoveUp?publicNoteEl:null}
    {!firstReading?modelView:null}{leadWithInterpretation?null:ordinaryView}
    <div className="dsv-live-more-row">
     <button type="button" className="dsv-live-more" data-r12-live-more="" aria-expanded={false} aria-label={lang==='zh'?'展开本轮经过，查看完整简报与依据':'Show this turn’s history and supporting records'} onClick={()=>toggleFull(true)}><ReadGlyph kind="more"/>{lang==='zh'?'展开本轮经过':'Show this turn’s history'}</button>
    </div>
    {levelPicker()}
   </div>
  </section>
 }
 return <section ref={rootRef} className="dsv-task-card dsv-reader" aria-label={c.eyebrow} data-r12-task-brief="" data-reading-mode={level} data-brief-state={brief.state} data-turn-id={brief.turnId} data-r12-brief-scope={historical?'historical':'latest'} data-anchor-key={historical?'brief-turn:'+selectedTurnId:journey.turnActive?'judgment:active':'judgment:done'} data-r12-live-mode={compactEligible?'full':undefined} data-r12-live-level={level}>
   <style>{LIVE_READER_CSS}</style>
   {compactEligible?<div className="dsv-live-full-bar" data-r12-live-full-bar=""><button type="button" className="dsv-live-more" data-r12-live-more="" aria-expanded={true} onClick={()=>toggleFull(false)}><ReadGlyph kind="back"/>{lang==='zh'?'收起经过':'Hide turn history'}</button></div>:null}
  <div className="dsv-task-eyebrow"><span>{c.eyebrow}</span>{onChooseTurn&&(journey.turns.length>1||selectedTurnId)?<label className="dsv-brief-turn-select"><select aria-label={lang==='en'?'Turn for this brief':'简报轮次'} data-r12-brief-turn="" value={selectedTurnId??''} onChange={e=>onChooseTurn(e.target.value||undefined)}><option value="">{lang==='en'?'Latest: turn ':'最新：第 '}{latest?.turnIndex}{lang==='en'?'':' 轮'}</option>{journey.turns.filter(turn=>turn.turnId!==latest?.turnId||turn.turnId===selectedTurnId).slice().reverse().map(turn=><option key={turn.turnId} value={turn.turnId}>{(lang==='en'?'History: turn ':'历史：第 ')+turn.turnIndex+(lang==='en'?'':' 轮')}</option>)}{selectedTurnId&&!brief.turnId?<option value={selectedTurnId}>{lang==='en'?'Turn unavailable':'此轮已不可用'}</option>:null}</select></label>:brief.turnIndex!==undefined?<span>{t('nav.turn').replace('{n}',String(brief.turnIndex))}</span>:null}{stateLabel?<span className="dsv-task-state" data-state={brief.state}>{historical?(lang==='en'?'At the time: ':'当时：'):stale?(lang==='en'?'Last seen: ':'上次记录：'):''}{stateLabel}</span>:null}</div>
  <h2 className="dsv-task-goal" data-r12-goal="">{(!historical&&selected.length===1&&verifiedChangeTitle(selected[0],lang==='en'))||subject&&goalLabel!==brief.goal&&subject||brief.goal||(historical?(lang==='en'?'Historical task':'历史任务'):c.untitled)}</h2>
  {urgent.length?<div className="dsv-task-attention" data-r12-intervention={stale?'last-known':'required'}>{group(stale?(lang==='en'?'At last check; verify in the conversation':'上次读取时待处理；请到原对话核实'):c.action,urgent,'intervention')}{!historical&&journey.turnActive===true&&journey.pendingConfirmation&&brief.turnIndex!==undefined?<JumpButton sessionId={journey.sessionId} turn={brief.turnIndex} label={c.request} t={t} quiet/>:null}</div>:null}
  {priorStop&&!urgent.length?<p className="dsv-step-finding" data-prior-turn-interruption=""><span>{lang==='zh'?'上一轮已中断。':'The previous turn was interrupted.'}</span> <JumpButton sessionId={journey.sessionId} turn={priorStop.turnIndex} label={lang==='zh'?'查看上一轮':'View previous turn'} t={t} quiet/></p>:null}
  {frontReport?quote(frontReport,true):null}
  {!foldPrime&&!focusOwnsPrime&&!urgentOnly&&!joined?<div className="dsv-reader-current">
   {prime?.kind==='review'?<div className={'dsv-reader-subhead'+(prime.confidence==='confirmed'?' dsv-read-error':'')}>{earlierPrimeIsProven?(lang==='zh'?'较早的测试记录':'An earlier test record'):lang==='en'?(prime.confidence==='confirmed'?'What went wrong':'Still to check'):(prime.confidence==='confirmed'?'遇到的问题':'还没确定的结果')}</div>:null}
   <div className="dsv-task-current" id={currentId} data-r12-current="" data-r12-certainty={plainReply?'confirmed':userReply?'reported':prime?.confidence??(heroReport?'reported':'pending')} data-dsv-fact-unit={!userReply&&prime?.confidence==='confirmed'?prime.ref.unitId:undefined} data-dsv-call-ids={JSON.stringify(userReply?[]:prime?.ref.callIds??[])}>
    {prime?.ref.unitId&&!userReply?<ActionIcon item={prime}/>:null}{prime?.confidence==='ai-interpretation'?<span className="dsv-task-source">{c.possible} · </span>:null}
    {unansweredView?<span>{lang==='zh'?'这份简报没有可核对的公开答复。':'No public answer is available to check in this brief.'} <JumpButton sessionId={journey.sessionId} turn={brief.turnIndex!} label={lang==='zh'?'查看原对话':'View original conversation'} t={t} quiet/></span>:userReply&&firstReport?quote(firstReport):plainReply?<span>{lang==='zh'?'已记录本轮答复。':"A reply was recorded for this turn."} {brief.turnIndex!==undefined?<JumpButton sessionId={journey.sessionId} turn={brief.turnIndex} seq={replyFact!.seq} label={lang==='zh'?'查看原答复':'View original reply'} t={t} quiet/>:null}</span>:prime?text(prime):heroReport?quote(heroReport):historical&&!brief.turnId?(lang==='en'?'This historical turn is unavailable. Choose Latest to return.':'当前记录不含这一轮。选择「最新」可返回。'):c.noCurrent}
   </div>{linked?<div className="dsv-story-result" data-r12-certainty="pending">{linked.line}</div>:null}
  </div>:null}
  {detailResult?<section className="dsv-task-group" data-r12-brief-group="final-reply">
   <h4>{lang==='zh'?'最终答复 · 未独立核实':'Final reply · unverified'}</h4>
   <ul><li data-closeout-headline="reported" dir="auto">{detailResult}</li></ul>
  </section>:null}
  {group(reviewTitle,unansweredView||detailResult?reviewFront.filter(i=>!isGenericOutcome(i)):reviewFront,'review')}
  {modelView}{ordinaryView}
  {focus?<LiveStepReading step={focus} lang={lang} evidence={evidenceIndex} onEvidence={onEvidence} onPath={onPath} t={t} level={level} shownApprovals={shownApprovals} commandGrant={commandGrant} markPrimary={!!focusOwnsPrime}/>:null}
  {waitingOnTool?<p className="dsv-task-intervention" data-live-wait-guidance="tool">{lang==='zh'?'目前没有发给你的确认请求。':'No request for your confirmation is recorded.'}</p>:null}
  {semantic.length?<section className="dsv-reader-layers" data-r121-semantic-reading="" aria-label={lang==='zh'?'有出处的模型解读':'Model interpretation with sources'}><h4>{lang==='zh'?'模型解读':'Model interpretation'}</h4>
   {semantic.map(({clause,hit,step,key})=><div key={key} className="dsv-semantic-line" data-semantic-kind={clause.kind} data-semantic-source={clause.source} data-semantic-certainty={clause.confidence}><p>{clause.confidence==='reported'?<span className="dsv-task-source">{clause.kind==='purpose'?(lang==='zh'?'原话所述目的，未独立核实：':'Stated purpose, not independently verified: '):(lang==='zh'?'原话所述，未独立核实：':'Reported, not independently verified: ')}</span>:null}{clause.text}</p>
    {hit?<button type="button" className="dsv-task-inline-link" onClick={()=>onEvidence(hit.id,hit.options)} aria-label={c.reference+'：'+clause.text}>{c.reference}</button>:<span className="dsv-semantic-ref"><small>{lang==='zh'?'出处：第 '+clause.ref.turnIndex+' 轮，第 '+step+' 步，记录 '+clause.ref.eventSeq:'Source: turn '+clause.ref.turnIndex+', step '+step+', event '+clause.ref.eventSeq}</small> <JumpButton sessionId={journey.sessionId} turn={clause.ref.turnIndex} step={step} seq={clause.ref.eventSeq} label={lang==='zh'?'打开来源轮次':'Open source turn'} t={t} quiet/></span>}
   </div>)}</section>:null}
  {recentQuote&&!frontReport?quote(recentQuote,true):null}
  {otherBranchReturns.length?group(lang==='zh'?'已回复的其他子任务':'Other subtasks that replied',otherBranchReturns,'returned-branches'):null}
  {focus?previous():group(progressTitle,visibleProgress,'progress')}
  {!focus&&hint&&!hasAttributedPurpose?<p className="dsv-story-hint" data-r12-certainty="inference"><strong>推测</strong>{hint.replace(/^可能/u,'')}</p>:null}
  {frontQuote&&firstReport&&!recentQuote?quote(firstReport):null}
  {policy.purpose&&!linked&&firstWhy?group(firstWhy.confidence==='ai-interpretation'?(lang==='en'?'Possible purpose':'操作意图'):firstWhy.code==='retry-linked'&&lang==='zh'?'重试原因':c.why,[firstWhy],'why'):null}
  {policy.purpose&&firstExcluded?group(c.excluded,[firstExcluded],'excluded'):null}
  {policy.next&&firstNext&&(!replyOnly||!isGenericOutcome(firstNext))?group(c.next,[firstNext],'next'):null}
  {!urgent.length&&(historical||uncertain)?<p className="dsv-task-intervention" data-r12-intervention={historical?'historical-not-current':'unknown'}>{historical&&!uncertain?(lang==='en'?'Historical record, not a current request.':'这是当时的记录，不是现在的请求。'):c.unknown}</p>:null}
  <div className="dsv-task-actions">
   {prime&&firstRef&&!userReply&&!focusOwnsPrime&&!foldPrime?<button type="button" className="dsv-task-button" aria-describedby={joined?undefined:currentId} data-r12-open-brief-evidence="" title={joined?(lang==='zh'?'最后一次操作的依据':'Evidence for the last action'):c.reference} onClick={()=>open(prime)}>{linked?(lang==='zh'?'出错记录':'Error record'):c.reference}</button>:null}
   {linked?<button type="button" className="dsv-task-inline-link" onClick={()=>open(linked.retry)}>{lang==='zh'?'重试记录':'Retry record'}</button>:null}
   {pathRef&&onPath&&!focusOwnsPrime&&!foldPrime?<button type="button" className="dsv-task-inline-link" aria-describedby={joined||urgentOnly?undefined:currentId} data-r12-open-brief-path="" title={joined?(lang==='zh'?'在流程图定位最后一次操作':'Locate the last action in the map'):c.path} onClick={()=>onPath(pathRef)}>{lang==='zh'?'在图中定位':'Locate in map'}</button>:null}
  </div>
  <div className="dsv-task-more">{showMore?<button type="button" className="dsv-task-inline-link" aria-expanded={expanded} aria-controls={detailId} onClick={()=>setExpanded(v=>!v)}>{expanded?c.collapse:c.more}</button>:null}</div>
  {expanded?<div id={detailId} className="dsv-task-context" data-r12-context="">
   {group(c.now,extraCurrent,'current')}{group(c.issues,moreReview,'review-more')}{group(c.why,moreWhy,'why-more')}{group(c.progress,restProgress,'progress-more')}{group(c.excluded,moreExcluded,'excluded-more')}{group(c.next,moreNext,'next-more')}{moreReports.map(i=>quote(i))}
  </div>:null}{levelPicker()}
 </section>
}
