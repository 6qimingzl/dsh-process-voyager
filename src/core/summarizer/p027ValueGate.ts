/**
 * No source access, persistence or inference. Operates ONLY on already scoped,
 * complete public statements. It may decline a pointless selection, never
 * authorise a request, supply a cause or assert an outcome.
 */
import {explicitPublicQuestion} from './p026PublicQuestion.ts'

/** Two identical propositions introduced by different request scaffolding
 * are not two alternative questions. Keep case, negation, quantities, scope
 * and wording IN the proposition. No embedding, translation or fuzzy match.
 * Prefer a missed duplicate to merging unlike work. */
export function publicQuestionKey(s:string):string|undefined{
 const q=explicitPublicQuestion(s)
 return q?JSON.stringify([q.language,q.body]):undefined
}

/** Exact statement of the still-open PUBLIC question, not a fuzzy claim that
 * a response settled it. No condition, subject, number, negation or quote is
 * dropped. Only use while the single later operation has NO result at all. */
export function explicitlyStillOpen(goal:string,update:string):boolean{
 const q=explicitPublicQuestion(goal)
 if(!q)return false
 if(q.language==='zh')return ['，目前仍未核实。','，目前仍无法确认。','，还没有结论。'].some(s=>update===q.body+s)
 return ['We have not yet verified ','We have not yet confirmed '].some(s=>update===s+q.body+'.')
}

/** Receipt-bound answer about physical termination only. Strip nothing from
 * an open-ended proposition. Exact positive result modifiers require an
 * explicit zero exit; nonzero/unknown execution may never imply success. */
export function publicExitAnswer(goal:string,note:string,code:string,calls:number):boolean {
 const terminal=(s:string)=>s.trim().replace(/[。.!?！？]$/u,'')
 const q=terminal(goal),a=terminal(note)
 const x=/^(?:只需(?:要)?|只想|只问)?(?:请)?(?:确认|核对|判断|核实|告诉我)?((?:(?:最后一次|本次|这次|这条|该)(?:测试|构建)?|测试|构建)?(?:进程|命令))是否(?:已经|已)?(正常)?(退出|结束)$/u.exec(q)
 const y=/^((?:(?:最后一次|本次|这次|这条|该)(?:测试|构建)?|测试|构建)?(?:进程|命令))(?:已经|已)?(正常)?(退出|结束)$/u.exec(a)
 if(!x||!y||x[1]!==y[1]||x[2]!==y[2]||x[3]!==y[3])return false
 if(calls<1||calls>1&&!x[1].startsWith('最后一次'))return false
 if(code==='test-exit-zero'||code==='command-exit-zero')return true
 return !x[2]&&code==='command-nonzero'
}

/** R4 automatic participation gate. This is a local, zero-provider decision;
 * it deliberately makes no claim about whether a model is available/authorized.
 * The host supplies the physical-attempt or explicit policy-change watermark,
 * not the poll watermark. A stage becoming sealed is a material event even
 * when its last tool receipt was observed during an earlier poll. */
import type { SessionJourney, ToolActivity } from '../types.ts'
import type { GenerationRequest } from './prompts.ts'
import {toolOutcomeFacts} from './narrative.ts'

export type ParticipationDecision={eligible:boolean;reason:string;stageKey:string}
export type ParticipationMode='local-only'|'smart'|'full'
type ParticipationOptions={storyUpdate?:{unitId:string;seq:number};sinceSeq?:number;publicNote?:(id:string)=>string;transitions?:ReadonlyMap<string,{seq:number;text:string}>}

/** Only an opaque comparison key; never serialize source text in decision logs. */
function stageTag(values:unknown):string {
 let h=2166136261
 for(const ch of JSON.stringify(values)){h=Math.imul(h^ch.charCodeAt(0),16777619)}
 return (h>>>0).toString(16).padStart(8,'0')
}
function isBadReceipt(t:ToolActivity):boolean {
 const f=toolOutcomeFacts(t),r=f.result
 return t.isError===true||t.editOutcome==='failed'||t.editOutcome==='partial'||
   !!t.errorCode||(r?.testsFailed??0)>0||(r?.exitCode!==undefined&&r.exitCode!==0)||
   ['failed','failed-protocol','timed-out','signalled','stopped','no-start'].includes(f.outcome)
}
const readKinds=new Set(['read','search','web'])
export function participationValue(j:SessionJourney,p:GenerationRequest,mode:ParticipationMode,opts:ParticipationOptions={}):ParticipationDecision {
 const no=(reason:string,stageKey=''):ParticipationDecision=>({eligible:false,reason,stageKey})
 if(mode==='local-only')return no('local-only')
 if(p.phase==='backfill')return no('historical-backfill')
 if(!p.shouldSend)return no('unchanged-generation-evidence')
 const turn=j.turns.at(-1)
 if(!turn||!Number.isSafeInteger(j.latestSeq))return no('no-current-turn')
 const cutoff=Math.max(0,opts.sinceSeq??0)
 if(j.latestSeq<=cutoff)return no('no-new-evidence')
 const units=turn.units,known=new Set<string>()
 // Invalid or duplicate identity is not a permission to broaden the evidence.
 if(units.some(u=>u.turnId!==turn.turnId||u.sessionId!==j.sessionId||known.has(u.unitId)||!known.add(u.unitId)))return no('invalid-stage-scope')
 const seen=new Set<string>(),calls:ToolActivity[]=[]
 for(const u of units)for(const t of u.tools??[]){
  if(t.sessionId!==j.sessionId||t.turnId!==turn.turnId||t.unitId!==undefined&&t.unitId!==u.unitId||seen.has(t.toolCallId)||!u.toolCallIds.includes(t.toolCallId))return no('invalid-receipt-scope')
  seen.add(t.toolCallId);calls.push(t)
 }
 const fresh=calls.filter(t=>(t.resultSeq??t.seq)>cutoff)
 const freshBad=fresh.filter(isBadReceipt),freshPending=fresh.filter(t=>t.endedAt===undefined)
 const finished=p.phase==='closeout'&&turn.endedAt!==undefined
 const sealed=units.filter((u,i)=>{
   if(!(u.tools?.length||u.stepIds.length))return false
   if(!u.tools?.length&&u.seqRange[1]<=cutoff)return false
   // Ended/adjacent phase boundary permits a single aggregate; do not use
   // current-open reading receipts or polling as independent new stages.
   const next=units[i+1]
   if(u.endedAt===undefined&&!next&&!finished)return false
   const boundary=next?.seqRange[0]??u.seqRange[1]
   return (u.seqRange[1]>cutoff||boundary>cutoff)&&!(u.tools??[]).some(t=>t.endedAt===undefined)
 })
 const ownTrail=(j.publicGoalTrail??[]).filter(x=>x.sessionId===j.sessionId&&x.turnId===turn.turnId)
 const latestGoal=ownTrail.at(-1),previousGoal=ownTrail.at(-2)
 const changedGoal=!!latestGoal&&!!previousGoal&&latestGoal.seq>cutoff&&latestGoal.seq<=j.latestSeq&&
   !!latestGoal.text&&!!previousGoal.text&&(latestGoal.digest??latestGoal.text)!==(previousGoal.digest??previousGoal.text)
 const lateBad=j.turns.slice(0,-1).flatMap(t=>t.units.flatMap(u=>(u.tools??[]).filter(v=>v.sessionId===j.sessionId&&v.turnId===t.turnId&&(v.resultSeq??0)>cutoff&&(v.resultSeq??0)<=j.latestSeq&&isBadReceipt(v))))
 const final=turn.finalAnswer,hasNewAnswer=final?.present===true&&(final.seq??0)>cutoff
 // A committed ordinary answer is already the product result. Digest clipping
 // for display does not turn that answer into a material process stage.
 // Automatic full participation may not purchase a second paraphrase without
 // process evidence. Leave late faults, changed goals, open approvals, unresolved
 // work, and explicitly requested generation to their existing independent paths.
 if(mode==='full'&&finished&&turn.endReason==='completed'&&hasNewAnswer&&final?.outcome?.text.trim()&&
    calls.length===0&&turn.stats.toolCount===0&&turn.stats.errorCount===0&&!lateBad.length&&!changedGoal&&
    !j.pendingConfirmation&&final.remainingWork?.state!=='known')return no('already-covered-locally')
 const hasApproval=!!j.pendingConfirmation&&(fresh.length>0||sealed.length>0)
 // Require native changes for a closeout without a new public final answer.
 // A stage whose very same receipts have already been sent is not rebought.
 const completion=finished&&(fresh.length>0||sealed.length>0||hasNewAnswer||changedGoal)
 const assigned=(t:ToolActivity)=>t.intentCategory==='subagent'&&!['list_agents','send_message','wait_agent'].includes(t.toolName)
 const branchCalls=calls.filter(assigned)
 const branchGap=branchCalls.length>1&&fresh.some(assigned)&&
   new Set(branchCalls.map(t=>t.runId??t.toolCallId)).size>1&&
   (branchCalls.some(isBadReceipt)||branchCalls.some(t=>t.endedAt===undefined)&&branchCalls.some(t=>t.endedAt!==undefined))
 const phaseIds=sealed.map(u=>u.unitId)
 const stageKey=stageTag([j.sessionId,turn.turnId,phaseIds,
   freshBad.map(t=>[t.toolCallId,t.resultSeq??t.seq]),lateBad.map(t=>[t.turnId,t.toolCallId,t.resultSeq]),
   changedGoal?latestGoal!.seq:0,hasNewAnswer?final!.seq:0,hasApproval?j.pendingConfirmation?.since:0,
   completion?'closed':'',branchGap?fresh.filter(assigned).map(t=>[t.toolCallId,t.resultSeq??t.seq]):[]])
 const material=sealed.length>0||freshBad.length>0||lateBad.length>0||changedGoal||completion||branchGap||hasApproval
 const update=opts.storyUpdate
 const currentUpdate=update&&p.phase==='live'&&j.turnActive&&!j.pendingConfirmation&&update.seq>cutoff&&update.seq<=j.latestSeq&&
    p.targetUnitIds.includes(update.unitId)&&units.some(u=>u.unitId===update.unitId&&u.seqRange[0]<=update.seq&&u.seqRange[1]>=update.seq)
 // Smart pays for an explanation of a change in the work, never for a
 // particular word, sentence length, number of messages or elapsed time.
 if(mode==='smart'){
   if(finished)return no('smart-local-facts-sufficient',stageKey)
   if(j.pendingConfirmation)return no('smart-local-wait',stageKey)
   if(changedGoal&&fresh.length)return {eligible:true,reason:'smart-goal-transition',stageKey}
   if(branchGap)return {eligible:true,reason:'smart-branch-gap',stageKey}
   if(lateBad.length)return {eligible:true,reason:'smart-late-failure',stageKey}
   const targeted=new Set(p.targetUnitIds)
   const scoped=units.filter(u=>targeted.has(u.unitId)).flatMap(u=>u.tools??[])
   if(scoped.some(c=>(c.resultSeq??c.seq)>cutoff&&isBadReceipt(c))&&new Set(scoped.map(c=>c.stepId)).size>1)
     return {eligible:true,reason:'smart-complex-failure',stageKey}
   // A public finding at the transition from editing to verification
   // can explain what changed. Simple reads and routine edits stay local.
   if(update&&currentUpdate){
     const checked=scoped.filter(c=>(c.intentCategory==='test'||c.intentCategory==='build'||c.commandReceipt?.passed!==undefined||c.commandReceipt?.failed!==undefined)&&
       c.resultSeq!==undefined&&c.resultSeq>cutoff&&c.resultSeq<=update.seq)
     const firstEdit=calls.find(c=>c.intentCategory==='edit'&&c.resultSeq!==undefined&&c.resultSeq>cutoff)
     if(firstEdit?.resultSeq!==undefined&&checked.some(check=>firstEdit.resultSeq!<check.seq))
       return {eligible:true,reason:'smart-public-explanation-gap',stageKey:stageTag([j.sessionId,turn.turnId,'story',update.unitId,update.seq])}
   }
   return no(fresh.length&&fresh.every(c=>readKinds.has(c.intentCategory))?'smart-routine-read':'smart-local-facts-sufficient',stageKey)
 }
 if(update&&currentUpdate){
   return {eligible:true,reason:'full-material-stage',stageKey:stageTag([j.sessionId,turn.turnId,'story',update.unitId,update.seq])}
 }
 if(!material&&p.phase==='live'&&j.turnActive&&fresh.length&&!freshPending.length&&!j.pendingConfirmation&&opts.transitions){
  const transitions=p.targetUnitIds.flatMap(id=>{
   const n=opts.transitions!.get(id)
   const proof=p.evidence[id]?.publicPurpose
   if(!n?.text||!known.has(id)||!Number.isSafeInteger(n.seq)||n.seq<=cutoff||n.seq>j.latestSeq||
      !proof||!(proof===n.text||proof.endsWith('；'+n.text)))return []
   const current=units.find(u=>u.unitId===id)
   if(!current||current.tools?.some(t=>t.endedAt===undefined||t.intentCategory==='subagent'))return []
   if(n.seq===j.latestSeq){
    const events=current.tools?.filter(t=>t.resultSeq&&t.resultSeq>t.seq&&t.resultSeq<n.seq)??[]
    const distinctFiles=new Set(events.map(t=>t.targetPath).filter(Boolean)).size>=2
    const commandSteps=new Set(events.filter(t=>t.intentCategory==='command').map(t=>t.stepId)).size
    if(proof===n.text||!events.some(t=>t.resultSeq!>cutoff)||!(distinctFiles||mode==='full'&&commandSteps>=2))return []
   }
   return [[id,n.seq]]
  })
  if(transitions.length)return {eligible:true,reason:'full-material-stage',stageKey:stageTag([j.sessionId,turn.turnId,'update',transitions])}
 }
 if(!material)return no('await-stage-boundary',stageKey)
 return {eligible:true,reason:completion?'full-closeout':changedGoal?'full-goal-change':'full-material-stage',stageKey}
}
