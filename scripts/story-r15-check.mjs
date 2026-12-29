import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
 export {buildFishbone,fishbonePathKind} from './src/core/fishbone.ts'
 export {storyPaths,storyMapGroups} from './src/client/storyMap.ts'
 export {JourneyBuilder} from './src/core/journey.ts'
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
const archive=host.storyArchive(rt,turnId)
const authorized=()=>({...frame(),archiveId:archive.id})
const initial=planStoryLive(authorized,nativeStoryBase(authorized(),0,s.preferences),100)
const first=proposed(initial,'图书馆位于校名石后方。',source(initial))
assert.equal(first.trace().modelLines,1)
first.registerOnHost(archive.life.signal,authorized)
const restored=()=>exportReviewedStory(s,frame().index,archive.life.signal,100,lookup)
const shown=()=>{const p=restored();return p?checkStoryDelivery(JSON.stringify(p),s,frame().index,100):[]}
assert.equal(shown().length,1)
const expired=JSON.stringify(restored())
peer.abort()
s.panelActive=false
assert.equal(shown().length,0)
s.publicGoalView.ownerEpoch='d'.repeat(32);s.publicGoalView.challenge='4'.repeat(32);s.readOnlyLaneTicket='9'.repeat(48)
rt.peer={signal:new AbortController().signal};rt.p026Reader=rt.peer.signal
s.panelActive=true
assert.equal(checkStoryDelivery(expired,s,frame().index,100).length,0)
assert.equal(shown().length,1)
s.preferences.paused=true;assert.equal(shown().length,0);s.preferences.paused=false
const third=unit(2)
third.tools=[];third.toolCallIds=[] // final message outside the tool group
notes.push({...notes[1],unitId:third.unitId,stepId:third.stepIds[0],text:'交互场景已生成，旋转操作检查正常。',seq:17,stepSeq:14,time:17})
turn.units.push(all[1],third);seq(18)
turn.stats={};turn.fileEditCounts={};turn.endRecorded=true;turn.endedAt=18;turn.endReason='completed';j.turnActive=false
turn.finalAnswer={seq:17,present:true,turnStatus:'completed'}
j.usage={failedCount:0}
assert.equal(shown().length,1,'live text disappeared on completion')
assert.equal(shown()[0].historyOnly,true)
const calls=[]
const noop=()=>{}
Object.assign(host,{now:()=>100,summaryAllowedIds:()=>({}),ctx:{get:()=>({stream:noop})},gateOpen:()=>true,choiceRoute:()=>undefined,
 forSession:()=>s.preferences,usageBook:{get:()=>({})},children:{covered:()=>false,rootOf:noop},destKey:noop,resolve:async()=>({}),
 runtimes:new Map([[sessionId,rt]]),storyGrants:new WeakMap([[rt,authorized]]),recordUsage:noop,noteError:(_,e)=>{throw e},
 execute:async(r,d,wire,kind,tid,signal,retry,apply)=>{
  assert.equal(wire.canDispatch(),true)
  assert.ok(wire.system.includes('本轮已经结束'))
  const rows=JSON.parse(wire.user).evidence.filter(r=>r.source==='reported')
  assert.ok(rows[2].finalReply)
  assert.equal(rows.length,3)
  const [a,b,c]=rows.map(r=>r.id)
  wire.onDispatched();calls.push(kind)
  const response=apply({text:JSON.stringify({lines:[
   {kind:'finding',text:'现场照片显示，校名石后面是图书馆。',refs:[a],role:'spine'},
   {kind:'purpose',text:'对照实景检查构图，方便后续调整场景。',refs:[a,b],role:'support',parentRef:a},
   {kind:'result',text:'已生成交互场景，旋转检查正常。',refs:[c],role:'spine'}
  ]})})
  assert.equal(response.status,'adopted')
 }})
await host.runSummary(rt,100)
assert.equal(calls.length,0,'old conversation must not auto-dispatch')
archive.observed=true
await host.runSummary(rt,100)
assert.deepEqual(calls,['closeout'],j.summaryError||rt.participationReason)
await host.runSummary(rt,100)
assert.equal(calls.length,1)
const lines=shown(),index=frame().index,reading=readStory(index,lines,{active:false,completed:true})
assert.ok(reading.live[0].closeout&&reading.live[0].kind==='result',JSON.stringify(lines))
const graph=(reading,factsOnly=false)=>{
 const stories=new Map([[1,{reading,index}]])
 return buildFishbone(j,{factsOnly,storyGroups:storyMapGroups(stories),storyPaths:storyPaths(stories)})
}
const nodes=graph(reading)
const child=nodes.find(n=>n.isBranch)
assert.equal(child?.attachTo,all[0].unitId,JSON.stringify(nodes.map(n=>[n.id,n.role,n.attachTo])))
assert.equal(fishbonePathKind(child),'branch')
assert.equal(graph(reading,true).some(n=>n.isBranch),false)
const invalid=readStory(index,lines.map(l=>({...l,path:{role:'support',parentSeq:500}})),{active:false,completed:true})
assert.equal(graph(invalid).some(n=>n.isBranch),false)
console.log('PASS closeout, old ticket refused, renewed read, prior steps, no repeat charge, branch',nodes.map(n=>n.role))
s.summaryProvenanceDestination='other';assert.equal(shown().length,0)
s.summaryProvenanceDestination='fixture';assert.ok(shown().length)
host.storyArchive(rt,'other-turn');assert.equal(shown().length,0)
console.log('PASS route mismatch and turn isolation')

// Native DSH event order, with no tool calls and a linked final answer.
for(const historical of [false,true]){
 const b=new mod.exports.JourneyBuilder(sessionId,1)
 if(historical)b.beginHistoricalReplay()
 const text='已做好示例网页。打开 [index.html](<D:/privatefolder/work/index.html>) 即可使用。\n\n已检查移动端布局。'
 const data=[
  ['turn/start',{turn:1}],
  ['user/message',{role:'user',source:{kind:'user'},id:'demo-user',content:[{type:'text',text:'制作示例网页。'}]}],
  ['step/start',{turn:1,step:1}],
  ['assistant/message',{turn:1,step:1,message:{role:'assistant',id:'demo-response',source:{kind:'model'},content:[{type:'text',text}]}}],
  ['step/end',{turn:1,step:1}],
  ['turn/end',{turn:1,reason:{kind:'completed'}}]
 ]
 for(const [i,[type,item]] of data.entries())b.apply({type,time:i+2,seq:i+1,data:item,...(type.endsWith('/message')?{surfaceOp:'append'}:{})},i+2)
 if(historical)b.finishHistoricalReplay()
 const state=b.snapshot(100),t=state.turns.at(-1)
 assert.ok(t.endRecorded&&!state.turnActive)
 const snap={...s,journey:state,publicGoalView:{...s.publicGoalView,latestSeq:state.latestSeq}}
 const closeFrame=()=>({snapshot:snap,index:indexStory(state,t.turnId,{evidence:snapshotStoryEvidence(state)}),generationNotes:id=>b.storyNotesForUnit(id)})
 const base=nativeStoryBase(closeFrame(),0,s.preferences,true)
 assert.ok(base,'no closeout for public answer')
 const draft=planStoryLive(closeFrame,base,100)
 assert.ok(draft?.request.user.includes('index.html')&&!draft.request.user.includes('privatefolder'),draft?.request.user)
 assert.ok(JSON.parse(draft.request.user).evidence.some(e=>e.finalReply))
 const check=proposed(draft,'示例网页可直接打开，移动端布局也做了检查。',source(draft),'result')
 assert.equal(check.trace().modelLines,1,JSON.stringify(check.trace()))
 t.endReason='aborted'
 assert.equal(nativeStoryBase(closeFrame(),0,s.preferences,true),undefined)
 console.log('PASS native reply and redacted link, no tool, historical replay:',historical)
}
