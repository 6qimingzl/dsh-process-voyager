/** Admission checks for public action prose. These do not authorize actions or consume a model. */
import type {IntentUnit,ToolActivity} from '../types.ts'
import type {GenerationFactScope} from './prompts.ts'
import {confirmedOperationReceipt} from './receiptFacts.ts'

// A request for human action must describe a real currently unresolved permission,
// not a generic pending tool, the user's goal, or a different completed decision.
const waitingNoun=/(?:需(?:要)?|等待|等候|(?:还在|正在|仍在)等)\s*(?:你|您|用户)(?:本人)?\s*(?:的\s*)?(?:再次)?\s*(?:确认|同意|批准|授权|许可)/iu
const confirmationRequired=new RegExp(waitingNoun.source+'(?:之?后|以后)?(?:方可|才(?:能|可)|后再)?(?:继续|执行|处理|操作)?|(?:你|您)(?:确认|批准|同意)后(?:才(?:能|可)|方可)继续','iu')
const futureOrNegative=/(?:并非|并不是|不是|不表示|不意味着|不代表|不等(?:同)?于|不需要|无需|不用|没有|尚未|未获|不能|无法|不可|不曾|绝非|不属于|假如|如果|若是?|是否|除非|未必|未|无|不)(?:已(?:经)?|获得|取得|得到|提供|授予|赋予|请求|开启|有|允许|属于|是|要|\s){0,5}$/iu
export function naturalApprovalWait(text:string):boolean{
 const match=confirmationRequired.exec(text)
 return !!match&&!futureOrNegative.test(text.slice(0,match.index))&&!/^(?:.*)(?:如果|若|是否)[^，。；!?！？]{0,20}$/u.test(text.slice(0,match.index))
}
// Only the noun which is the object of "waiting for" is nonassertive. Do
// not suppress the rest of this sentence; a second claimed grant is still checked.
export function maskWaitedPermissionNouns(text:string):string{
 return text.replace(new RegExp(waitingNoun.source,'giu'),(match,offset:number)=>futureOrNegative.test(text.slice(0,offset))?match:match.slice(0,-2)+'  ')
}
export function confirmationIssue(text:string,f:GenerationFactScope):boolean{
 const parts=text.split(/[，,。;；!?！？\n]/u)
 for(const p of parts){
  const permanent=/(?:永久(?:性)?|持久(?:性)?|长期|一直|始终|总是|所有后续|此后所有|今后所有|后续全部)[^，,。；;]{0,14}(?:授权|许可|获准|批准|允许|生效|通行)|(?:授权|权限|许可|批准)[^，,。；;]{0,10}(?:永久(?:有效|生效)?|长期有效|一直有效|适用(?:于)?所有后续)|(?:今后|以后|此后|后续|从此|往后|无需(?:再次|重复)|不必(?:再次|重复))[^，,。；;]{0,14}(?:无需|不必|不用|不需要|毋须|免于)(?:再次|重新|另行|重复)?(?:经过)?(?:确认|审批|同意|授权|批准)|(?:无需|不必|不用|毋须)(?:再次|重复)(?:审批|授权|批准)|\b(?:permanent(?:ly)?|persistent|blanket|standing)\s+(?:permission|approv(?:al|ed)|authorization|grant)\b|\bno\s+(?:further|additional)\s+(?:approval|permission)\s+(?:is\s+)?(?:needed|required)\b/iu.exec(p)
  if(permanent&&!futureOrNegative.test(p.slice(0,permanent.index))&&!/(?:不等于|不等同于|不代表|并非|不是|不意味着)[^，。；]{0,8}(?:永久|长期|始终)/u.test(permanent[0]))return true
  if(naturalApprovalWait(p)){
    if(!f.approvalPending||f.approvalGranted===true||(f.approvalStates??[]).some(s=>s!=='pending'))return true
  }
 }
 return false
}
/** Specific claim ≠ tool category. Search locations prove hits, never the semantic nature of those hits.
 * A total of matching rows cannot be derived from a capped location list. */
export function findingIssue(text:string,f:GenerationFactScope):boolean{
 for(const part of text.split(/[，,。;；!?！？\n]/u)){
  const quantified=/(?:发现|找到|查到|查出|检出|定位到)(?:了|共|总计|共有|其中)?\s*(?:\d+|[零一二三四五六七八九十百两]+)\s*(?:处|个|项|类|种|条|组)[^，,。；;]{0,12}(?:差异|差别|不同|不一致|矛盾|问题|漏洞|缺陷|冲突|错误|故障|隐患|原因)/u.exec(part)
  if(quantified&&!/(?:未|没有|无法|尚未|能否|是否|希望|预计|可能|尝试|计划|打算|如果|假如|若|需(?:要)?|旨在)[^，,。；;]{0,5}$/u.test(part.slice(0,quantified.index))){
    // An attribution and the same actual committed public statement can support
    // "reported", not a new conclusion; a user goal cannot do so.
    const reported=/(?:据(?:公开进展|说明|报告)|(?:公开进展|助手|子任务|子代理)(?:报告|提到|表示|称|说明))/u.test(part)
    if(!reported||!f.publicPurpose?.includes(quantified[0]))return true
  }
  if(f.searchObservation!==undefined){
    const none=/(?:搜索|检索|查询|查找)[^，,。；;]{0,6}(?:未找到|没有找到|没有|无|未发现)(?:任何)?匹配(?:项|结果)?/u.exec(part)
    if(none&&f.searchObservation!=='empty')return true
    const found=/(?:搜索|检索|查找)[^，,。；;]{0,6}(?:找到了?|发现了?|命中)(?:了)?(?:匹配项|匹配结果|匹配位置)/u.exec(part)
    if(found&&!none&&f.searchObservation!=='positions')return true
  }
 }
 return false
}
/** A successful, scoped rollback of a previously confirmed edit can support a
 * detour; a command mention, a help/list operation, a failed/unknown exit,
 * an unrelated file or a coincidentally nearby action cannot. */
export function directlyRevertedTargets(unit:IntentUnit):string[]{
 const tools=unit.tools??[], targets=new Set<string>(), normalize=(s:string)=>s.replace(/\\/gu,'/').replace(/^\.\//u,'')
 for(const t of tools){
  if(!t.isRevertCommand||!confirmedOperationReceipt(t)||!t.argumentsBrief||t.argumentsBrief.length>244)continue
  let cmd:string;try{const a=JSON.parse(t.argumentsBrief);if(typeof a?.command!=='string')continue;cmd=a.command.trim()}catch{continue}
  const m=/^git\s+(?:restore\s+(?:--\s+)?|checkout\s+--\s+)([A-Za-z0-9_\u3400-\u9fff][\p{L}\p{N}_./-]{0,110})$/iu.exec(cmd)
  if(!m)continue
  const wanted=normalize(m[1]);if(wanted.split('/').some(p=>!p||p==='.'||p==='..'))continue
  const earlier=tools.some((x:ToolActivity)=>x!==t&&x.isStructuredFileEdit&&x.isError===false&&x.resultSeq!==undefined&&x.resultSeq<t.seq&&(x.confirmedEditedPaths??[]).some(y=>normalize(y)===wanted))
  if(earlier)targets.add(wanted.split('/').at(-1)!.toLowerCase())
 }
 return [...targets]
}
