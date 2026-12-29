import type {AcceptedUnitReading} from './acceptedUnitReading.ts'
import type {SessionJourney} from '../core/types.ts'

// Only call inside the existing, live authorization branch of a quotation.
// No lookup, caching or inferred link from an assistant statement to a tool.
type Beat={role:string,text:string}
const change=/(?:改为|改用|改成|转为|转向|换成|不再采用|决定采用|重新选择|放弃|不采用|改走)/u
const obstacle=/(?:失败|受限|不兼容|无法|被.{0,18}拦住|超时|被拒绝|缺少|冲突|报错|不支持|打不开|不可用)/u
const finding=/(?:确认|查出|发现|问题|核对|核验|复核|排查|对照|检查|比较|定位|验证|偏差|遗漏|异常|差异|不一致|重复|偏高|偏低|不足|超出|可疑)/u
const next=/^(?:接下来|下一步|随后|然后|我(?:们)?(?:会|先|打算|准备|计划|将)|准备|计划|打算|将|先|拟|后续|为此|因此|所以|于是|[^，。：；]{1,12}会(?:把|将|用|改|先|再))/u
const consequence=/^(?:这样(?:做)?(?:就|既|能|可以|可|有助于|避免|会|才能)|目的(?:是|在于)|为的是|好处是|原因是)/u
const unsure=/(?:并没有|没有改|没改|未改|不改|不会改|拒绝改|尚未改|无需改|不准备|原计划|曾计划|曾打算|取消|不打算|不该|不应|不要|若|暂定|暂且|能否|视情况|有待确认|建议|比如|反例|看似|似乎|不确定|如果|假如|倘若|也许|要是|一旦|只有|除非|否则|假设|假定|尚未决定|还没决定|没有决定|不能确定|原以为|误以为|并非|不代表|不意味着|并不|不一定|未必|是否|据称|据说|声称|转述|提到|指出|原话|引用|示例|举例|例如|(?:他说|她说|用户说|对方说)|更正|撤回|推翻|实际上|其实|误判|并未|不是|不能据此|不排除)/u
const contrast=/^(?:不过|然而|但|也|相反|而|却|事实上|可惜|只是|反而|同时)/u
// A completed turn can contain a progress update written before later
// operations. Preview a short, self-contained observation, never the plan,
// and never under an authoritative status heading.
export function earlierObservation(s:string){
 if(!s||s.length>180||unsure.test(s)||/[“”「」『』？！?!\n]/u.test(s))return
 const m=/^([^，；。：:]{5,30}(?:结果一致|出现差异|仍有差异|存在差异|仍有偏差|仍未解决|无法复现|未能复现))。(?:现在我|接下来我|下一步我|我会|我准备)([^。]{4,110})。$/u.exec(s)
 if(!m||!/(?:写入|记录|整理|汇总|清理|生成|撰写|保存|导出)/u.test(m[2])||/[但却仅仍未没不]|失败|错误|更正|纠正|例外|问题|风险|限制|除外|条件|局部有效|范围仅|撤销|撤消|纠错|遗漏|矛盾|推断|相反|因为|以为|可能|假设/u.test(m[2])||
    /(?:可能|预测|预计|计划|以为|希望|确保|为了|要求|需要|仍需|要让|待确认|听说|通知|假定|理论|称|说|打算|应该|想要)/u.test(m[1]))return
 // Avoid a broad completion claim where the check result alone
 // is more useful than a simultaneous 'draft done' observation.
 return m[1].replace(/^(?:定稿|草稿|初稿|文档|报告|测试|构建|导出|渲染)已(?:经)?完成且(?=.{2,16}结果一致$)/u,'')
}
function frame(s:string){
 // Keep the check scope but skip non-substantive prefaces. Quantities
 // attached to the objects themselves are never removed.
 const m=/^((?:再次|最后|量化|放大|交叉|初步|边界|兼容性|性能|布局|缩略图)?(?:检查|复核|验证|核验|排查|对照))(?:发现(?:了)?(?:一个|一处|以下)?(?:新的|明显的|关键的|主要的)?(?:边界|兼容性|性能|布局|显示)?(?:问题|异常|差异)|(?:发现|放大|暴露)(?:了)?[一二两三四五六七八九十0-9]+个问题|后，我(?:先)?(?:盯住|发现|留意到)[一二两三四五六七八九十0-9]+处可疑点|(?:还)?(?:带来|得到|想到)(?:了)?一个(?:更[\p{Script=Han}]{1,4}的|新的?)?方案)：(.+)$/u.exec(s)
 if(!m)return {text:s}
 return {scope:m[1],text:m[2],suspect:s.includes('可疑点：')}
}
function compact(s:string){
 return s.replace(/^我(?=先|准备|打算|计划)/u,'').replace(/^接下来进入([^，。：]{2,12})：/u,'$1：')
}
// Split only explicit grammatical links. Two adjacent actions alone never
// establish why a plan changed. Preserve modality in the actual clause.
function statedLink(s:string):Beat[]|undefined{
 if(/[“”]|(?:也许|可能|不能|不该|不应|不想|尚未|还没|未曾|并不|尚无|无法确定|不是因为|并没有)/u.test(s))return
 const purpose=/^为了([^，。；]{4,46})，((?:我(?:们)?|先|计划|准备|将|决定|改用|改为|这次|本轮).{4,74})。$/u.exec(s)
 if(purpose)return [{role:'目的',text:purpose[1]+'。'},{role:'做法',text:compact(purpose[2])+'。'}]
 const turn=/^(?:因为|由于)?([^，；。]{4,54})[，；]((?:所以|因此|于是|为此|因而)(?:我(?:们)?)?[^。；]{4,72})。$/u.exec(s)
 if(turn&&change.test(turn[2])&&(obstacle.test(turn[1])||finding.test(turn[1])||/^(因为|由于)/u.test(s))){
  return [{role:'调整原因',text:turn[1]+'。'},{role:'方案调整',text:turn[2].replace(/^(所以|因此|于是|为此|因而)/u,'')+'。'}]
 }
}
export function progressBeats(s:string):Beat[]|undefined {
 if(!s||s.length<18||s.length>220||!s.endsWith('。')||/[?!！？\n\r…「」『』"'【】]/u.test(s)||unsure.test(s))return
 // An embedded method name is fine, a quoted statement is not.
 if(/[“”]/u.test(s)&&!/^([^“”]*)[让使]“[^“”。，；：]{2,32}”的(?:结论|说法)[^“”]*$/u.test(s)&&!/^([^“”]*)(?:改成|改用|改为)“[^“”。，；：]{2,32}”[^“”]*$/u.test(s))return
 const parts=s.slice(0,-1).split('。')
 if(parts.length===1)return statedLink(s)
 if(parts.length>3||parts.some(t=>!t.trim()||t.length>138))return
 const [first,last]=parts.slice(-2)
 if(contrast.test(last)||contrast.test(first)||/(?:避免|防止|以免|担心|预防|未发现|没有发现|未遇到|未出现|并未|没有出现|不再出现|不会|不能说|尚无|没有证据|曾经以为)/u.test(first))return
 // An optional introductory success sentence must stand on its own.
 // Never elide a risk, comparison, limitation, condition or source.
 if(parts.length===3&&(!/^[\p{L}\p{N} ]{1,12}已(?:经)?(?:真实)?(?:渲染|生成|写入|保存|导出|打开|加载|完成)[：，]/u.test(parts[0])||
    /[不无未没只但却仍暂待或错否缺限疑较可需因若偏]|失败|问题|异常|不足|警告|差异|风险|不能/u.test(parts[0])||
    !/^(?:[^，。]{0,8}(?:检查|复核|核验|排查|对照)(?:后|时)?[，：]|发现)/u.test(first)))return
 let left='',right=''
 if(change.test(first)&&consequence.test(last)&&!/(?:可能|考虑|打算|可选|建议|尚未|还没)/u.test(first)){
  left='换个做法';right=last.startsWith('原因是')?'原因':'为什么'
 }else if(next.test(last)){
  left=obstacle.test(first)&&!/(?:已解决|修复了|已恢复|不再|没有|未发现|没发现|排除|无需)/u.test(first)?'遇到的限制':/(?:发现|问题|错误|可疑|差异|不一致|异常|不足|超出|偏低|偏高)/u.test(first)&&!/已(?:解决|修复|恢复)/u.test(first)?'检查发现':/(?:已|能够|结果)/u.test(first)?'当时的进展':''
  if(!left||/^(?:先前|随后发现|然后发现|接下来发现)/u.test(last))return
  right=change.test(last)?'调整计划':/(?:核对|核验|检查|比较|再看|先看|复核|验证)/u.test(last)?'接着核对':'下一步'
  if(/^(?:因此|所以|于是|为此)/u.test(last))right=change.test(last)?'方案调整':'后续做法'
 }else return
 const head=frame(first)
 if(head.text.length<5||last.length<4)return
 let detail=head.text,follow=compact(last)
 if(head.scope)left=head.scope+(head.suspect?'的疑点':left==='换个做法'?'后的调整':'')
 // A quoted replacement plus a stated benefit already identifies the
 // speaker's purpose. Keep a second benefit whenever it adds a constraint.
 const swap=/^不用([^，。；]{2,30})，而是把([^，。；]{1,16})改成(“[^”]{2,32}”)，((?:等价)?保留[^，。；]{2,28})$/u.exec(detail)
 if(swap&&/^这样既能[^。]+，又能/u.test(follow)&&!/[不无非未没假若但仅]/u.test(swap.slice(1).join('')+follow)){
  detail='不用'+swap[1]+'，'+swap[2]+'改用'+swap[3]
  follow=swap[4]+'，'+follow.replace(/^这样既能/u,'还能').replace(/，又能/u,'，并能')
 }
 if(right==='接着核对'&&/^(?:接下来|我会把|我将把|计划把|准备把|先改)/u.test(follow))right='下一步'
 return [{role:left,text:detail+'。'},{role:right,text:follow+'。'}]
}

// Do not merge model claims, pool call IDs or use prior text as the reason
// for a later action. Keep both original evidence buttons and source strings.
export function progressReadings(lines:AcceptedUnitReading[],j:SessionJourney){
 const last=lines.at(-1),prev=lines.at(-2),one=lines.slice(-1),turn=j.turns.at(-1)
 if(!last||!prev||!turn||prev.turnId!==last.turnId||turn.turnId!==last.turnId||prev.turnIndex!==turn.turnIndex||
   last.turnIndex!==turn.turnIndex||prev.unitId===last.unitId||prev.text===last.text||
   last.text.length+prev.text.length>136||last.text.includes(prev.text.replace(/。$/u,''))||
   !prev.callIds.length||!last.callIds.length||prev.callIds.some(id=>last.callIds.includes(id))||
   !(obstacle.test(prev.text)||finding.test(prev.text))||!(change.test(last.text)||next.test(last.text))||
   unsure.test(last.text)||unsure.test(prev.text))return one
 const at=turn.units.findIndex(u=>u.unitId===last.unitId),a=turn.units[at-1],b=turn.units[at]
 if(!a||!b||at!==turn.units.length-1||a.unitId!==prev.unitId||a.turnId!==turn.turnId||b.turnId!==turn.turnId||
    a.sessionId!==j.sessionId||b.sessionId!==j.sessionId||!a.seqRange||!b.seqRange||a.seqRange[1]>=b.seqRange[0]||
    !a.endedAt||!Number.isSafeInteger(a.seqRange[1])||!Number.isSafeInteger(b.seqRange[0])||
    prev.coveredSeq!==j.latestSeq||last.coveredSeq!==j.latestSeq||a.hasUserWait||b.hasUserWait||j.pendingConfirmation||
    [a,b].some(u=>u.tools?.some(t=>t.intentCategory==='subagent'))||
    (turn.publicUserGoal?.seq??0)>a.seqRange[0])return one
 // A shared named object or an explicit backward reference is required.
 const names=(s:string)=>s.match(/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+/gu)??[]
 const current=new Set<string>(names(last.text))
 const sameObject=names(prev.text).some(x=>current.has(x))
 const refersBack=/^(?:按公开说明[，,]|据公开说明[，,])?(?:因此|为此|于是|所以|针对(?:这个|上述|该)|为解决(?:这个|上述|该))/u.test(last.text)
 if(!sameObject&&!refersBack)return one
 if(current.size&&names(prev.text).length&&!sameObject)return one
 return [prev,last]
}

export function repeatedRead(title:string,detail:string){
 const name=/^已查看「([^「」\n]{1,80})」$/u.exec(title)?.[1]
 return !!name&&detail==='已查看 '+name
}
