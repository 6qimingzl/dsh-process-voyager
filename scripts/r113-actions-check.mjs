// Anonymous adapter -> host-equivalence projection -> first-level reader. No transcript or real provider.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const production=await build({stdin:{contents:[
 "export {classifyTool,commandDisplayName,attachToolRecoveryIdentity} from './src/core/facts.ts'",
 "export {indexStory,foldedStoryRecords} from './src/core/story/stages.ts'",
 "export {snapshotStoryEvidence} from './src/core/story/stageEvidence.ts'",
 "export {activityHeading,displaySubject,displayActionToken} from './src/core/story/activity.ts'",
].join('\n'),resolveDir:process.cwd()},define:{__DSV_BUILD_ID__:'"R12-0123456789abcdef"'},platform:'node',format:'cjs',bundle:true,write:false})
const m={exports:{}}
new Function('module','exports','require',production.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url))
const {classifyTool,commandDisplayName,attachToolRecoveryIdentity,indexStory,foldedStoryRecords,snapshotStoryEvidence,activityHeading,displaySubject,displayActionToken}=m.exports
let passed=0
const eq=(actual,expected)=>{assert.deepEqual(actual,expected);passed++}
const check=(tool,args)=>({toolName:tool,...classifyTool(tool,args,3)})
const name=(tool,args)=>activityHeading([check(tool,args)])
eq(name('read',{file_path:'docs/brief.md'}),'查阅 brief.md')
eq(name('read_image',{path:'assets/gate.jpg'}),'检查图像 · gate.jpg')
eq(name('write',{path:'site/template.html',content:'DO_NOT_DISPLAY'}),'写入 template.html')
eq(name('pwsh',{command:'Get-ChildItem D:/Project -Filter DO_NOT_DISPLAY'}),'运行 Get-ChildItem')
eq(name('bash',{cmd:'git diff -- DO_NOT_DISPLAY'}),'运行 git diff')
eq(name('pwsh',{script:'npm run build -- --api-key DO_NOT_DISPLAY'}),'构建项目 · npm run build')
eq(name('bash',{command:'echo status'}),'运行 echo')
eq(commandDisplayName('git; status','bash'),'git')
eq(name('bash',{command:'./DO_NOT_DISPLAY.sh --private'}),'运行 bash')
eq(name('web_fetch',{url:'https://preview.example.org:9443/private/doc?ticket=DO_NOT_DISPLAY#mark'}),'访问网页 · preview.example.org')
eq(name('web_fetch',{url:'private-do-not-display'}),'访问网页')
eq(name('web_fetch',{url:'https://build.lan/private'}),'访问网页')
eq(name('web_search',{query:'an arbitrary private query'}),'搜索网页')
eq(name('glob',{pattern:'*'}),'查找文件 · glob')
eq(displaySubject({targetPath:'C:/Users/Sample/Private/DO_NOT_DISPLAY.png'}),'')
eq(displaySubject({targetKey:'./credentials/DO_NOT_DISPLAY.csv'}),'')
eq(displaySubject({targetKey:'D:/Project/site/template.html'}),'template.html')
eq(displaySubject({targetKey:'../hidden/name.svg'}),'')
eq(displaySubject({targetKey:'textures/private\u0000file.png'}),'')
eq(displayActionToken({intentCategory:'command',toolName:'bash',actionLabelZh:'运行 · privateInformation'}),'bash')
eq(activityHeading([check('read',{path:'src/a/index.ts'}),check('read',{path:'src/b/index.ts'})]),'查阅 index.ts 等 2 份文件')
eq(activityHeading([check('web_fetch',{url:'https://preview.example.org/test'}),check('write',{path:'site/template.html'})]),'访问网页 · preview.example.org；写入 template.html')

const sequence=[
 ['read',{path:'src/a/index.ts'},false],
 ['read',{path:'src/a/index.ts'},true],
 ['read',{path:'src/b/index.ts'},false],
 ['bash',{command:'git diff -- one',cwd:'/project'},false],
 ['bash',{command:'git diff -- two',cwd:'/project'},false],
 ['bash',{command:'git diff -- one',cwd:'/project'},false],
 ['read_image',{path:'assets/gate.jpg'},false],
 ['web_fetch',{url:'https://example.org/a'},false],
 ['web_fetch',{url:'https://example.org/b'},false],
 ['web_fetch',{url:'https://example.org/a'},false],
 ['read',{path:'src/a/index.ts',offset:14},false],
]
const turnId='demo-turn',sessionId='demo-session'
const units=sequence.map(([toolName,args,isError],i)=>{
 const unitId='u'+i,stepId='s'+i,seq=i*4+3
 const tool={...check(toolName,args),toolName,unitId,turnId,sessionId,toolCallId:'c'+i,stepId,seq,resultSeq:seq+1,startedAt:seq,endedAt:seq+1,isError}
 attachToolRecoveryIdentity(tool,args)
 return {unitId,turnId,sessionId,seqRange:[seq-1,seq+2],stepIds:[stepId],toolCallIds:[tool.toolCallId],tools:[tool],fileChanges:[],status:'completed',errorCount:isError?1:0,startedAt:seq-1,endedAt:seq+2}
})
const turn={turnId,turnIndex:1,startedAt:1,publicUserGoal:{sessionId,turnId,text:'核对演示页面',seq:1},units}
const j={sessionId,latestSeq:sequence.length*4+1,turns:[turn]},evidence=snapshotStoryEvidence(j)
const ix=indexStory(JSON.parse(JSON.stringify(j)),turnId,{evidence})
const rows=foldedStoryRecords(ix,new Set(units.map(u=>u.unitId)))
const ids=rows.map(group=>group.map(x=>x.callId))
eq(ids,[['c0','c1'],['c2'],['c3','c5'],['c4'],['c6'],['c7','c9'],['c8'],['c10']])
eq(new Set(rows.flatMap(r=>r.map(c=>c.callId))).size,sequence.length)
eq(rows[0][0].outcome===rows[0][1].outcome,false)
console.log(JSON.stringify({passed,calls:sequence.length,groups:rows.length,groupsWithRepeatedCalls:ids.filter(x=>x.length>1),differentOutcomesPreserved:rows[0].map(x=>x.outcome)},null,2))

