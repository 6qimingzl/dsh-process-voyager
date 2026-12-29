import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {interpretationControlState} from './src/client/interpretationControls.ts'
 export {maskLegacyCommandField} from './src/host/commandRead.ts'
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
 `,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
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




const {VoyagerHost,ConversationPreferences,DEFAULT_PREFERENCES,classifyTool,publicIntent}=mod.exports
const {mkdtempSync}=await import('node:fs')
const disk=mkdtempSync('./.r14-test-'),scopeKey='c'.repeat(64)
const scopes=new ConversationPreferences(disk,scopeKey)
const legacy={...DEFAULT_PREFERENCES,firstRunNoticeAck:true,aiParticipation:'full',summaryModel:{mode:'follow'},paused:false,factsOnly:false}
const host=Object.create(VoyagerHost.prototype)
const peerA={principal:{kind:'owner'},signal:new AbortController().signal}
const runtime=id=>({sessionId:id,builder:{modelInfo:{provider:'demo',model:'one'},state:{}},hydrated:true})
const a=runtime('chat-A'),b=runtime('chat-B')
Object.assign(host,{scopes,paidPrefs:{load:()=>({})},store:{preferences:legacy},currentScope:()=>true,writable:()=>true,trustedSession:()=>true,
  now:()=>10,usageBook:{get:()=>({})},profileKey:'demo',fullConfirmations:new Map(),children:{unverifiedDelegated:()=>false,rootOf:()=>undefined},budget:()=>({outputLimit:200,spent:0,stopped:false}),runtimes:new Map([[a.sessionId,a],[b.sessionId,b]])})
const patch={aiParticipation:'full'}
function ask(){
 const expected={aiParticipation:scopes.detail(legacy,a.sessionId).expected.aiParticipation}
 const p=host.prepareFullConfirmation(peerA,a.sessionId,patch,expected,false)
 const consume=key=>host.consumeFullConfirmation(peerA,a.sessionId,patch,expected,false,true,key)
 const apply=key=>{const proof=consume(key);scopes.setSession(legacy,a.sessionId,patch,20,false,expected,true,proof.witness,proof.routes,proof.remember)}
 return {...p,apply,consume}
}
assert.equal(host.fullRoutePermitted(b),false)
const ctrl=mod.exports.interpretationControlState({...s,hasAiConfig:true,modelStatus:{ok:false,state:'selected'}})
assert.equal(ctrl.needsSettings,false)
assert.equal(ctrl.status,'auto')
assert.equal(mod.exports.interpretationControlState({...s,hasAiConfig:true,modelStatus:{ok:false,state:'unavailable'}}).settingsPage,'verification')
const single=ask()
assert.ok(single.rememberScope)
single.apply(single.confirmationScope)
assert.throws(()=>single.apply(single.rememberScope))
assert.equal(host.fullRoutePermitted(a),true)
assert.equal(host.fullRoutePermitted(b),false)
const stale=ask()
a.builder.modelInfo.model='two'
assert.throws(()=>stale.apply(stale.rememberScope))
a.builder.modelInfo.model='one'
const both=ask()
both.apply(both.rememberScope)
assert.throws(()=>both.apply(both.confirmationScope))
assert.equal(host.fullRoutePermitted(a),true)
assert.equal(host.fullRoutePermitted(b),true)
const reopened=new ConversationPreferences(disk,scopeKey)
assert.ok(reopened.fullRouteApprovals(legacy,'brand-new').includes(host.fullRouteFingerprint(legacy,b)))
assert.equal(host.canRememberRoute(b,legacy),false)
assert.equal(host.permitCurrent(b,{capabilities:{}},legacy.summaryModel),true)
assert.equal(scopes.view(legacy,a.sessionId).overrides.aiParticipation,undefined)
b.builder.modelInfo.provider='another'
assert.equal(host.fullRoutePermitted(b),false)
b.builder.modelInfo.provider='demo'
b.builder.modelInfo.model='two'
assert.equal(host.fullRoutePermitted(b),false)
scopes.setDefaults(legacy,{firstRunNoticeAck:false},30)
assert.equal(scopes.fullRouteApprovals(legacy).length,0)
assert.equal(reopened.fullRouteApprovals(legacy,'brand-new').length,0)
console.log("PASS scope, consent alternatives, inheritance, route change, revocation")
const c=all[0].tools[0]
const args={command:'node local_private_example.js',description:'Compare print preview with the original layout'}
Object.assign(c,classifyTool('pwsh',args),{toolName:'pwsh'})
delete c.endedAt;delete c.resultSeq
assert.equal(publicIntent(c),args.description)
assert.equal(publicIntent(classifyTool('pwsh',{command:args.command})),undefined)
assert.equal(publicIntent(classifyTool('pwsh',{...args,description:args.command})),undefined)
assert.equal(publicIntent(classifyTool('pwsh',{...args,description:'open D:/personal/secret'})),undefined)
const d=request(all[0])
assert.ok(d&&!d.request.user.includes('local_private_example'))
const row=JSON.parse(d.request.user).evidence.find(e=>e.content.intent===args.description)
assert.ok(row)
const line='对比打印预览和原版，检查排版差异。'
Object.assign(c,{endedAt:4,resultSeq:4})
const r=proposed(d,line,[row.id],'purpose')
assert.equal(r.trace().modelLines,1,JSON.stringify(r.trace()))
r.registerOnHost(peer.signal,()=>({generationNotes:lookup,wholeGoal:goal}))
assert.equal(currentLines()[0]?.text,line)
const payload=JSON.stringify({...s,reviewedStoryDelivery:packet()},mod.exports.maskLegacyCommandField)
assert.ok(!payload.includes(args.command)&&!payload.includes(args.description))
const wire=JSON.parse(payload)
assert.equal(checkStoryDelivery(JSON.stringify(wire.reviewedStoryDelivery),wire,frame().index,100)[0]?.text,line)
wire.journey.turns[0].units[0].tools[0].publicIntent=false
assert.equal(checkStoryDelivery(JSON.stringify(wire.reviewedStoryDelivery),wire,frame().index,100).length,0)
c.targetSummary='Another action'
assert.equal(currentLines().length,0)
console.log("PASS intent, delayed receipt, display, changed source and raw command exclusion")
