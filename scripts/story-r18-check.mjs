import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
 export {buildFishbone,fishbonePathKind} from './src/core/fishbone.ts'
 export {storyPaths,storyMapGroups} from './src/client/storyMap.ts'
 export {JourneyBuilder} from './src/core/journey.ts'
 export {checkedPreferencePatch} from './src/host/sessionPreferences.ts'
 export {displayLevels} from './src/core/displayLevels.ts'
 export {PluginStorage} from './src/host/storage.ts'
 export {operationRecordIndex,projectStoryOperations} from './src/core/story/operationRecords.ts'
 export {rememberReading,retainedReadings,readingReplay} from './src/host/readingCache.ts'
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







const {VoyagerHost,checkedPreferencePatch,displayLevels}=mod.exports
assert.deepEqual(displayLevels,['high','medium','low'])
for(const scope of ['profile','session']){
 assert.deepEqual({...checkedPreferencePatch({liveSummaryLevel:'extreme',fishboneSummaryLevel:'low'},scope)},{liveSummaryLevel:'high',fishboneSummaryLevel:'low'})
}
const host=Object.create(VoyagerHost.prototype)
const rt={sessionId,builder:{state:j,snapshot:()=>j,modelInfo:{},historicalReadOnlyThrough:0,storyNotesForUnit:lookup},epoch:1,peer:{signal:peer.signal},p026Reader:peer.signal,summaryBaseSeq:0,scheduler:{clearPending(){},begin(){},finish(){}}}
const sent=[]
Object.assign(host,{gateOpen:()=>true,choiceRoute:()=>null,ctx:{get:()=>({stream(){}})},forSession:()=>s.preferences,rootId:()=>sessionId,legacy:()=>false,usageBook:{get:()=>({})},children:{covered:()=>false},resolve:async()=>({}),storyGrants:new WeakMap([[rt,frame]]),now:()=>100,recordUsage:()=>{},noteError:(_,err)=>{throw err},runtimes:new Map([[sessionId,rt]]),
 execute:async(r,d,wire,k,tid,sig,retry,apply)=>{
   assert(wire.canDispatch());wire.onDispatched()
   sent.push(JSON.parse(wire.user).evidence)
   if(sent.length===1){rt.abort.abort(new Error('panel-left'));throw new Error('panel-left')}
   apply({text:JSON.stringify({lines:[]})})
 }})
await host.runSummary(rt,100)
assert.equal(sent.length,1)
assert.equal(rt.storyArchive.pendingFrom,0)
await host.runSummary(rt,100)
assert.equal(sent.length,1,'no purchase for the interrupted interval alone')
turn.units.push(all[1]);seq(11)
await host.runSummary(rt,100)
assert.equal(sent.length,2)
assert.deepEqual(sent[1].filter(e=>e.source==='reported'&&e.period==='current').map(e=>e.content),texts)
assert.equal(rt.storyArchive.pendingFrom,undefined)
assert.equal(host.storyArchive(rt,'other-turn').pendingFrom,undefined)
console.log('PASS three display levels, interrupted stage rejoins new work, no duplicate dispatch')
