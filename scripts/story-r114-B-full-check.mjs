import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {planStoryLive} from './src/host/storyLive.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {readStory} from './src/core/story/reading.ts'
 export {exportReviewedStory,checkStoryDelivery} from './src/core/story/authorDelivery.ts'
 export {attachToolRecoveryIdentity} from './src/core/facts.ts'
 export {factScopeForUnit} from './src/core/summarizer/textQuality.ts'
 `,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {planStoryLive,indexStory,readStory,exportReviewedStory,checkStoryDelivery,snapshotStoryEvidence,factScopeForUnit}=mod.exports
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

turn.units.push(all[1]);seq(11)
const full=request(all[1]),refs=source(full)
assert.equal(refs.length,2)
const paraphrase='网页会沿用校名石在前、图书馆在后的布局。'
const free=proposed(full,paraphrase,refs)
assert.equal(free.trace().modelProposals,1,JSON.stringify(free.trace()))
free.registerOnHost(peer.signal)
const ls=currentLines(),report=notes[1],actual=ls.find(l=>l.text===paraphrase)
assert.equal(actual.interpretation,'model-proposal')
assert.deepEqual(actual.sourceNotes.map(n=>n.text),texts)
const reportLine={kind:'context',text:report.text,origin:'reported',seq:report.seq,unitIds:[],turnSource:{turnId,turnIndex:1,goalSeq:1,eventSeq:report.seq,kind:'progress'}}
const goalLine={kind:'purpose',text:goal,origin:'reported',seq:1,unitIds:[],turnSource:{turnId,turnIndex:1,goalSeq:1,eventSeq:1,kind:'goal'}}
const r=readStory(frame().index,[...ls,reportLine,goalLine],{active:true,after:5,through:11})
assert.equal(r.live[0].text,paraphrase)
assert.ok(r.live.some(l=>l.origin==='reported'&&l.text===report.text))
assert.ok(r.changes.some(l=>l.text===paraphrase))
assert.equal(r.outcome.length,0)
for(const [kind,claim] of [['finding','校门网页已经制作完成。'],['result','网页已经制作完成并交付。'],['finding','用户已批准覆盖文件。'],['finding','新报价为 999 元。']]){
  const result=proposed(full,claim,refs,kind)
  assert.equal(result.trace().adopted,0,JSON.stringify({claim,trace:result.trace()}))
}
const older=proposed(full,'所查资料展示了校门附近的建筑关系。',[refs[0]],'finding')
assert.equal(older.trace().modelProposals,1)
assert.equal(older.project(s,frame().index,100)[0].historyOnly,true)
const bad=proposed(full,paraphrase,[999])
assert.equal(bad.trace().adopted,0)
const noNotes=()=>({...frame(),generationNotes:()=>[]}),toolDraft=request(all[1],noNotes)
const toolOnly=proposed(toolDraft,'先核对素材，便于把实景特点带入3D页面。',source(toolDraft,'receipt'),'purpose')
assert.equal(toolOnly.trace().modelProposals,1,JSON.stringify(toolOnly.trace()))
const falseResult=proposed(toolDraft,'网页已制作完成。',source(toolDraft,'receipt'),'result')
assert.equal(falseResult.trace().adopted,0)
s.preferences.paused=true
assert.equal(currentLines().length,0)
s.preferences.paused=false
peer.abort();assert.equal(packet(),undefined)
s.preferences.aiParticipation='smart'
const conservative=planStoryLive(frame,{shouldSend:true,generationLength:'balanced',phase:'live',targetUnitIds:all.map(u=>u.unitId),evidence:Object.fromEntries(all.map(u=>[u.unitId,factScopeForUnit(u)])),outputBudget:{fixedJsonTokens:80,visibleTargetTokens:120,targetCount:2}},100)
assert.ok(conservative)
assert.equal(proposed(conservative,paraphrase,source(conservative)).trace().adopted,0)
console.log(JSON.stringify({fixture:'anonymous public material and actual local review/owner GET projection; no external provider',paraphrase,display:'model proposal plus separately matched source notes',sourceNotes:actual.sourceNotes.length,unsupportedCompletionApprovalAndInventedAmount:'rejected',oldReference:'history only',toolsOnly:'purpose interpretation, not an outcome',smart:'conservative',privacy:'pause and owner abort remove content'},null,2))
