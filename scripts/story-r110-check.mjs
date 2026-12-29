import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {JourneyBuilder} from './src/core/journey.ts'
 export {indexStory} from './src/core/story/stages.ts'
 export {operationRecordIndex,projectStoryOperations,operationStateLabel,operationGroupNotice} from './src/core/story/operationRecords.ts'
 export {confirmedOperationReceipt} from './src/core/summarizer/receiptFacts.ts'
 export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'
`,resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
const {JourneyBuilder,indexStory,operationRecordIndex,projectStoryOperations,operationStateLabel,operationGroupNotice,confirmedOperationReceipt,snapshotStoryEvidence}=mod.exports
const sid='arrival-test'
const b=new JourneyBuilder(sid,1)
let n=0
const add=(type,data,extra={})=>{n++;return b.apply({type,data,seq:n,time:n+100,...extra},n+100)}
add('turn/start',{turn:1})
add('user/message',{id:'ask',role:'user',source:{kind:'user'},content:[{type:'text',text:'检查网页'}]},{surfaceOp:'append'})
add('step/start',{turn:1,step:1})
const send=(id,path='main.html')=>add('tool/call',{turn:1,step:1,callId:id,name:'read',arguments:JSON.stringify({path})})
const reply=(id,seq,extra={},isError=false)=>add('tool/result',{turn:1,step:1,message:{id:'message-'+n,role:'tool',toolCallId:id,source:{kind:'tool',callId:id},isError,content:[{type:'text',text:'C:/Users/Someone/private/NEVER_SHOW.txt'}]}},{surfaceOp:'append',sourceEventSeqs:[seq],...extra})
function state(){
 const j=b.snapshot(1000),t=j.turns[0]
 const ix=indexStory(j,t.turnId,{evidence:snapshotStoryEvidence(j)}),r=operationRecordIndex(t,ix)
 const groups=projectStoryOperations(ix,ix.byUnit.keys(),r,{raw:true,byFile:true})
 return {j,groups,rows:r.byCall,tools:t.units.flatMap(u=>u.tools)}
}
assert(send('one'));const one=n
assert(send('two'));const two=n
assert(send('three'));const three=n
assert(reply('one',one))
assert.equal(reply('two',one),false)
assert.equal(reply('two',two,{hidden:true}),false)
assert(reply('three',three,{},true))
let v=state()
assert(v.tools[0].statusOnly)
assert(!confirmedOperationReceipt(v.tools[0]))
assert.equal(operationStateLabel(v.rows.get('one')),'已返回')
assert.equal(operationStateLabel(v.rows.get('two')),'待返回')
assert.equal(operationStateLabel(v.rows.get('three')),'失败')
assert(!JSON.stringify(v.j).includes('NEVER_SHOW'))
assert.equal(v.groups[0].members.length,3)
add('step/end',{turn:1,step:1})
add('turn/end',{turn:1,reason:{kind:'completed'}})
v=state()
assert.equal(operationStateLabel(v.rows.get('two')),'未记录结果')
assert.equal(operationGroupNotice(v.groups[0]),'失败')
assert(!v.tools[1].resultSeq)
assert(reply('two',two))
v=state()
assert.equal(operationStateLabel(v.rows.get('two')),'已返回')
assert(!v.tools[1].closedWithoutResult)
assert.equal(v.groups[0].members.length,3)
console.log('PASS private body withheld, no false success, wrong link/hidden rejected, failures preserved, active vs closed vs late')
