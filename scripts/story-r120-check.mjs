import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const bundle=await build({stdin:{contents:`
 export {SCHEMA_VERSION} from './src/core/types.ts'
 export {TurnAudit} from './src/host/storyAudit.ts'
 export {PluginStorage} from './src/host/storage.ts'
 export {rememberReading,readingReplay,retainedReadings} from './src/host/readingCache.ts'
 export {JourneyBuilder} from './src/core/journey.ts'
 export {fullLead,stageRouteLead} from './src/core/story/reading.ts'
 export {operationSections} from './src/core/story/operationRecords.ts'
 export {reviewStatusLabel} from './src/core/errorReview.ts'
 `,resolveDir:process.cwd()},plugins:[{name:'pure',setup(b){b.onResolve({filter:/^react(-dom)?$/},a=>({path:a.path,namespace:'pure'}));b.onLoad({filter:/.*/,namespace:'pure'},()=>({contents:'module.exports={createContext:()=>({}),memo:x=>x,forwardRef:x=>x}'}))}}],define:{__DSV_BUILD_ID__:'"R12-1234567890abcdef"'},write:false,bundle:true,platform:'node',format:'cjs'})
const mod={exports:{}}
new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
import fs from 'node:fs'
const {rememberReading,retainedReadings,TurnAudit,PluginStorage}=mod.exports
const unitId='unit',sessionId='demo',turnId='turn'
const j={sessionId,latestSeq:5,turns:[{turnId,publicUserGoal:{seq:1},units:[{unitId,seqRange:[2,5],tools:[]}]}]}
const line=(text,seq,kind='change')=>({origin:'model',kind,text,unitIds:[unitId],seq,sourceRefs:[{unitId,seq}]})
let rows=[]
for(const [route,l] of [['A',line('采用双栏布局',3)],['B',line('改用单栏布局',3)],['A',line('检查页面缩放',5)]]){
 rows=rememberReading(rows,j,route,'test',[l])

}
const q=new TurnAudit(turnId,1,'model')
const lines=[line('检查布局',3,'purpose'),line('发现遮挡',3,'finding')]
q.add(lines.map(l=>({text:l.text,sources:[{seq:3,text:'查看布局后发现遮挡'}],refs:l.sourceRefs})))
console.log('same references, candidates',lines.length,'selected',q.select(lines,()=> '查看布局后发现遮挡').length)
const {readingReplay,operationSections,JourneyBuilder,reviewStatusLabel,fullLead,stageRouteLead}=mod.exports
function restored(archive){
 const r=readingReplay({sessionId,readings:JSON.parse(JSON.stringify(archive))},sessionId)
 r.capture(5,()=> 'test')
 return retainedReadings({sessionId,readings:r.restore(j)},j)[0].lines
}
assert.deepEqual(restored(rows).map(l=>l.text).sort(),['改用单栏布局','检查页面缩放'].sort())
const x={...line('解决误差',3),heading:'导数计算'},y={...line('修改窄屏布局',3),heading:'表格'}
let pair=rememberReading([],j,'A','test',[x,y])
for(const route of ['B','A']){
 pair=rememberReading(pair,j,route,'test',[{...x,text:'改进导数计算 '+route}])
 const kept=restored(pair)
 assert.equal(kept.length,2)
 assert(kept.some(l=>l.text===y.text))
 assert(kept.some(l=>l.text==='改进导数计算 '+route))
}
assert.equal(q.select(lines,()=> '查看布局后发现遮挡').length,2)
assert.equal(q.select(lines,()=> '其他说明').length,0)
const goal={...x,path:{role:'spine'},historyOnly:true}
const action={...line('检查截图',5,'purpose'),path:{role:'support',parentUnit:'other'}}
assert.equal(fullLead([goal,action]),goal)
assert.equal(stageRouteLead([goal,action]),action)
const b=new JourneyBuilder(sessionId,1)
const job={settledSeq:4,terminal:'exit-code',terminalMarker:true,exitCode:1}
const hidden={terminal:'none',terminalMarker:false}
assert.equal(b.mergeCommandReceipt(hidden,job).exitCode,1)
assert.equal(b.mergeCommandReceipt({...job,exitCode:0},job).conflictingExit,true)
assert.equal(b.mergeCommandReceipt(hidden,{...job,terminal:'stopped',stopped:true}).stopped,true)
assert.equal(reviewStatusLabel([{recovery:'recovered'},{recovery:'unresolved',unconfirmedEdit:true},{recovery:'unresolved'}],false),'失败 1 · 待核对 1 · 已恢复 1')
const idx={stages:[],span:new Map(),byUnit:new Map()},records={byCall:new Map(),byUnit:new Map()}
for(let i=0;i<20;i++){
 const id='u'+i,stage={id,unitIds:[id],operations:[]}
 idx.stages.push(stage);idx.span.set(id,[i*100+1,i*100+60]);idx.byUnit.set(id,stage)
 for(let k=1;k<=30;k++){
  const seq=i*100+k,callId='c'+seq,call={callId,unitId:id,seq,stepId:id,category:'read',outcome:'returned'}
  stage.operations.push([call]);records.byCall.set(callId,{call,heading:'Read',state:'confirmed',fileGroup:'same',fileLabel:'sample'})
 }
}
const sections=operationSections(idx,records,false)
assert.equal(sections.length,20)
assert(sections.every(s=>s.count===30&&s.groups.length===1))
assert.equal(new Set(sections.flatMap(s=>s.groups.flatMap(g=>g.members.map(m=>m.call.callId)))).size,600)
console.log('PASS 600 actions / 20 stages, independent revisions and same-source audit, settlement and routing')

import path from 'node:path'
const dir=fs.mkdtempSync(path.join(process.cwd(),'.story-r120-'))
const file=path.join(dir,'journey-state-112.json')
try{
 fs.writeFileSync(file,JSON.stringify({version:1,sessions:{},readingArchive:{version:1,sessions:{demo:rows}}}))
 const store=new PluginStorage(dir,{deferLoad:true})
 store.bindProfile(dir,()=>true,()=>{})
 assert.equal(store.get(sessionId).readings.length,2)
 store.setPreferences({...store.preferences,refreshIntervalSec:30})
 store.flush()
 assert.equal(JSON.parse(fs.readFileSync(file)).readingArchive.sessions.demo.length,2)
 store.clearSessionIds([sessionId]);store.dispose()
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).readingArchive.sessions,{})
 const open=()=>{
  const db=new PluginStorage(dir,{deferLoad:true})
  db.bindProfile(dir,()=>true,()=>{})
  return db
 }
 const db=open()
 const sample={...j,schemaVersion:mod.exports.SCHEMA_VERSION}
 db.put('other',{...sample,sessionId:'other'})
 db.put(sessionId,sample,rows);db.flush()
 const before=fs.readFileSync(file)
 db.put(sessionId,sample,pair);db.flush()
 const delta=fs.readFileSync(file+'.session')
 assert.deepEqual(fs.readFileSync(file),before)
 assert.deepEqual(open().get(sessionId).readings,pair)
 db.dispose()
 assert(!fs.existsSync(file+'.session'))
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).readingArchive.sessions.demo,pair)
 const clear=open()
 clear.clearSessionIds([sessionId]);clear.dispose()
 fs.writeFileSync(file+'.session',delta)
 const after=open()
 assert.equal(after.get(sessionId),undefined)
 after.setPreferences({...after.preferences,cacheRetention:'memory_only'})
 assert(!fs.existsSync(file+'.session'))
 assert.deepEqual(open().sessionIds(),[])
 after.dispose()
 console.log('PASS incremental write, restart, clean shutdown, stale delta after clear, memory only')
}finally{fs.unlinkSync(file);fs.rmdirSync(dir)}
console.log('PASS independent archive, explicit clear after recovery')
