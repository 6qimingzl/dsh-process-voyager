import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {JourneyBuilder} from './src/core/journey.ts'
 export {planStoryLive,nativeStoryBase} from './src/host/storyLive.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {relatedSteps,fullLead,readStory} from './src/core/story/reading.ts'
 `,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {planStoryLive,nativeStoryBase,indexStory,snapshotStoryEvidence}=mod.exports

const b=new mod.exports.JourneyBuilder('demo-session',1000)
const ev=(seq,type,data)=>b.apply({type,seq,time:1000+seq,data,...(['user/message','assistant/message','tool/result'].includes(type)?{surfaceOp:'append'}:{})},1000+seq)
const goal=text=>({role:'user',id:'demo-user',source:{kind:'user'},content:[{type:'text',text}]})
ev(1,'turn/start',{turn:1})
ev(2,'step/start',{turn:1,step:1})
ev(3,'system/message',{})
ev(4,'user/message',goal('新建一个计算器网页。'))
const tool=(seq,id)=>ev(seq,'tool/call',{turn:1,step:1,callId:id,name:'pwsh',arguments:JSON.stringify({command:'Get-Location',description:'Check workspace'})})
const prefs={aiParticipation:'full',firstRunNoticeAck:true,paused:false,factsOnly:false,generationLength:'detailed'}
function frame(){
 const j=b.snapshot(1100),t=j.turns.at(-1)
 return {snapshot:{journey:j,preferences:prefs},index:indexStory(j,t.turnId,{evidence:snapshotStoryEvidence(j)}),taskScope:()=> 'task',generationNotes:id=>b.storyNotesForUnit(id)}
}
const draft=after=>{const base=nativeStoryBase(frame(),after,prefs);return base&&planStoryLive(frame,base,1100)}
const command=(seq,callId,description,step=1)=>ev(seq,'tool/call',{turn:1,step,callId,name:'pwsh',
 arguments:JSON.stringify({command:'node hidden_private_script.js',description})})
const done=(seq,callId,step=1)=>ev(seq,'tool/result',{turn:1,step,message:{role:'tool',id:'r'+seq,
 toolCallId:callId,source:{kind:'tool',callId},isError:false,content:[{type:'text',text:'private output'}]}})
command(5,'first-private-id','Check keyboard input')
command(6,'second-private-id','Check display layout')
done(7,'second-private-id')
done(8,'first-private-id')
const d=draft(6)
assert.ok(d)
assert.doesNotMatch(d.request.user,/private|hidden/)
const rows=JSON.parse(d.request.user).evidence
assert.equal(rows.length,2)
assert.deepEqual(rows.map(x=>x.content.intent),['Check display layout','Check keyboard input'])
assert(rows.every(x=>x.period==='current'))
const result=d.review(JSON.stringify({lines:rows.map((r,i)=>({kind:'purpose',role:'spine',
 title:['检查布局','检查键盘'][i],text:['检查页面是否能完整显示。','核对键盘输入方式。'][i],refs:[r.id]}))}),1100)
assert.equal(result.trace().modelLines,2,JSON.stringify(result.trace()))
const src=result.forStorage(1100).lines
assert.deepEqual(src.map(l=>l.sourceRefs.map(x=>x.seq)),[[6,7],[5,8]])
const steps=mod.exports.relatedSteps
// Bind a branch to the work it supports, without adding its parent to the citations.
ev(9,'step/end',{turn:1,step:1})
ev(10,'step/start',{turn:1,step:2})
command(11,'third-private-id','Check input navigation',2)
done(12,'third-private-id',2)
const next=draft(8),all=JSON.parse(next.request.user).evidence
const item={kind:'purpose',role:'support',text:'核对输入时的焦点移动。',parentRef:1,refs:[all.at(-1).id]}
const branch=next.review(JSON.stringify({lines:[item]}),1100).forStorage(1100).lines[0]
assert.deepEqual(branch.sourceRefs.map(r=>r.seq),[11,12])
if(all[0].stage!==all.at(-1).stage)assert.deepEqual(branch.path,{role:'support',parentUnit:src[0].unitIds[0]})
else assert.deepEqual(branch.path,{role:'support'})

assert.deepEqual(steps([...src,{...src[1],heading:'另一版标题'}],src[1]),[src[0]])
assert.equal(d.review(JSON.stringify({lines:[{kind:'purpose',text:'检查布局。',refs:[3]}]}),1100).trace().adopted,0)
console.log('PASS paired out-of-order results, source expansion, citation bounds, independent steps')

const sameReport={...src[1],path:{role:'support',parentUnit:'before'},heading:'核对金额舍入',text:'汇总和明细采用不同的舍入顺序。'}
const status={...src[1],path:{role:'spine'},heading:'暂缓发布',text:'离线样例通过，浏览器尚未验证。'}
assert.deepEqual(steps([sameReport,status],status),[sameReport])
assert.equal(mod.exports.fullLead([sameReport,status]),status)
assert.equal(mod.exports.fullLead([{...status,historyOnly:true},sameReport]),sameReport)
console.log('PASS shared evidence is not a step identity, historical and current readings remain separate')

// An assistant append can introduce several calls before the phase split.
function replayBatch(ids,first){
 const builder=new mod.exports.JourneyBuilder('demo-batch',1000)
 const events=[
  ['turn/start',{turn:1}],['user/message',goal('检查布局并修改样式。')],
  ['step/start',{turn:1,step:1}],
  ['tool/call',{turn:1,step:1,name:'read',callId:'read-a',arguments:JSON.stringify({path:'layout.css'})}],
  ['tool/result',{turn:1,step:1,message:{role:'tool',id:'read-result',toolCallId:'read-a',source:{kind:'tool',callId:'read-a'},content:[{type:'text',text:'ok'}]}}],
  ['step/end',{turn:1,step:1}],['step/start',{turn:1,step:2}],
  ['assistant/message',{turn:1,step:2,message:{role:'assistant',source:{kind:'model'},id:'report',content:[
    {type:'text',text:'网格分配了多余高度，正在调整行距。'},...ids.map(id=>({type:'tool-call',name:'apply_patch',id,arguments:'{}'}))]}}],
  ['tool/call',{turn:1,step:2,name:'apply_patch',callId:first,arguments:'{}'}]
 ]
 events.forEach(([type,data],i)=>builder.apply({seq:i+1,time:1001+i,type,data,...(type.endsWith('/message')||type==='tool/result'?{surfaceOp:'append'}:{})},1001+i))
 const units=builder.snapshot(1100).turns[0].units
 assert.equal(units.length,2)
 return units.map(u=>builder.storyNotesForUnit(u.unitId).map(n=>n.seq))
}
assert.deepEqual(replayBatch(['edit-a','edit-b'],'edit-b'),[[],[8]])
assert.deepEqual(replayBatch(['edit-a','edit-a'],'edit-a'),[[],[]])
assert.deepEqual(replayBatch(['edit-a','edit-b'],'another'),[[],[]])
const incremental=draft(7)
const previous=JSON.parse(incremental.request.user).evidence.find(x=>x.period==='earlier')
assert.equal(incremental.review(JSON.stringify({lines:[{kind:'purpose',text:'重复旧尝试。',refs:[previous.id]}]}),1100).trace().adopted,0)
const earlier={...src[0],historyOnly:true}
const revision={...src[1],historyOnly:true,sourceRefs:[...src[0].sourceRefs,...src[1].sourceRefs]}
const read=lines=>mod.exports.readStory(frame().index,lines,{active:true})
const shown=read([earlier,revision])
assert.equal(shown.chapters.flatMap(c=>c.lines).length,1)
assert.equal([...shown.historyByStage.values()].flat().length,1)
assert.equal(read([earlier,{...src[1],historyOnly:true}]).chapters.flatMap(c=>c.lines).length,2)
console.log('PASS batch ownership, stale window and superseded operation history')
