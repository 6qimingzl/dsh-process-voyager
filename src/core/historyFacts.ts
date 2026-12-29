import type {IntentUnit,TurnJourney} from './types.ts'
import {basename} from './facts.ts'
import {safePublicTarget,windowsReadErrorName} from './fileOutcome.ts'
import {containsPrivatePlaceholder,isPrivateTargetPath} from './privateTarget.ts'
import {factLines} from './summarizer/observations.ts'

// Never use a group's example filename to identify a failed member.
export function historicalError(u:IntentUnit):string {
 const tools=u.tools??[],failed=tools.filter(t=>t.isError===true)
 if(tools.length===1||!tools.some(t=>t.intentCategory==='read'))return u.factTitle+'：'+u.errorCount+' 次报错'
 const fallback='这组操作有 '+u.errorCount+' 次报错'
 if(!failed.length||failed.length!==u.errorCount||failed.some(t=>t.intentCategory!=='read'||!Number.isFinite(t.endedAt)))return fallback
 const paths=failed.map(t=>t.targetPath)
 const names=paths.map(p=>p?basename(p):'')
 const allPaths=tools.flatMap(t=>t.targetPath?[t.targetPath]:[])
 if(paths.some((p,i)=>!p||containsPrivatePlaceholder(p)||isPrivateTargetPath(p)||
    !(safePublicTarget(p)||windowsReadErrorName(failed[i]!,allPaths)))||
   names.some(n=>!n||n.length>40||!/^[\p{L}\p{N}._ -]+$/u.test(n))||
   tools.some(t=>t.targetPath&&names.includes(basename(t.targetPath))&&!paths.includes(t.targetPath)))
   return '有 '+failed.length+' 次文件读取失败'
 const distinct=Array.from(new Set(names))
 return '没能读取 '+distinct.slice(0,2).join('、')+(distinct.length>2?' 等 '+distinct.length+' 个文件':'')+(failed.length>1?'（共 '+failed.length+' 次失败）':'')
}

// Replace only the old, deterministic group wording, including in saved snapshots.
export function preciseIssues(turn:TurnJourney,issues:string[]):string[]{
 if(!issues.length)return issues
 const revisions=new Map<string,Set<string>>()
 for(const u of turn.units){
  if(!u.errorCount||!u.tools?.some(t=>t.intentCategory==='read'))continue
  const key=u.factTitle+'：'+u.errorCount+' 次报错'
  const values=revisions.get(key)??new Set<string>()
  values.add(historicalError(u));revisions.set(key,values)
 }
 return issues.flatMap(i=>Array.from(revisions.get(i)??[i]))
}

export function historyConclusion(turn:TurnJourney,line:string):string{
 if(!/^完成 [0-9]+ 个执行步骤/u.test(line)||turn.endReason!=='completed')return line
 const tools=turn.units.flatMap(u=>u.tools??[])
 if(!tools.length)return line
 const reads=tools.filter(t=>t.intentCategory==='read')
 if(reads.length===tools.length&&reads.every(t=>Number.isFinite(t.endedAt)&&typeof t.isError==='boolean')){
  const bad=reads.filter(t=>t.isError).length
  return bad===reads.length?'尝试读取文件 '+bad+' 次，都未成功。':'已读取文件 '+(reads.length-bad)+' 次'+(bad?'，另有 '+bad+' 次读取失败':'')+'。'
 }
 // Keep partial edits and unresolved targets explicit. Do not summarize them away.
 if(turn.units.some(u=>u.failedEditTargets?.length||u.unconfirmedEditTargets?.length)||/修改失败|修改结果待确认/u.test(line))return line
 const files=Object.keys(turn.fileEditCounts??{}).length
 const commands=tools.filter(t=>['test','build','command'].includes(t.intentCategory))
 const parts:string[]=[]
 if(files)parts.push('已确认修改 '+files+' 个文件')
 if(commands.length){
  const ids=new Set(commands.map(t=>t.toolCallId))
  const receipts=factLines(turn.units).filter(r=>r.callIds.some(id=>ids.has(id)))
  const failed=receipts.find(r=>/失败|超时|中止|没有启动/u.test(r.text))
  const result=failed??(commands.length===1?receipts[0]:undefined)
  if(result)parts.push(result.text.replace(/^随后/u,'').replace(/。$/u,''))
  else if(commands.every(t=>t.isError===false&&t.commandReceipt?.exitCode===0&&!t.commandReceipt.background&&!t.commandReceipt.timedOut&&!t.commandReceipt.cancelled&&!t.commandReceipt.stopped&&!t.commandReceipt.noStart&&!t.commandReceipt.failed)){
   parts.push(commands.length+' 条命令正常退出'+(commands.some(t=>t.intentCategory==='test')?'，测试结果需另行核对':''))
  }else parts.push('发起了 '+commands.length+' 次命令调用')
 }
 if(!parts.length&&reads.length)parts.push('尝试读取文件 '+reads.length+' 次')
 if(!parts.length)return line
 if(turn.stats.errorCount&&!parts.some(t=>/失败|超时|中止|没有启动/u.test(t)))parts.push('过程中有 '+turn.stats.errorCount+' 次报错')
 return parts.join('，')+'。'
}
