/** Deterministic local observations. Never read argument bodies, search targets as hits, or model prose. */
import type { ToolActivity } from '../types.ts'
import { redactSecrets } from '../redact.ts'
import { safePublicTarget } from '../fileOutcome.ts'

export interface SearchReceipt { locations: string[]; noMatch?: true }
/** Accept only the grep result protocol, not input descriptions, code snippets that mention a path,
 * stdout from arbitrary processes or opaque text. Bounded relative filenames; never retain the line contents. */
export function searchReceipt(name:string, result:string, success:boolean):SearchReceipt|undefined {
 if(!success || !/^(?:grep|rg|ripgrep)$/i.test(name))return
 const lines=result.slice(0,32_768).split(/\r?\n/u), locations:string[]=[]
 for(const line of lines){
  const hit=/^((?:[\p{L}\p{N}_.-]+[\\/])*[\p{L}\p{N}_.-]+\.[\p{L}\p{N}]{1,12}):(\d{1,7}):/u.exec(line)
  if(!hit || +hit[2]===0)continue
  const p=hit[1].replace(/\\/gu,'/')
  if(p.length>140 || p.split('/').some(x=>x==='.'||x==='..'||!x) || !safePublicTarget(p))continue
  const where=p+':'+hit[2];if(!locations.includes(where))locations.push(where)
  if(locations.length>=8)break
 }
 if(locations.length)return {locations}
 if(lines.length<=3 && /^\s*(?:no matches(?: found)?|0 matches|未找到匹配(?:项)?)[.!。]?\s*$/iu.test(result))return {locations:[],noMatch:true}
}
/** A user goal copied verbatim is not an observation. Only compare sufficiently specific text. */
export function repeatsPublicGoal(text:unknown,goal:unknown):boolean{
 if(typeof text!=='string'||typeof goal!=='string')return false
 const key=(s:string)=>s.toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'')
 const a=key(text),b=key(goal)
 return a.length>=8&&a===b
}
function uniquePaths(paths:readonly string[]){
 return [...new Set(paths.map(x=>redactSecrets(x).replace(/\\/gu,'/')).filter(x=>x&&!/[\r\n\p{Cc}]/u.test(x)))]
}
function label(path:string,others:readonly string[]):string {
 if(!safePublicTarget(path))return ''
 const parts=path.split('/').filter(Boolean)
 // Absolute paths may include user names; prefer basename, omit secret/long names.
 let n=1;const absolute=/^(?:[A-Za-z]:|\/|~)/u.test(path)
 while(!absolute && n<Math.min(parts.length,3) && others.some(other=>other!==path && other.split('/').slice(-n).join('/')===parts.slice(-n).join('/')))n++
 const v=parts.slice(-n).join('/')
 return Array.from(v).length<=55 ? v : ''
}
export function pathsForSentence(paths:readonly string[],others:readonly string[]=paths):string{
 const arr=uniquePaths(paths);const named=arr.slice(0,3).map(x=>label(x,others)).filter(Boolean)
 if(!arr.length)return ''
 if(!named.length)return arr.length+' 个文件'
 return named.join('、')+(arr.length>named.length?' 等 '+arr.length+' 个文件':'')
}
export function observedResult(input:{tools?:readonly ToolActivity[];fileChanges?:readonly string[];failedEditTargets?:readonly string[];unconfirmedEditTargets?:readonly string[]}):string{
 const all=input.tools??[]
 const allPaths=uniquePaths([...(input.fileChanges??[]),...(input.failedEditTargets??[]),...(input.unconfirmedEditTargets??[])])
 const groups=[['修改失败',input.failedEditTargets],['修改结果待确认',input.unconfirmedEditTargets],['已修改',input.fileChanges]] as const
 const edits=groups.flatMap(([verb,values])=>values?.length ? [pathsForSentence(values,allPaths)+verb]:[])
 if(edits.length)return edits.join('；')+'。'
 const locs=[...new Set(all.flatMap(t=>t.searchReceipt?.locations??[]))]
 if(locs.length)return '搜索结果包含 '+(locs.length<=3?locs.join('、'):locs.slice(0,3).join('、')+' 等位置')+'。'
 if(all.length>0&&all.every(t=>t.searchReceipt?.noMatch))return '搜索未找到匹配项。'
 const reads=all.filter(t=>t.intentCategory==='read' && t.endedAt!==undefined && t.isError===false && t.targetPath)
 if(reads.length===all.length&&reads.length)return '已查看 '+pathsForSentence(reads.map(t=>t.targetPath!))+'。'
 return ''
}


/** Small first-screen accompaniment. Keep outcomes scoped to their own calls.
 * Never infer a passing suite from process exit or infer recovery from an unrelated success. */
export function factLines(units:readonly {unitId:string;tools?:readonly ToolActivity[];fileChanges?:readonly string[];failedEditTargets?:readonly string[];unconfirmedEditTargets?:readonly string[]}[]):{unitId:string;callIds:string[];text:string}[] {
 const rows:{unitId:string;callIds:string[];text:string;rank:number}[]=[]
 for(const unit of units){
  const calls=unit.tools??[]
  const add=(text:string,rank:number,ids:string[])=>{ if(text && !rows.some(r=>r.unitId===unit.unitId&&r.text===text))rows.push({unitId:unit.unitId,callIds:ids,text,rank}) }
  const locations=calls.filter(t=>t.searchReceipt && (t.searchReceipt.locations.length||t.searchReceipt.noMatch))
  if(locations.length)add(observedResult({tools:locations}),1,locations.map(t=>t.toolCallId))
  const seen=observedResult({fileChanges:unit.fileChanges,failedEditTargets:unit.failedEditTargets,unconfirmedEditTargets:unit.unconfirmedEditTargets})
  if(seen)add(seen,unit.failedEditTargets?.length||unit.unconfirmedEditTargets?.length?0:2,calls.filter(t=>t.isStructuredFileEdit).map(t=>t.toolCallId))
  const cmds=calls.filter(t=>t.commandReceipt && (t.intentCategory==='test'||t.intentCategory==='build'||t.intentCategory==='command'))
  for(const [i,t] of cmds.entries()){
   const r=t.commandReceipt!,noun=t.intentCategory==='test'?'测试':t.intentCategory==='build'?'构建':'命令'
   const earlier=cmds.slice(0,i)
   const ordered=earlier.length>0 && earlier.every(c=>typeof c.resultSeq==='number'&&c.resultSeq<t.seq&&!c.isBackground&&!c.commandReceipt?.background)
   const latest=ordered?'随后':''
   let line=''
   if(r.cancelled||r.stopped)line=noun+'已中止'
   else if(r.timedOut)line=noun+'已超时'
   else if(r.noStart)line=noun+'没有启动'
   else if(r.terminal==='background')line=noun+'已转入后台，结果待确认'
   else if(r.exitCode!=null && r.exitCode!==0)line=(noun==='命令'?noun:noun+'命令')+'退出码 '+r.exitCode+'，执行失败'
   else if(r.exitCode===0)line=(noun==='命令'?noun:noun+'命令')+'正常退出'
   if((r.failed??0)>0)line+=(line?'；':'')+r.failed+' 项测试失败'
   if((r.passed??0)>0)line+=(line?'；':'')+r.passed+' 项测试通过'
   if(r.exitCode===0&&t.intentCategory==='test'&&r.passed===undefined&&r.failed===undefined)line+='，用例结果未确认'
   if(line)add(latest+line+'。',r.exitCode!==0||(r.failed??0)>0?0:1,[t.toolCallId])
  }
 }
 const chosen=new Set([...rows].sort((a,b)=>a.rank-b.rank).slice(0,4))
 return rows.filter(r=>chosen.has(r)).map(({rank,...r})=>r)
}
