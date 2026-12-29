import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
 export {buildFishbone,fishbonePathKind} from './src/core/fishbone.ts'
 export {storyPaths,storyMapGroups} from './src/client/storyMap.ts'
 export {commandLabel} from './src/core/facts.ts'
 export {operationRecordIndex,operationStateLabel} from './src/core/story/operationRecords.ts'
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






const {classifyTool,commandLabel,operationRecordIndex,operationStateLabel,JourneyBuilder,storyPaths,storyMapGroups,buildFishbone}=mod.exports
const known=new Set(['compare.mjs','preview.mjs'])
assert.equal(commandLabel('node compare.mjs --input private.txt','pwsh',known),'pwsh node compare.mjs …')
assert.equal(commandLabel('node preview.mjs','pwsh',known),'pwsh node preview.mjs')
assert.equal(commandLabel('import math;print(123)','pwsh',known),'pwsh import …')
assert.equal(commandLabel('node confidential.mjs --input foo','pwsh',known),'pwsh node …')
assert.equal(commandLabel('Get-ChildItem D:/folder','pwsh',known),'pwsh Get-ChildItem …')
const b=new JourneyBuilder(sessionId,1)
const events=[
 ['turn/start',{turn:1}],
 ['user/message',{role:'user',source:{kind:'user'},id:'demo-user',content:[{type:'text',text:'验证报告的打印和预览。'}]}],
 ['step/start',{turn:1,step:1}],
 ['tool/call',{turn:1,step:1,callId:'script-write',name:'write',arguments:JSON.stringify({file_path:'preview.mjs',content:'example'})}],
 ['tool/call',{turn:1,step:1,callId:'script-run',name:'pwsh',arguments:JSON.stringify({command:'node preview.mjs --id PRIVATE_VALUE'})}],
]
for(const [i,[type,data]] of events.entries())b.apply({type,time:i+2,seq:i+1,data,...(type==='user/message'?{surfaceOp:'append'}:{})},i+2)
const snapshot=b.snapshot(20)
const visible=JSON.parse(JSON.stringify(snapshot,mod.exports.maskLegacyCommandField))
assert.ok(!JSON.stringify(visible).includes('PRIVATE_VALUE'))
const native=visible.turns[0]
const records=operationRecordIndex(native,indexStory(visible,native.turnId))
assert.equal(records.byCall.get('script-run')?.heading,'pwsh node preview.mjs …')
console.log('PASS native command title, separate script names, no private arguments')
turn.units.push(all[1]);seq(11)
all[0].hasUserWait=true
const selected=request(all[1])
const materials=JSON.parse(selected.request.user).evidence
assert.equal(materials.filter(x=>x.source==='reported').length,2)
assert.ok(materials.every(x=>!['pending','unknown','returned-unknown'].includes(x.content?.outcome)))
const [one,two]=source(selected)
const result=selected.review(JSON.stringify({lines:[
 {kind:'finding',title:'确认建筑位置',text:'校名石后面是图书馆。',role:'spine',refs:[one]},
 {kind:'purpose',title:'核对构图',text:'把实景构图用于入口模型。',role:'support',parentStage:materials.find(r=>r.id===one).stage,refs:[two]}
]}),100)
assert.equal(result.trace().modelLines,2,JSON.stringify(result.trace()))
result.registerOnHost(peer.signal)
const before=currentLines()
assert.equal(before.length,2)
const branch=before.find(x=>x.path?.role==='support')
assert.equal(branch?.path.parentUnit,all[0].unitId)
assert.equal(branch?.sourceRefs.length,1)
assert.equal(branch?.heading,'核对构图')
const ix=frame().index
const reading=readStory(ix,before,{active:true})
const m=new Map([[1,{reading,index:ix}]])
assert.equal(storyPaths(m).get(turnId).get(all[1].unitId).role,'support')
s.journey.pendingConfirmation={kind:'approval',since:100}
assert.deepEqual(currentLines(),before)
assert.equal(selected.canSend(100),false)
assert.equal(request(all[1]),undefined)
s.preferences.factsOnly=true;assert.equal(currentLines().length,0)
s.preferences.factsOnly=false;delete s.journey.pendingConfirmation
assert.deepEqual(currentLines(),before)
all[0].tools[0].parentSessionId='another-session'
assert.equal(source(request(all[1])).length,1)
console.log('PASS prior progress across approval, independent branch attachment, retained reading, blocked dispatch, privacy and separate sessions')
