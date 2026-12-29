/** Local-only captions. Never infer the contents or purpose of a file from its name. */
import {basename} from './facts.ts'
import { privateProse, redactSecrets} from './redact.ts'
import {containsPrivatePlaceholder,isPrivateTargetPath} from './privateTarget.ts'
import type {TurnJourney,ToolActivity} from './types.ts'

/** Shared policy across display names and wire search locations. Preserve facts/counts without identifying secret files. */
export function safePublicTarget(path:string):boolean{
 const bits=path.replace(/\\/gu,'/').split('/')
 return !privateProse(path) && redactSecrets(path)===path && !/[\p{Cc}]/u.test(path) && !bits.some(s=>/^(?:\.env(?:\.|$)|id_(?:rsa|ed25519)|credentials\b|\.ssh$|\.aws$|\.gnupg$)|\.(?:pem|key|pfx)$/iu.test(s))
}
// Only reuse an already displayed, unambiguous call label. Never project
// directories, read bodies or a name inferred from error prose.
export function windowsReadErrorName(t:ToolActivity,others:readonly string[]):string {
 const p=t.targetPath
 if(!p||t.intentCategory!=='read'||t.isError!==true||!Number.isFinite(t.endedAt)||
    !/^[a-z]:\//iu.test(p)||containsPrivatePlaceholder(p)||isPrivateTargetPath(p)||
    !safePublicTarget(p.slice(2))||p.includes('..'))return ''
 const name=basename(p)
 if(!/^[\p{L}\p{N}._ -]{1,40}$/u.test(name)||!safePublicTarget(name)||t.actionLabelZh!=='读取 '+name||
   others.some(x=>x!==p&&basename(x).toLowerCase()===name.toLowerCase()))return ''
 return name
}
function describe(paths:string[]):string {
  const names=paths.map(p=>basename(p.replace(/\\/g,'/')))
  if(new Set(names).size!==paths.length || paths.some(p=>!safePublicTarget(p)) || names.some(n=>!n || n.length>40 || !/^[\p{L}\p{N}._ -]+$/u.test(n)))
    return paths.length+' 个文件'
  const pair=names.slice(0,2).join(' 和 ')
  return names.length>2 || pair.length>50 ? names[0]+' 等 '+paths.length+' 个文件' : pair
}

export function fileOutcomeHeadline(turn:TurnJourney):string {
  if(turn.endReason!=='completed'||turn.stats.errorCount||turn.stats.editFailureCount)return ''
  const tools=turn.units.flatMap(u=>u.tools??[])
  if(!tools.length||tools.length!==turn.stats.toolCount ||
    turn.units.some(u=>u.errorCount||u.failedEditTargets?.length||u.unconfirmedEditTargets?.length) ||
    tools.some(t=>t.endedAt===undefined||t.isError!==false ||
      (t.isStructuredFileEdit ? t.editOutcome!=='success' : t.intentCategory!=='read')))return ''
  const files=[...new Set([...Object.keys(turn.fileEditCounts??{}),...turn.units.flatMap(u=>u.fileChanges??[])])]
  const edits=tools.filter(t=>t.isStructuredFileEdit)
  if(edits.length){
    if(!files.length||edits.some(t=>!t.confirmedEditedPaths?.length))return ''
    const proven=new Set(edits.flatMap(t=>t.confirmedEditedPaths??[]))
    if(files.length!==proven.size||files.some(f=>!proven.has(f)))return ''
    return '已修改 '+describe(files)
  }
  if(files.length || tools.some(t=>!t.targetPath))return ''
  return '已读取 '+describe([...new Set(tools.map(t=>t.targetPath!))])
}

/** Names only, and only when the whole set is unambiguous and witnessed. */
export function confirmedBaseNames(paths:readonly string[],all:readonly string[]):string[]{
 const names=paths.map(basename)
 if(paths.some(p=>isPrivateTargetPath(p)||containsPrivatePlaceholder(p)||p.includes('..')||!safePublicTarget(p.replace(/^[a-z]:\//iu,'/')))||
    names.some(n=>!safePublicTarget(n)||!/^[\p{L}\p{N}._ -]{1,32}$/u.test(n))||
    new Set(names.map(n=>n.toLowerCase())).size!==paths.length||
    all.some(p=>!paths.includes(p)&&names.some(n=>basename(p).toLowerCase()===n.toLowerCase())))return []
 return names
}
export function verifiedChangeTitle(turn:TurnJourney,en:boolean):string{
 if(!turn.endRecorded||turn.endReason!=='completed'||turn.units.some(u=>u.failedEditTargets?.length||u.unconfirmedEditTargets?.length))return ''
 const paths=[...new Set(turn.units.flatMap(u=>(u.tools??[]).flatMap(t=>
  t.isStructuredFileEdit&&t.editOutcome==='success'&&t.isError===false&&Number.isFinite(t.endedAt)?t.confirmedEditedPaths??[]:[])))]
 const files=Object.keys(turn.fileEditCounts??{})
 if(!paths.length||files.length!==paths.length||files.some(x=>!paths.includes(x)))return ''
 const names=confirmedBaseNames(paths,files)
 if(!names.length)return en?'Updated '+files.length+' file'+(files.length===1?'':'s'):'已确认修改 '+files.length+' 个文件'
 const list=names.slice(0,2).join(en?', ':'、')
 return en?'Updated '+list+(names.length>2?' and '+(names.length-2)+' more':''):'已修改 '+list+(names.length>2?' 等 '+names.length+' 个文件':'')
}
