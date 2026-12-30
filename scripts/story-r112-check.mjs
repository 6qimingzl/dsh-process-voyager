import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
 export {buildFishbone,fishbonePathKind} from './src/core/fishbone.ts'
 export {storyPaths,storyMapGroups} from './src/client/storyMap.ts'
 export {JourneyBuilder} from './src/core/journey.ts'
 export {SummaryScheduler} from './src/core/summarizer/scheduler.ts'
 export {createLedger,recordDispatch,recordTerminal} from './src/core/usageLedger.ts'
 export {auditPrompt,parseAudit,TurnAudit} from './src/host/storyAudit.ts'
 export {VoyagerHost} from './src/host/manager.ts'
 export {ConversationPreferences} from './src/host/sessionPreferences.ts'
 export {DEFAULT_PREFERENCES} from './src/core/types.ts'
 export {classifyTool} from './src/core/facts.ts'
 export {publicIntent} from './src/core/story/authorSources.ts'
 export {planStoryLive,nativeStoryTargets,nativeStoryBase} from './src/host/storyLive.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {readStory} from './src/core/story/reading.ts'
 export {exportReviewedStory,checkStoryDelivery} from './src/core/story/authorDelivery.ts'
 export {attachToolRecoveryIdentity} from './src/core/facts.ts'
 export {factScopeForUnit} from './src/core/summarizer/textQuality.ts'
 `,resolveDir:process.cwd()},plugins:[{name:'pure',setup(b){b.onResolve({filter:/^react(-dom)?$/},a=>({path:a.path,namespace:'pure'}));b.onLoad({filter:/.*/,namespace:'pure'},()=>({contents:'module.exports={createContext:()=>({}),memo:x=>x,forwardRef:x=>x}'}))}}],define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {planStoryLive,nativeStoryTargets,nativeStoryBase,indexStory,readStory,exportReviewedStory,checkStoryDelivery,snapshotStoryEvidence,factScopeForUnit}=mod.exports
const sessionId='session-demo',turnId='turn-demo',goal='按实景制作校园入口的3D交互模型。'
function unit(i) {
 const unitId='unit-demo-'+i,stepId='step-demo-'+i,seq=i*6+3
 const tool={toolName:'read',intentCategory:'read',unitId,turnId,sessionId,toolCallId:'call-demo-'+i,stepId,seq,startedAt:seq,...(!i&&{resultSeq:seq+1,endedAt:seq+1,isError:false})}
 mod.exports.attachToolRecoveryIdentity(tool,{path:'/demo/reference.csv'})
 return {unitId,turnId,sessionId,seqRange:[seq-1,seq+2],stepIds:[stepId],toolCallIds:[tool.toolCallId],tools:[tool],fileChanges:[],status:i?'active':'completed',errorCount:0,startedAt:seq-1}
}
const all=[unit(0),unit(1)],texts=['已核对现场照片：校名石背后是图书馆。','我会按这个构图搭建可旋转的校园入口模型。']
const notes=all.map((u,i)=>({sessionId,turnId,stepId:u.stepIds[0],unitId:u.unitId,goalSeq:1,stepSeq:u.seqRange[0],seq:u.seqRange[1],time:u.seqRange[1],text:texts[i]}))
const lookup=id=>notes.filter(n=>n.unitId===id)
const turn={turnId,turnIndex:1,startedAt:1,publicUserGoal:{sessionId,turnId,text:goal,seq:1,truncated:false},units:[all[0]]}
const j={sessionId,latestSeq:5,lastEventAt:5,turnActive:true,turns:[turn]}
const s={journey:j,hostBuildId:'R12-1234567890abcdef',serverNow:100,panelActive:true,preferences:{paused:false,factsOnly:false,firstRunNoticeAck:true,aiParticipation:'full'},preferenceScope:{expected:{}},readOnlyLaneTicket:'1'.repeat(48),publicGoalView:{v:1,ownerEpoch:'a'.repeat(32),build:'R12-1234567890abcdef',sessionId,latestSeq:5,challenge:'3'.repeat(32),remainingMs:10000},summaryProvenanceDestination:'fixture',modelStatus:{ok:true,provider:'fixture',model:'not-invoked'}}
const frame=()=>({snapshot:s,index:indexStory(j,turnId,{evidence:snapshotStoryEvidence(j)}),generationNotes:lookup,wholeGoal:goal})
const request=(u,current=frame)=>planStoryLive(current,{shouldSend:true,generationLength:'balanced',phase:'live',targetUnitIds:[u.unitId],evidence:{[u.unitId]:factScopeForUnit(u)},outputBudget:{fixedJsonTokens:80,visibleTargetTokens:120,targetCount:1}},100)
const peer=new AbortController()
const packet=()=>exportReviewedStory(s,frame().index,peer.signal,100,lookup)
const currentLines=()=>{const p=packet();return p?checkStoryDelivery(JSON.stringify(p),s,frame().index,100):[]}
function source(d,k='reported'){return JSON.parse(d.request.user).evidence.filter(r=>r.source===k).map(r=>r.id)}
function proposed(d,text,refs,kind='finding'){return d.review(JSON.stringify({lines:[{kind,text,refs}]}),100)}
function seq(n){j.latestSeq=j.lastEventAt=s.publicGoalView.latestSeq=n}





const {VoyagerHost,buildFishbone,storyMapGroups,storyPaths,fishbonePathKind}=mod.exports
const host=Object.create(VoyagerHost.prototype)
const rt={epoch:1,sessionId,peer:{signal:peer.signal},p026Reader:peer.signal,
 builder:{modelInfo:{provider:'demo',model:'demo'},snapshot:()=>j,state:j,storyNotesForUnit:lookup,generationGoalForTurn:()=>goal},
 scheduler:{inFlight:false,begin(){this.inFlight=true},finish(){this.inFlight=false},clearPending(){}},summaryBaseSeq:0}

let now=100,stored,authorized=true,activeNative
const noop=()=>{}
const native={id:sessionId,header:{id:sessionId}}
activeNative=native
const calls=[],response=[],model={provider:'fixture',model:'not-invoked'}
Object.assign(rt,{panelVisible:true,lastPanelPollAt:now,hydrated:true,eventTimeline:[],committedProgress:{since:()=>true},scheduler:new mod.exports.SummaryScheduler()})
Object.assign(rt.peer,{principal:{kind:'owner'}})
Object.assign(rt.builder,{readingWitness:()=>'demo-anchor',historicalReadOnlyThrough:0})
Object.assign(j,{usage:{failedCount:0}})
Object.assign(s.preferences,{refreshIntervalSec:10})
Object.assign(host,{now:()=>now,currentScope:()=>true,readingRoute:()=>'demo',fullRoutePermitted:()=>authorized,
 forSession:()=>s.preferences,choiceRoute:()=>undefined,rootId:()=>sessionId,legacy:()=>false,budget:()=>({stopped:false}),
 ctx:{get:k=>k==='sessions'?{get:()=>activeNative}:{stream:noop}},
 children:{close:noop,covered:()=>false,preempt:()=>false,unverifiedDelegated:()=>false},
 usageBook:{get:()=>({})},runtimes:new Map([[sessionId,rt]]),storyGrants:new WeakMap([[rt,frame]]),
 store:{flush:noop,get:()=>stored,put:(id,j,readings)=>{stored={sessionId:id,readings}}},recordUsage:noop,noteError:(_,e)=>{throw e},
 inspectModel:async()=>({...model,source:'follow',destination:'DSH:fixture',capabilities:{}}),
 narrativeBinding:()=> 'fixture',narrativeThinking:()=>undefined,
 execute:async(r,d,wire,kind,tid,signal,retry,apply)=>{
   const auth=host.requestOwner(rt,signal)
   assert(auth.valid()&&auth.task)
   if(!calls.length){
     host.releasePanel(rt);rt.peer=undefined;peer.abort()
     now+=30000
     assert(!signal.aborted&&auth.valid())
   }
   assert.equal(wire.canDispatch(),true)
   wire.onDispatched()
   const rows=JSON.parse(wire.user).evidence,reported=rows.filter(r=>r.source==='reported')
   calls.push({kind,rows})
   const a=reported.at(-1).id
   const lines=kind==='live'?[{kind:'finding',text:'图书馆位于校名石后方。',role:'spine',refs:[a]}]:
     [{kind:'result',text:'已生成交互场景，旋转检查正常。',refs:[a],role:'spine'},
      {kind:'purpose',text:'对照实景检查构图，方便后续调整场景。',refs:[reported[1].id],role:'support',parentStage:reported[0].stage}]
   response.push(apply({text:JSON.stringify({lines})}))
 }})
host.storyGrants.delete(rt)
host.startTurnTask(rt)
assert(!rt.turnTask)
host.storyGrants.set(rt,frame)
host.startTurnTask(rt)
assert(host.currentTask(rt))
const task=rt.turnTask
assert(!host.taskFrame(rt,task))
const step=async()=>{host.tickSession(rt,now);await new Promise(r=>setImmediate(r))}
await step()
now+=3100;await step()
assert.equal(calls.length,1,j.summaryError||rt.participationReason)
assert.equal(response[0].status,'adopted')
assert.equal(stored.readings[0].lines.length,1)
assert.equal(host.gateOpen(rt,now),false)
assert.equal(host.taskFrame(rt,task).snapshot.publicGoalView,undefined)
assert.equal(host.taskFrame(rt,task).snapshot.readOnlyLaneTicket,undefined)
assert.equal(host.taskFrame(rt,task).snapshot.panelActive,false)
authorized=false;assert.equal(host.currentTask(rt),undefined);authorized=true
s.preferences.paused=true;assert.equal(host.currentTask(rt),undefined);s.preferences.paused=false
s.preferences.aiParticipation='smart';assert.equal(host.currentTask(rt),undefined);s.preferences.aiParticipation='full'
activeNative={...native};assert.equal(host.currentTask(rt),undefined);activeNative=native
turn.units.push(all[1]);seq(11)
now+=5000;await step();now+=12000;await step()
assert.equal(calls.length,2,j.summaryError||rt.participationReason)
const third=unit(2)
third.tools=[];third.toolCallIds=[]
notes.push({...notes[1],unitId:third.unitId,stepId:third.stepIds[0],text:'交互场景已生成，旋转操作检查正常。',seq:17,stepSeq:14,time:17})
turn.units.push(third);seq(18)
turn.stats={};turn.fileEditCounts={};turn.endRecorded=true;turn.endedAt=18;turn.endReason='completed';j.turnActive=false
turn.finalAnswer={seq:17,present:true,turnStatus:'completed'}
await step();now+=4000;await step()
assert.deepEqual(calls.map(c=>c.kind),['live','live','closeout'],j.summaryError||rt.participationReason)
assert(calls[2].rows.some(r=>r.finalReply&&r.period==='current'))
assert(calls[2].rows.some(r=>r.source==='reported'&&r.period==='earlier'))
assert(calls.every(c=>c.rows.every(r=>!Object.hasOwn(r,'needsReview'))))
assert(stored.readings[0].lines.some(l=>l.closeout&&l.kind==='result'),JSON.stringify(response))
for(let i=0;i<3;i++){now+=60000;await step()}
assert.equal(calls.length,3);assert(!host.currentTask(rt))
console.log('PASS active owner -> hidden in flight -> background progress -> closeout -> stored, stopped; revocation, pause, smart, session identity checked')

s.serverNow=now
s.publicGoalView.ownerEpoch='f'.repeat(32)
s.publicGoalView.challenge='5'.repeat(32)
s.summaryProvenanceDestination=task.destination
s.modelStatus=rt.modelStatus
const delivery=()=>exportReviewedStory(s,frame().index,task.signal,now,lookup)
s.panelActive=false;assert.equal(delivery(),undefined)
s.panelActive=true
const returned=delivery()
assert(returned?.lines.some(l=>l.closeout&&l.kind==='result'))
assert(checkStoryDelivery(JSON.stringify(returned),s,frame().index,now).length)
s.readOnlyLaneTicket='8'.repeat(48)
assert.equal(checkStoryDelivery(JSON.stringify(returned),s,frame().index,now).length,0)
console.log('PASS returned reader gets reviewed closeout, hidden/stale panel gets no packet')

const {parseAudit,TurnAudit}=mod.exports
const original=JSON.stringify(stored)
const items=host.auditItems(rt)
assert(items.length>=2,JSON.stringify(items))
let count=0,finish,batchRequest
host.routes={state:()=>({paused:false})}
host.execute=async(r,d,wire,kind,tid,signal,retry,apply)=>{
 assert.equal(kind,'semantic-audit')
 assert(wire.canDispatch())
 count++
 batchRequest=JSON.parse(wire.user)
 assert.equal(batchRequest.length,items.length)
 assert(!wire.user.includes('session-demo'))
 await new Promise(resolve=>finish=resolve)
 return apply({text:JSON.stringify({results:batchRequest.map(({id})=>({id,verdict:id===1?'unknown':'contradicted'})).reverse()})})
}
now+=5000
host.tickAudit(now)
assert.equal(count,0)
const reader=new AbortController()
rt.peer={signal:reader.signal,principal:{kind:'owner'}}
rt.p026Reader=reader.signal
rt.lastPanelPollAt=now
rt.panelVisible=true
host.gateOpen=()=>rt.panelVisible
s.preferences.semanticAudit=false
host.tickAudit(now)
assert.equal(count,0)
s.preferences.semanticAudit=true
host.budget=()=>({outputLimit:12345})
host.tickAudit(now)
assert.equal(count,0)
host.budget=()=>({outputLimit:null})
host.tickAudit(now)
assert.equal(count,1)
assert.equal(rt.scheduler.inFlight,false)
assert.equal(JSON.stringify(stored),original)
host.tickAudit(now)
assert.equal(count,1)
finish()
await new Promise(r=>setImmediate(r))
const report=rt.audit.queue.report(host.auditItems(rt))
assert.equal(report.checked,items.length)
assert.equal(report.findings[0].verdict,'unknown')
assert.equal(report.findings[1].verdict,'contradicted')
assert.equal(JSON.stringify(stored),original)
host.tickAudit(now+5000)
assert.equal(count,1)
assert.equal(parseAudit('{"results":[{"id":1,"verdict":"unknown"},{"id":1,"verdict":"supported"}]}',2),undefined)
assert.equal(parseAudit('oops',1),undefined)
const queue=new TurnAudit(turnId,1,'x')
const batch=Array.from({length:23},(_,seq)=>({text:'test',sources:[{seq,text:'note'}],refs:[{unitId:'u',seq}]}))
queue.add(batch);queue.add(batch)
for(const n of [10,10,3]){
 const part=queue.batch(batch)
 assert.equal(part.length,n)
 queue.settle(part,part.map(()=> 'supported'))
}
assert.equal(queue.batch(batch).length,0)
const previousNotes=notes.splice(0)
assert.deepEqual(host.auditItems(rt),[])
notes.push(...previousNotes)
const resetAudit=()=>{
 const q=new TurnAudit(turnId,rt.epoch,'demo')
 q.add(items)
 rt.audit={queue:q,ready:now,send:rt.audit.send}
 return q
}
const interrupted=resetAudit()
host.tickAudit(now)
const pending=host.auditRunning
assert(pending)
j.turnActive=true
host.tickAudit(now)
assert(pending.signal.aborted)
finish()
await new Promise(r=>setImmediate(r))
assert.equal(interrupted.report(items).checked,0)
assert.equal(JSON.stringify(stored),original)
j.turnActive=false
const broken=resetAudit()
host.execute=async()=>{throw Error('fixture offline')}
host.tickAudit(now)
await new Promise(r=>setImmediate(r))
assert.equal(broken.report(items).failed,items.length)
assert.equal(j.summaryError,undefined)
assert.equal(JSON.stringify(stored),original)
console.log('PASS preemption, invalidated source and transport failure')
console.log('PASS delayed batch, original storage, per-chat switch, budget, stale source, malformed, no duplicates')

const {auditPrompt,recordDispatch,recordTerminal,createLedger}=mod.exports
const ledger=createLedger()
const modelWire={provider:'test',model:'test',source:'follow',settingsKey:'qa',capabilities:{reasoning:false,supportsOutputCap:true},destination:'test',llm:{
 async *stream(options){
  yield {type:'text-delta',text:JSON.stringify({results:items.map((_,i)=>({id:i+1,verdict:'supported'}))})}
  yield {type:'finish',reason:{kind:'stop'}}
 }
}}
Object.assign(host,{authorizationKey:()=> 'qa',trustedSession:()=>true,writable:()=>true,
 routes:{state:()=>({paused:false}),reserve:()=>({}),finish:()=>{}},
 usageBook:{get:()=>ledger,dispatch:(root,meta)=>{recordDispatch(ledger,'ticket',meta);return 'ticket'},finish:(id,outcome,receipt)=>recordTerminal(ledger,id,outcome,receipt)},
 budget:()=>({outputLimit:null,spent:0,stopped:false})})
const before=rt.admission
const ok=await VoyagerHost.prototype.execute.call(host,rt,modelWire,auditPrompt(items),'semantic-audit',turnId,new AbortController().signal,false,r=>{
 assert.equal(parseAudit(r.text,items.length).length,items.length)
 return {status:'unchanged',structure:'valid',facts:'not-assessed'}
})
assert(ok)
assert.equal(rt.admission,before)
assert.equal(ledger.byKind['semantic-audit'].sent,1)
assert(!ledger.active)
assert(!ledger.stageThrough)
assert.equal(ledger.totals.useful,0)
console.log('PASS usage ledger, wire transport and summary watermark isolation')
