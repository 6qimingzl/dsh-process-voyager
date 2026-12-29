import {phaseObject} from './operationStory.ts'
/** P027. Project statements from the existing, scoped ActionMeaning ledger. Nothing
 * in this module reads raw host events, starts work, keeps a transcript, or labels
 * a route by a filename. A whole-turn quotation is intentionally a separate type.
 * Consumers must use a live reading grant to show a model relationship. */
import type {BriefRef} from '../core/taskBrief.ts'
import type {SnapshotResponse} from '../core/types.ts'
import {visibleSemanticReading,type SemanticReadingLine} from '../core/summarizer/semanticSurface.ts'
import {safePublicTarget} from '../core/fileOutcome.ts'
import {routinePhaseLabel} from './mapPhaseObjects.ts'
import type {MapPhase} from './components/FishboneMeaning.tsx'
import type {ActionMeaning,MeaningText} from './actionMeaning.ts'
import type {mapTurnQuote} from './mapPhaseQuote.ts'

type Lang='en'|'zh'
export type StageRef=BriefRef&{stepId?:string}
export type DecisionKind='materials'|'issue'|'action'|'decision'|'change'|'verification'|'waiting'|'parallel'|'reported'
export type DecisionSource='fact'|'public-note'|'model-reading'|'local-evidence'
export type DecisionBasis={text:string;source:DecisionSource;refs:StageRef[]}
export type DecisionRelation={type:'sequence'|'parallel'|'reported-choice'|'recovery';label:string;refs:StageRef[]}
export type DecisionStage={headline:string;detail?:string;source:DecisionSource;kind:DecisionKind;refs:StageRef[];relations:DecisionRelation[];members:string[];basis:DecisionBasis[]}
const say=(l:Lang,z:string,e:string)=>l==='zh'?z:e
const shown=(v:MeaningText,l:Lang)=>l==='zh'?v.text:v.textEn
const uniqRefs=(rows:readonly StageRef[])=>{const keys=new Set<string>();return rows.filter(r=>{const k=JSON.stringify([r.turnId,r.turnIndex,r.unitId,r.callIds??[],r.stepId,r.eventSeq]);if(keys.has(k))return false;keys.add(k);return true})}
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0
const credential=new WeakMap<readonly SemanticReadingLine[],{snapshot:SnapshotResponse;turnId:string}>()
/** Pure per-render capability for the already admitted current reading. Ordinary
 * JSON cannot mint one. On each use we verify the exact live object again. No
 * public utterance is saved in the structural stage index. */
export function admittedStageReadings(s:SnapshotResponse,granted:boolean,now=Date.now()):readonly SemanticReadingLine[]{
 const j=s.journey,t=j.turns.at(-1)
 if(!granted||!t||s.panelActive!==true||!s.preferences.firstRunNoticeAck||s.preferences.paused||s.preferences.factsOnly||s.hostCapabilityWarning||j.catchUp||j.pendingConfirmation)return []
 const rows=visibleSemanticReading(j,t.turnId,{now});if(s.preferences.aiParticipation==='local-only'&&rows.some(row=>row.source!=='local-evidence'))return [];if(rows.length)credential.set(rows,{snapshot:s,turnId:t.turnId});return rows
}
const isCurrent=(a:readonly SemanticReadingLine[],origin:SnapshotResponse|undefined)=>{const entry=credential.get(a);if(!entry||origin!==entry.snapshot)return false;const {snapshot:s,turnId}=entry
 return (s.preferences.aiParticipation!=='local-only'||a.every(row=>row.source==='local-evidence'))&&s.panelActive===true&&s.preferences.firstRunNoticeAck&&!s.preferences.paused&&!s.preferences.factsOnly&&!s.hostCapabilityWarning&&!s.journey.catchUp&&!s.journey.pendingConfirmation&&visibleSemanticReading(s.journey,turnId)===a
}
const errorCode=new Set(['operation-error','test-failed','files-failed','command-nonzero','branch-error','background-job-failed','command-timeout','command-not-started','command-stopped'])
const testResult=new Set(['test-exit-zero','test-reported-pass','command-receipt-unknown'])
const waitingCode=new Set(['awaiting-receipt','branch-awaiting-reply','approval-request','question-request','files-unconfirmed','branch-unconfirmed','receipt-unverified'])
const askCode=new Set(['approval-request','question-request'])
const readSafe=(s:string)=>s.length>0&&s.length<=80&&safePublicTarget(s)&&!s.includes('..')&&!/[:\\@|%<>\u0000-\u001f]/u.test(s)
function owned(a:ActionMeaning,r:StageRef,tid:string,tn:number){
 return !!r&&r.turnId===tid&&r.turnIndex===tn&&r.unitId===a.unitId&&(
  r.callIds?.length?new Set(r.callIds).size===r.callIds.length&&r.callIds.every(c=>a.callIds.includes(c))&&r.eventSeq===undefined&&r.stepId===undefined:
  positive(r.eventSeq)&&!!r.stepId&&a.stepIds.includes(r.stepId))
}
function failedRead(v:MeaningText,l:Lang):string{
 // Replace a known, corroborated bilingual field, not any substring of prose.
 if(v.code==='operation-error'){const en=/^Reading files — (.+) returned an error$/u.exec(v.textEn)
  if(en&&readSafe(en[1])&&v.text==='读取文件 '+en[1]+' 返回错误')return say(l,'没能读取 '+en[1],'Could not read '+en[1])
 }return shown(v,l)
}
function one(v:MeaningText,l:Lang):DecisionBasis{return {text:failedRead(v,l),source:v.source==='fact'?'fact':v.source==='public-note'?'public-note':'model-reading',refs:[v.ref]}}
function provenance(s:DecisionSource,t:string,refs:StageRef[]):DecisionBasis{return {text:t,source:s,refs:uniqRefs(refs)}}
type StageSource={kind:DecisionKind;basis:DecisionBasis}
/** Each line names its own evidence. A result on an independent test may
 * explain what is still missing, never that an earlier failure recovered. */
export function decisionStage(p:MapPhase,l:Lang,options:{publicLines?:readonly SemanticReadingLine[];snapshot?:SnapshotResponse}={}):DecisionStage|undefined{
 if(!p||!p.key||!positive(p.turn)||!p.members.length)return
 const first=p.members[0],tid=first.primary?.action.ref.turnId
 if(!tid||p.members.some(m=>m.node?.kind!=='unit'||m.node.turnIndex!==p.turn||!m.members.length||m.members.some(a=>!m.node.unitIds.includes(a.unitId)||a.action.ref.turnId!==tid||a.action.ref.turnIndex!==p.turn)))return
 const members=p.members.flatMap(m=>m.node.unitIds)
 if(new Set(members).size!==members.length)return
 const owners=p.members.flatMap(m=>m.members)
 const sources=p.members.flatMap(m=>m.atomic?.rows?.length?[...m.atomic.rows,...m.members]:m.members)
 const valid=(a:ActionMeaning,v:MeaningText|undefined):v is MeaningText=>!!v&&!!shown(v,l)&&owned(a,v.ref,tid,p.turn)
 const uniqueFacts=new Map<string,{a:ActionMeaning;v:MeaningText}>()
 for(const a of sources){const v=a.outcome
  if(!valid(a,v)||v.source!=='fact')continue
  const key=JSON.stringify([v.ref.turnId,v.ref.unitId,v.ref.callIds??[],v.ref.stepId,v.ref.eventSeq])
  const prior=uniqueFacts.get(key);if(!prior||prior.a.memberCount!==1&&a.memberCount===1)uniqueFacts.set(key,{a,v})
 }
 const observations=[...uniqueFacts.values()]
 const risks=observations.filter(({v})=>errorCode.has(v.code)).map(({v})=>one(v,l))
 const waits=observations.filter(({v})=>waitingCode.has(v.code)).map(({v})=>({ask:askCode.has(v.code),b:one(v,l)}))
 // If the per-call view exceeded its sample bound, a known owner-level failure
 // stays visible even when its call falls outside the sample.
 const ordered:StageSource[]=[]
 function push(kind:DecisionKind,b:DecisionBasis|undefined){if(b?.text&&!ordered.some(row=>row.basis.text===b.text&&row.basis.source===b.source&&JSON.stringify(row.basis.refs)===JSON.stringify(b.refs)))ordered.push({kind,basis:b})}
 waits.filter(x=>x.ask).forEach(x=>push('waiting',x.b))
 risks.forEach(b=>push('issue',b))
 // Delegated requests can overlap and one can reply while another has not.
 // The native pairing is already identity-, session-, seq- and receipt-checked.
 const relations:DecisionRelation[]=[]
 for(const m of p.members){
  if(!m.branches?.[l]||!m.receipts?.length)continue
  const facts=m.receipts.map(r=>r.outcome)
  if(facts.some(v=>v.source!=='fact'||!m.members.some(a=>owned(a,v.ref,tid,p.turn))))continue
  const refs=facts.map(v=>v.ref),parts=facts.filter(v=>v.code==='branch-awaiting-reply'||v.code==='branch-return')
  if(parts.length===facts.length&&parts.some(v=>v.code==='branch-awaiting-reply')&&parts.some(v=>v.code==='branch-return')){
   push('parallel',provenance('fact',m.branches[l]!,refs));if(m.overlap)relations.push({type:'parallel',label:say(l,'这两项分工的等待时间有重叠','The waits for these assignments overlapped'),refs})
  }
 }
 // The reducer can place a delegated pair alongside a material read. Select
 // its uniquely owned receipts rather than naming the entire group "waiting".
 const children=observations.filter(({a,v})=>a.memberCount===1&&a.callIds.length===1&&a.category==='subagent'&&v.ref.callIds?.length===1)
 const returned=children.filter(({v})=>v.code==='branch-return'),outstanding=children.filter(({v})=>v.code==='branch-awaiting-reply')
 if(returned.length&&outstanding.length){
  const chosen=[returned[0],outstanding[0]]
  push('parallel',provenance('fact',chosen.map(({v})=>shown(v,l).replace(/[。.]$/u,'')).join(l==='zh'?'；':'; ')+say(l,'。','.'),chosen.map(({v})=>v.ref)))
 }
 // Many tools can finish in one reducer action. Separate record of a process
 // exiting from verified case totals. No summing different runs, no theme or
 // suite attribution from filenames, and never claim an earlier issue recovered.
 const tests=observations.filter(({a,v})=>a.memberCount===1&&a.callIds.length===1&&a.category==='test'&&v.ref.callIds?.length===1)
 const ended=tests.filter(({v})=>v.code==='test-exit-zero'&&v.certainty==='confirmed')
 const notYet=tests.filter(({v})=>v.code==='awaiting-receipt'&&v.certainty==='pending')
 if(notYet.length)push('waiting',one(notYet[0].v,l))
 if(ended.length>1)push('verification',provenance('fact',say(l,ended.length+' 次测试运行已结束，用例通过数尚未核实。',ended.length+' test runs exited normally; passing-case counts are unverified.'),ended.map(({v})=>v.ref)))
 waits.filter(x=>!x.ask).forEach(x=>push('waiting',x.b))
 const incident=first.node.incidentBatch&&p.members.length===1&&first.node.unitIds.length>=2
 const coversOwners=(refs:readonly StageRef[])=>owners.every(a=>a.callIds.length>0&&a.callIds.every(id=>
   refs.some(r=>r.unitId===a.unitId&&r.callIds?.includes(id))))
 const lines=options.publicLines
 if(lines&&isCurrent(lines,options.snapshot))for(const line of lines){
  if(!line.segments.length)continue
  const refs=line.segments.map(s=>s.ref)
  if(!refs.every(r=>owners.some(a=>owned(a,r,tid,p.turn))))continue
  // A statement about one read cannot stand in for a larger set of reads.
  // Keep partial interpretations on their own evidence, not the stage title.
  if(!incident&&owners.length>1&&owners.every(a=>a.category==='read'||a.category==='search')&&!coversOwners(refs))continue
  const summary=line.summary?.[l]
  if(summary){
   const origin=line.source==='local-evidence'?'local-evidence':'model-reading'
   push('reported',provenance(origin,summary,refs))
  }
  if(line.relation==='parallel')relations.push({type:'parallel',label:say(l,'并行分工与各自的记录','Delegation and its separate records'),refs})
  if(line.relation==='sequence')relations.push({type:'sequence',label:say(l,'只表示发生顺序','Order in time only'),refs})
 }
 // Never promote optional text merely because an older caller set
 // MeaningText.source. Only the verifier-issued current reading or the separately
 // gated, turn-scoped public quote may introduce language beyond facts.
 for(const {a,v} of observations){
  if(v.code==='files-confirmed'||v.code==='unit-files-confirmed'){
   const item=one(v,l)
   const object=l==='zh'?phaseObject(item.text):''
   const label=object.startsWith('更新源码 ')?'':object
   push('change',label?{...item,text:label}:item)
  }
  if(a.category==='test'&&testResult.has(v.code))push('verification',one(v,l))
 }
 const reads=observations.filter(({a,v})=>a.category==='read'&&v.certainty==='confirmed'&&v.code==='read-confirmed')
 if(reads.length){const text=routinePhaseLabel('read',p.turn,reads.map(x=>x.a),l,p.members.some(m=>m.atomic?.partial===true),'')
  if(text)push('materials',provenance('fact',text,reads.map(x=>x.v.ref)))}
 // Keep failures and permission waits ahead of contextual labels. These
 // facts are scoped to the current phase, including under turn filters.
 if(l==='zh'){
  const receipts=observations.filter(x=>x.v.code==='receipt-recorded'&&x.v.source==='fact')
  const described=new Set<string>()
  for(const [prefix,label] of [['环境检查','检查工作环境'],['读图','调取图片'],['交付请求','提交交付请求']] as const){
   const refs=receipts.filter(x=>x.v.text===prefix+'已返回，结果未核实').map(x=>x.v.ref)
   if(!refs.length||!refs.every(r=>r.callIds?.length===1))continue
   const ids=new Set(refs.map(r=>r.callIds![0]))
   if(!ids.size||ids.size!==refs.length)continue
   const kinds=prefix==='读图'?[...new Set(receipts.filter(x=>x.v.text===prefix+'已返回，结果未核实').map(x=>x.a.pictureLabel).filter(Boolean))]:[]
   const subject=kinds.length?'调取'+kinds.slice(0,2).join('和'):label
   const caption=subject+'，结果待核实'
   push('materials',provenance('fact',caption,refs))
   described.add(prefix+'已返回，结果未核实')
  }
  for(const {v} of observations)if(!described.has(v.text))push('action',one(v,l))
 }else for(const {v} of observations)push('action',one(v,l))
 const main=ordered[0];if(!main)return
 if(incident&&risks.length){
   const riskRefs=uniqRefs(risks.flatMap(x=>x.refs))
   const n=new Set(riskRefs.map(r=>r.unitId)).size
   const problems=provenance('fact',say(l,n===members.length?'连续出现的 '+n+' 项操作问题':n+' 项操作遇到问题',
     n===members.length?n+' consecutive actions with problems':n+' actions encountered problems'),riskRefs)
   const reports=ordered.filter(x=>x.kind==='reported').map(x=>x.basis)
   const report=reports.find(r=>coversOwners(r.refs))
   // A partial but admitted reading is useful in its own scope, not a claim
   // about the entire trouble-shooting stage. A full reading may lead, with
   // observed problems kept as a separate, fact-sourced line.
   const part=reports[0]
   const other=ordered.find(x=>x.kind==='waiting'||x.kind==='verification'||x.kind==='materials')?.basis
   const main=report??problems
   const detail=report?problems:part?{...part,text:say(l,'其中部分操作：','Some of these actions: ')+part.text}:other??risks[0]
   const basis=[main,...(detail.text!==main.text?[detail]:[])]
   const refs=uniqRefs([...observations.map(x=>x.v.ref),...basis.flatMap(x=>x.refs)])
   return {headline:main.text,detail:detail.text,source:main.source,kind:'issue',refs,relations,members,basis}
 }
 // The source and references of the second sentence stay separate. Only use a
 // different observation, not a duplicate of the summary or action label.
 const mainIds=new Set(main.basis.refs.map(r=>JSON.stringify([r.turnId,r.unitId,r.callIds??[],r.eventSeq,r.stepId])))
 const next=ordered.find(x=>x.basis.text!==main.basis.text&&!(main.basis.refs.length>1&&x.basis.source===main.basis.source&&x.basis.refs.every(r=>mainIds.has(JSON.stringify([r.turnId,r.unitId,r.callIds??[],r.eventSeq,r.stepId]))))&&(
  x.kind==='issue'||x.kind==='waiting'||x.kind==='reported'||x.kind==='materials'||x.kind==='change'||x.kind==='verification'||x.kind==='parallel'))
 // Do not attribute a failure to the operation next to it. A separate
 // phase label may name the accompanying activity, with both sources intact.
 const detail=next&&main.kind==='issue'&&next.kind==='waiting'
  ?{...next.basis,text:say(l,'另一项操作的状态：','Separate operation: ')+next.basis.text}:next?.basis
 const basis=[main.basis,...(detail?[detail]:[])]
 return {headline:main.basis.text,...(detail?{detail:detail.text}:{}),source:main.basis.source,kind:main.kind,refs:uniqRefs(basis.flatMap(x=>x.refs)),relations,members,basis}
}
type Quote=NonNullable<ReturnType<typeof mapTurnQuote>>
export type DecisionReport={label:string;statements:{role:'statement'|'reported-choice'|'reported-limit';text:string;ref:StageRef}[];source:'public-note'}
/** An ENTIRE TURN quotation. Call only in MapStageTrail's already scoped and
 * expiring quote branch. This helper has no snapshot access and never assigns
 * a claim to the preceding action. Preserve subject, modality, scope and
 * negation verbatim, including mixed-language material. Generic discourse
 * signals classify the sentence, they do not manufacture a new statement. */
export function decisionReportFromQuote(quote:Quote|undefined,l:Lang):DecisionReport|undefined{
 if(!quote||!positive(quote.ref.eventSeq)||!positive(quote.ref.turnIndex)||!quote.ref.turnId||quote.ref.unitId||quote.ref.callIds?.length)return
 const raw=quote.text.replace(/^(?:公开说明|公开报告|公开发现)[：:][ \t]*/u,'')
 const parts=raw.match(/[^。！？!?\n]+[。！？!?]*|[。！？!?]+/gu)||[]
 if(!parts.length||parts.join('')!==raw||parts.length>6)return
 // Do not treat a positive-looking fragment after an arbitrary comma as an
 // actual choice ("if …, we decided …"). Require an explicit performed speech
 // act at the start, or an explicit consequence connective in its own clause.
 // Questions, conditions, quoted intentions and deferred choices stay neutral.
 const uncertain=/(?:[？?「」『』“”"]|(?:^|[，,。；;\s])(?:若|如(?:果|若)?(?!今)|倘|只要|除非|假如|假设|等.{0,40}(?:再|后)|待.{0,40}(?:再|后))|可能|也许|或许|是否|要不要|能否|哪(?:一|个|種|种|条|些)|还不能|尚不能|不能(?:因此|据此|认定|排除)|无法(?:确认|决定)|不一定|未必|还没(?:有)?决定|尚未决定|没(?:有)?决定|并非|不代表|不是说|原以为|曾考虑|本来打算|有人说)|\b(?:if|unless|until|when|once|provided|might|maybe|whether|which|could|would|not yet|not decided|not ruled out|did not decide|didn't decide|not sure|said that|reported that)\b/iu
 const choice=/(?:^\s*(?:(?:所以|因此|因而|于是)[，,]?)?|[，,；;]\s*(?:所以|因此|因而|于是)[，,]?)\s*(?:我们|我)?(?:最终|现在|本轮|这次|本次)?(?:决定|暂时|暂)?(?:(?:不|未|没有|不再)采用|改用了?|转为|决定采用|选用|选择了|排除了)|(?:^\s*(?:(?:therefore|so|hence|as a result)[,\s]+)?|[;,]\s*(?:therefore|so|hence|as a result)[,\s]+)(?:we|I|the team)\s+(?:decided (?:not )?to|chose (?:not )?to|ruled out|switched to|did not adopt)\b/iu
 const pending=/(?:还在等|仍在等|尚未|还没|仍未|未能|不能确认|暂未)|\b(?:still waiting|awaiting|not yet|unconfirmed|not confirmed)\b/iu
 const statements=parts.map(text=>({role:(!uncertain.test(text)&&choice.test(text)?'reported-choice':!quote.earlier&&pending.test(text)?'reported-limit':'statement') as DecisionReport['statements'][number]['role'],text,ref:quote.ref}))
 return {source:'public-note',label:quote.earlier?say(l,'较早的说明 · 不代表验证结果','Earlier public statement, not a later verification'):say(l,'本轮已知信息，未独立核实','As reported this turn, not independently verified'),statements}
}
