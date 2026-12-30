import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
 export {buildFishbone,fishbonePathKind} from './src/core/fishbone.ts'
 export {storyPaths,storyMapGroups} from './src/client/storyMap.ts'
 export {JourneyBuilder} from './src/core/journey.ts'
 export {PluginStorage} from './src/host/storage.ts'
 export {operationRecordIndex,projectStoryOperations} from './src/core/story/operationRecords.ts'
 export {rememberReading,retainedReadings,readingReplay,mergeReadingArchive} from './src/host/readingCache.ts'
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






import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const {PluginStorage,rememberReading,retainedReadings,readingReplay,operationRecordIndex,projectStoryOperations,JourneyBuilder,VoyagerHost}=mod.exports
const dir=fs.mkdtempSync(path.join(process.cwd(),'.story-r17-'))
const profile=path.join(dir,'profile')
fs.writeFileSync(path.join(dir,'state.json'),'{}')
function open(){
 const cache=new PluginStorage(dir,{deferLoad:true})
 cache.bindProfile(profile,()=>true,()=>{})
 return cache
}
const db=open()
assert.equal(db.preferences.cacheRetention,'follow_session')
function replay(cache,rewrite=false,extra=false){
 const b=new JourneyBuilder(sessionId,1),reader=readingReplay(cache,sessionId)
 const text=rewrite?'检查尚未开始。':'演示网页已经生成。已检查移动端布局。'
 const events=[
  ['turn/start',{turn:1}],
  ['user/message',{role:'user',source:{kind:'user'},id:'demo-user',content:[{type:'text',text:'制作示例网页。'}]}],
  ['step/start',{turn:1,step:1}],
  ['assistant/message',{turn:1,step:1,message:{role:'assistant',id:'demo-response',source:{kind:'model'},content:[{type:'text',text}]}}],
  ['step/end',{turn:1,step:1}],
  ['turn/end',{turn:1,reason:{kind:'completed'}}]
 ]
 if(extra)events.push(['turn/start',{turn:2}],['user/message',{role:'user',id:'second',source:{kind:'user'},content:[{type:'text',text:'调整颜色。'}]}])
 if(cache)b.beginHistoricalReplay()
 for(const [i,[type,data]] of events.entries()){
   b.apply({type,time:i+2,seq:i+1,data,...(type.endsWith('/message')?{surfaceOp:'append'}:{})},i+2)
   reader.capture(i+1,()=>b.legacyReadingWitness(),()=>b.readingWitness())
 }
 if(cache)b.finishHistoricalReplay()
 const state=b.snapshot(100)
 return {b,state,rows:reader.restore(state)}
}
const {b,state}=replay()
const turn1=state.turns[0]
const snap={...s,journey:state,publicGoalView:{...s.publicGoalView,latestSeq:state.latestSeq}}
const host=Object.create(VoyagerHost.prototype),signal=new AbortController().signal
const rt={sessionId,builder:b,epoch:1,peer:{signal},p026Reader:signal}
const arch=host.storyArchive(rt,turn1.turnId)
const f=()=>({snapshot:snap,index:indexStory(state,turn1.turnId,{evidence:snapshotStoryEvidence(state)}),generationNotes:id=>b.storyNotesForUnit(id),archiveId:arch.id})
const story=planStoryLive(f,nativeStoryBase(f(),0,s.preferences,true),100)
const response={lines:[{kind:'result',role:'spine',refs:source(story),title:'完成网页',text:'网页已生成，并检查了移动端布局。'}]}
Object.assign(host,{store:db,storyGrants:new WeakMap([[rt,f]]),now:()=>100,recordUsage:()=>{},readingRoute:()=>'demo',noteError:(_,err)=>{throw err},
 execute:async(r,d,wire,k,tid,sig,retry,apply)=>{const v=apply({text:JSON.stringify(response)});assert.equal(v.status,'adopted')}})
await host.sendStoryReading(rt,{},story,1,signal,new AbortController(),turn1.turnId,'closeout',{},'demo',()=>{},()=>{})
const location=path.join(profile,'journey-state-112.json')
assert(fs.existsSync(location),'committed text must be durable before debounce or disposal')
assert.equal(JSON.parse(fs.readFileSync(location,'utf8')).readingArchive.sessions[sessionId][0].lines.length,1)
const mem=db.get(sessionId)
assert.equal(mem.readings[0].lines[0].text,response.lines[0].text)
db.put(sessionId,state)
db.dispose()
const disk=fs.readFileSync(path.join(profile,'journey-state-112.json'),'utf8')
assert(!disk.includes('demo-response')&&!disk.includes(snap.readOnlyLaneTicket)&&!disk.includes('sourceNotes'))
const upgrade=JSON.parse(disk)
const archived=upgrade.readingArchive.sessions[sessionId]
assert.equal(archived.length,1)
assert(archived[0].anchor.startsWith('story-events-v1:'))
upgrade.sessions[sessionId].schemaVersion=999
upgrade.sessions[sessionId].turns=null
upgrade.sessions[sessionId].promptVersion='old-prompt'
fs.writeFileSync(location,JSON.stringify(upgrade))
const recovered=open().get(sessionId)
assert.equal(replay(recovered).rows[0].lines[0].text,response.lines[0].text)
assert.equal(replay(recovered,true).rows.length,0)
const old=JSON.parse(disk)
old.sessions[sessionId].readings=[{...archived[0],anchor:b.legacyReadingWitness()}]
delete old.readingArchive
fs.writeFileSync(location,JSON.stringify(old))
assert.equal(replay(open().get(sessionId)).rows[0].anchor,b.readingWitness())
fs.writeFileSync(location,disk)
console.log('PASS immediate save, older inline reading, rebuildable cache schema/prompt change and source rewrite')
{
 const view=Object.create(VoyagerHost.prototype),access=new AbortController()
 const reader={sessionId,hydrated:true,panelVisible:true,lastPanelPollAt:100,peer:{principal:{kind:'owner'},signal:access.signal}}
 const prefs={firstRunNoticeAck:true,aiParticipation:'full'}
 Object.assign(view,{forSession:()=>prefs,writable:()=>true,rootId:()=>sessionId,fullRoutePermitted:()=>false})
 assert.equal(view.readingAllowed(reader,100),true)
 assert.equal(view.gateOpen(reader,100),false)
 for(const block of [{factsOnly:true},{paused:true},{firstRunNoticeAck:false},{aiParticipation:'local-only'}]){
  view.forSession=()=>({...prefs,...block})
  assert.equal(view.readingAllowed(reader,100),false)
 }
 view.forSession=()=>prefs
 access.abort()
 assert.equal(view.readingAllowed(reader,100),false)
 assert.equal(replay({sessionId,readings:[null,{},...archived]}).rows.length,1)
 for(const broken of ['{"version":',JSON.stringify({...upgrade,readingArchive:{version:99}})]){
  fs.writeFileSync(location,broken)
  const bad=open()
  assert.equal(bad.cacheIssue,'read')
  bad.setPreferences({...db.preferences,cacheRetention:'follow_session'})
  bad.put(sessionId,state);bad.dispose()
  assert.equal(fs.readFileSync(location,'utf8'),broken)
 }
 fs.writeFileSync(location,disk)
 const retry=open(),rename=fs.renameSync
 try{
  fs.renameSync=()=>{throw Error('interrupted')}
  retry.clearSessionIds([sessionId])
  assert.equal(retry.cacheIssue,'write')
  assert.equal(fs.readFileSync(location,'utf8'),disk)
  assert.equal(fs.readdirSync(profile).some(x=>x.endsWith('.tmp')),false)
 }finally{fs.renameSync=rename}
 retry.flush()
 assert.equal(retry.cacheIssue,undefined)
 assert.equal(open().get(sessionId),undefined)
 retry.dispose()
 fs.writeFileSync(location,disk)
 console.log('PASS read grant independent of generation, revocation, damaged file, interrupted commit and clear retry')
}
const overflow=open()
const beforeOverflow=overflow.get(sessionId)
overflow.put(sessionId,state,[{...beforeOverflow.readings[0],lines:[{...beforeOverflow.readings[0].lines[0],text:'文'.repeat(23*1024*1024)}]}])
overflow.dispose()
assert.equal(overflow.degraded,true)
assert.match(overflow.lastError,/64 MiB/)
const restarted=open()
assert.deepEqual(restarted.get(sessionId).readings,beforeOverflow.readings)
console.log('PASS oversized update preserved previous readable snapshot')
const cache=restarted.get(sessionId)
const later=replay(cache,false,true)
const incomplete=mod.exports.mergeReadingArchive(archived,[])
assert.deepEqual(incomplete,archived)
const replacement=mod.exports.mergeReadingArchive(archived,later.rows)
assert.equal(replacement.length,1)
assert.equal(replacement[0].anchor,archived[0].anchor)
assert.equal(later.rows.length,1)
const saved=retainedReadings({...cache,readings:later.rows},later.state)
assert.equal(saved[0].turnId,turn1.turnId)
assert.equal(saved[0].lines[0].text,response.lines[0].text)
assert.equal(retainedReadings({...cache,sessionId:'other'},later.state),undefined)
{
const source=later.rows[0],original=source.lines[0]
const alternate={...source,route:'other',lines:[{...original,text:'新版本'},{...original,text:'补充说明'}]}
const priorRoute={...source,lines:[original,{...original,kind:'finding',text:'早期发现'}]}
const combined=retainedReadings({sessionId,readings:[priorRoute,alternate]},later.state)
assert.equal(combined.length,1)
assert.deepEqual(combined[0].lines.map(l=>l.text),['新版本','补充说明','早期发现'])
assert.equal(combined[0].lines.at(-1).historyOnly,true)
assert.equal(retainedReadings({sessionId,readings:[{...source,goalSeq:-1}]},later.state).length,0)
assert.equal(retainedReadings({sessionId,readings:[{...source,through:later.state.latestSeq+1}]},later.state).length,0)
console.log('PASS cross-model history, same-source replacement and turn boundaries')
}
assert.equal(replay(cache,true).rows.length,0)
assert.equal(readingReplay(cache,'another').restore(state).length,0)
restarted.setPreferences({...db.preferences,cacheRetention:'memory_only'})
restarted.dispose()
const after=open()
assert.equal(after.preferences.cacheRetention,'memory_only')
assert.equal(after.get(sessionId),undefined)
after.setPreferences({...db.preferences,cacheRetention:'follow_session'})
after.put(sessionId,state,mem.readings);after.clearSessionIds(new Set([sessionId]));after.dispose()
assert.equal(open().get(sessionId),undefined)
console.log('PASS adoption, flush, restart, older turn, rewrite, different model, memory only and clear')
const u=unit(0)
u.seqRange=[2,19];u.tools=[];u.toolCallIds=[]
for(const [i,file] of ['a/main.ts','a/main.ts','a/main.ts','b/main.ts','a/main.ts'].entries()){
 const c={...mod.exports.classifyTool('read',{path:file,offset:i*20}),unitId:u.unitId,sessionId,turnId,stepId:u.stepIds[0],seq:i+3,startedAt:3+i,toolCallId:'read-'+i,toolName:'read'}
 mod.exports.attachToolRecoveryIdentity(c,{path:file,offset:i*20})
 u.tools.push(c);u.toolCallIds.push(c.toolCallId)
}
const tr={...turn,units:[u]},history={...j,turns:[tr],latestSeq:20}
const ix=indexStory(history,turnId),r=operationRecordIndex(tr,ix)
const folded=projectStoryOperations(ix,[u.unitId],r,{raw:true})
assert.deepEqual(folded.map(x=>x.members.length),[3,1,1])
assert.deepEqual(folded.flatMap(x=>x.members.map(m=>m.call.callId)),u.toolCallIds)
console.log('PASS three different slices in one step, separate folders, all addresses')
