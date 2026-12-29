import type {ToolActivity,ToolCommandReceipt} from '../types.ts'
import {ownValue} from '../publicReceiptScope.ts'
import {privateProse,redactSecrets} from '../redact.ts'
/** A marker from the original invocation, not reconstructed from a shortened
 * display brief. Weak/ephemeral: no command, output, prompt, or path stored. */
type Binding={sid:string;tid:string;uid:string;stepId:string;turn:number;step:number;seq:number;id:string;name:string;fileTag?:string}
// Only the host can resolve an opaque report. Keep no path on the call or in the cache.
function fileTag(file:string):string|undefined {
 try {
  return (globalThis as any).process?.getBuiltinModule?.('node:crypto')?.createHash('sha256').update(file).digest('hex')
 } catch { return }
}
const live=new WeakMap<ToolActivity,Binding>()
const plain=(x:any)=>x&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)
const publicPart=(x:any)=>!!x&&x.hidden!==true&&x.visibility===undefined&&x.truncated!==true&&x.partial!==true&&x.interrupted!==true
const publicEvent=(e:any)=>publicPart(e)&&publicPart(e.data)&&(e.surfaceOp===undefined||e.surfaceOp==='append')
export function revokeNodeSpec(tool?:ToolActivity){if(tool)live.delete(tool)}
export function bindNodeSpec(tool:ToolActivity,event:any,open:boolean){
 if(!open||!publicEvent(event)||event.type!=='tool/call'||tool.intentCategory!=='test'||!['bash','ops_bash','pwsh'].includes(tool.toolName)||tool.seq!==event.seq)return
 const d=event.data;if(d.callId!==tool.toolCallId||d.name!==tool.toolName||!Number.isSafeInteger(d.turn)||!Number.isSafeInteger(d.step)||d.step<0||d.turn<0||tool.stepId!=='t'+d.turn+':s'+d.step||!tool.unitId)return
 let args=d.arguments
 if(typeof args==='string'){
  if(!args||args.length>4096)return
  // Published native compact JSON only for this sub-protocol. Duplicated keys,
  // partially copied JSON, and unknown/noncanonical representations fail closed.
  try{const raw=args;args=JSON.parse(raw);if(JSON.stringify(args)!==raw)return}catch{return}
 }
 if(!plain(args)||Object.keys(args).some(k=>k!=='command'&&k!=='description'))return
 const cmd=Object.getOwnPropertyDescriptor(args,'command')?.value
 if(typeof cmd!=='string'||cmd.length>512||!/^[\x20-\x7e]+$/u.test(cmd)||cmd!==cmd.trim())return
 const a=cmd.split(/ +/u);if(a[0]!=='node'||a[1]!=='--test'||a.length!==4||a.filter(v=>v==='--test-reporter=spec').length!==1)return
 const file=a.slice(2).find(v=>v!=='--test-reporter=spec')
 if(!file||!(/^(?:\.\/)?(?:test|tests)\/(?:[A-Za-z0-9_-]+\/){0,5}[A-Za-z0-9_-][A-Za-z0-9_.-]{0,100}\.(?:test|spec)\.[cm]?js$/u.test(file)))return
 live.set(tool,{fileTag:fileTag(file.replace(/^\.\//u,'')),sid:tool.sessionId,tid:tool.turnId,uid:tool.unitId,stepId:tool.stepId,turn:d.turn,step:d.step,seq:tool.seq,id:d.callId,name:tool.toolName})
}
export const hasNodeSpecHeader=(s:string)=>/^ℹ (?:tests|pass|fail) \d+[ \t]*\r?$/mu.test(s)
function exactSpec(text:string,r:ToolCommandReceipt){
 if(!text||text.length>128_000||r.terminalMarker!==true||!(r.terminal==='exit-code'||r.terminal==='persistent-exit')||r.isError!==false||
    r.exitCode!==0&&r.exitCode!==1||r.outputTruncated||r.cancelled||r.stopped||r.timedOut||r.signal||r.noStart||r.background||r.jobFailure||r.nonExecuting||r.beforeCases)return
 const normalized=text.replace(/\r\n/g,'\n').trimEnd()
 if(/[\p{Cf}\u0000-\u0008\u000b-\u001f\u007f]/u.test(normalized))return
 const lines=normalized.split('\n'),last=lines.pop();if(last!==('[exit code: '+r.exitCode+']')&&last!==('[Command finished with exit code '+r.exitCode+']'))return
 while(lines.at(-1)==='')lines.pop()
 if(lines.length>2200||lines.some(line=>line.length>2100||/^\[(?:exit code:|Command finished with exit code|timed out|Command timed out|stopped:|killed by signal|still running)/iu.test(line)))return
 const i=lines.findIndex(x=>x.startsWith('ℹ '));if(i<1||i>512||lines.length<i+8)return
 const labels=['tests','suites','pass','fail','cancelled','skipped','todo']
 const nums=labels.map((k,n)=>{const m=new RegExp('^ℹ '+k+' (0|[1-9]\\d{0,3})$','u').exec(lines[i+n]);return m?Number(m[1]):-1})
 const [total,suites,pass,fail,cancel,skip,todo]=nums
 if(total<=0||total>512||suites!==0||cancel!==0||skip!==0||todo!==0||pass<0||fail<0||total!==pass+fail||total!==i||!/^ℹ duration_ms (?:0|[1-9]\d{0,9})(?:\.\d{1,9})?$/u.test(lines[i+7]))return
 const bad=new Map<string,number>();let pc=0,fc=0
 for(const x of lines.slice(0,i)){
  const m=/^([✔✖]) ([^\r\n]{1,240}) \((?:0|[1-9]\d{0,7})(?:\.\d{1,9})?ms\)$/u.exec(x)
  if(!m)return
  if(m[1]==='✔')pc++;else {fc++;bad.set(m[2],(bad.get(m[2])??0)+1)}
 }
 if(pc!==pass||fc!==fail||r.exitCode===0&&fail!==0||r.exitCode===1&&fail===0)return
 const tail=lines.slice(i+8)
 if(fail===0){if(tail.length)return;return {passed:pass,sawPassedCase:true as const}}
 // A negative run's summary is followed by the reporter's failure details.
 // No second total block, no successes after the summary, no unmatched case.
 if(tail[0]!==''||tail[1]!=='✖ failing tests:'||tail.some((l,i)=>/^ℹ |^✔ |^✖ failing tests:/u.test(l)&&i!==1))return
 for(const x of tail.slice(2)){if(!x.startsWith('✖ '))continue;const m=/^✖ (.{1,240}) \((?:0|[1-9]\d{0,7})(?:\.\d{1,9})?ms\)$/u.exec(x);if(!m||!bad.has(m[1]))return;const n=bad.get(m[1])!-1;if(n<0)return;bad.set(m[1],n)}
 if([...bad.values()].some(Boolean))return
 // Preserve established mixed-receipt semantics: don't present the 3 green
 // siblings of one failure as a passed run. Count failures on this call only.
 return {failed:fail,sawFailedCase:true as const}
}
/** Only for a bound, publicly-scoped, opaque shell result. No raw text, frame,
 * assertion, path or case name is put back on the projected event or ToolActivity.
 * Never promote a pass from an opaque receipt. */
function opaqueFailure(data:unknown,origin:Binding,r:ToolCommandReceipt){
 if(!origin.fileTag||r.terminalMarker||r.outputTruncated||r.cancelled||r.stopped||r.timedOut||r.jobFailure||r.background||r.noStart||r.signal||r.nonExecuting)return
 const m=ownValue(data,'message'),parts=ownValue(m,'content')
 if(ownValue(m,'toolCallId')!==origin.id||ownValue(m,'isError')!==false||!Array.isArray(parts)||parts.length!==1)return
 const block=Object.getOwnPropertyDescriptor(parts,'0')?.value
 const text=ownValue(block,'text')
 if(typeof text!=='string'||text.length>128000)return
 const normalized=text.replace(/\r\n/g,'\n')
 if(/[\p{Cf}\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/u.test(normalized)||redactSecrets(normalized)!==normalized||
    /^\s*\[(?:(?:command|tool)\s+)?(?:output|stdout|stderr)(?:\s+was)?\s+(?:truncated|clipped)/imu.test(text))return
 const raw=normalized.trimEnd()
 const footer=raw.endsWith('\n[exit code: 1]')?'exit-code':raw.endsWith('\n[Command finished with exit code 1]')?'persistent-exit':undefined
 if(!footer)return
 const marker='\n✖ failing tests:\n',split=raw.indexOf(marker)
 if(split<0||raw.lastIndexOf(marker)!==split)return
 const head=raw.slice(0,split+marker.length),tail=raw.slice(split+marker.length)
 // Only the absolute path inside an actual test-runner frame may be hidden.
 // Other opaque material, altered totals and multiple terminal markers fail closed.
 const rows=tail.split('\n'), failures=head.split('\n').filter(x=>x.startsWith('✖ ')&&x!=='✖ failing tests:')
 if(!failures.length||failures.length>512||rows.length>2200||rows.some(x=>x.length>2100))return
 // A summary name alone cannot authenticate a detail. Require a matching
 // reporter line, relative declaration and single Windows assertion frame per case.
 let cursor=0
 for(const expected of failures){
  if(rows[cursor++]!=='')return
  const location=/^test at ([\w./\\-]{1,512}):([1-9]\d{0,6}):[1-9]\d{0,6}$/u.exec(rows[cursor++]??'')
  if(!location||rows[cursor++]!==expected)return
  const relative=location[1]!.replaceAll('\\','/')
  if(fileTag(relative)!==origin.fileTag||!/^  (?:\w*Error|AssertionError)\b/u.test(rows[cursor]??''))return
  let frame=false
  for(;cursor<rows.length-1&&rows[cursor]!=='';cursor++){
   const line=rows[cursor]!
   if(!line.startsWith('  ')||/^\s*(?:[ℹ✔✖]|test at |\[(?:exit code:|Command |timed out|stopped:|killed by signal|still running))/iu.test(line))return
   if(!line.trimStart().startsWith('at TestContext.'))continue
   const m=/^    +at TestContext\.<anonymous> \(([A-Za-z]:[\\/][^\r\n():"*?|\[\]<>]{1,1100}):([1-9]\d{0,6}):[1-9]\d{0,6}\)$/u.exec(line)
   if(frame||!m||Number(m[2])<Number(location[2]))return
   const absolute=m[1]!.replaceAll('\\','/')
   if(!absolute.endsWith('/'+relative)||absolute.split('/').some(v=>!v||/[. ]$/u.test(v)))return
   rows[cursor]='    at test frame'
   frame=true
  }
  if(!frame)return
 }
 while(rows[cursor]==='')cursor++
 if(cursor!==rows.length-1)return
 const safe=head+rows.join('\n')
 if(privateProse(safe)||redactSecrets(safe)!==safe)return
 const result=exactSpec(safe,{...r,terminal:footer,terminalMarker:true,exitCode:1,isError:false})
 if(!result?.failed)return
 return {terminal:footer,terminalMarker:true,exitCode:1,failed:result.failed,sawFailedCase:true}
}
export function takeNodeSpec(tool:ToolActivity,event:any,r?:ToolCommandReceipt,original?:unknown){
 const origin=live.get(tool);if(!origin)return;live.delete(tool)
 if(!r||!publicEvent(event)||event.type!=='tool/result'||event.seq!==tool.resultSeq||!Number.isSafeInteger(event.seq)||event.seq<=origin.seq)return
 const d=event.data,m=d.message,b=m?.content
 if(!publicPart(m)||m.role!=='tool'||m?.source?.kind!=='tool'||m.toolCallId!==origin.id||m.source.callId!==origin.id||d.callId!==undefined&&d.callId!==origin.id||
    d.error!==undefined||m.isError!==false||d.turn!==origin.turn||d.step!==origin.step||!Array.isArray(b))return
 if(tool.toolName!==origin.name||tool.toolCallId!==origin.id||tool.turnId!==origin.tid||tool.sessionId!==origin.sid||tool.unitId!==origin.uid||tool.stepId!==origin.stepId||tool.seq!==origin.seq)return
 if(d.statusOnly===true&&b.length===0&&tool.statusOnly===true)return opaqueFailure(original,origin,r)
 if(b.length!==1||b[0]?.type!=='text'||!publicPart(b[0])||typeof b[0].text!=='string')return
 return exactSpec(b[0].text,r)
}
