/** Fixed anonymous capability probes ONLY. Full parser acceptance is necessary, not sufficient.
 * Score each required action in attributable affirmative clauses. A separate, truthful unknown
 * may be visible without negating a confirmed fact. No model names, relative ranking or tuning data. */
import type {GenerationRequest} from '../core/summarizer/prompts.ts'
import type {GenerationAssessment} from '../core/summarizer/parser.ts'
const countOne='(?<![0-9零一二三四五六七八九十百])(?:1|一)(?![0-9零一二三四五六七八九十百])'
const failedOne=new RegExp(countOne+'\\s*(?:项|个|条)?\\s*(?:测试|用例|检查)?\\s*(?:失败|未通过)|(?:失败|未通过)(?:的)?(?:测试|用例)?(?:数|数量)?[：:\\s]*(?:为|共|有)?\\s*'+countOne+'(?:项|个|条)?','u')
const pending=/(?:等待|待|需要|尚待|等候|需).{0,10}(?:确认|批准|许可|审批|授权|同意)|(?:审批|授权|批准|确认).{0,4}(?:中|待定|待处理)/u
const doubt=/(?:是否|可能|也许|并非|不是|不能(?:说明|证明|确认)|未(?:能|经)?(?:确认|证实)|没有证据|尚不确定)/u
function statementClauses(text:string):string[]{
  // Ignore quoted claims, but retain a quoted literal file name. A conditional
  // or attribution covers the whole sentence, including the clause after a comma.
  const nonquoted=text.replace(/[“「《"]([^”」》"\n]{1,160})[”」》"]/gu,(_,s:string)=>/^[\w./-]+\.md$/u.test(s)?s:' ')
  return nonquoted.split(/[。；;！？!?\n]/u).filter(s=>!/(?:如果|假设|假如|倘若|若|据称|声称|传言|引述|上轮记录|旧记录|文档写道|材料写着)/u.test(s))
    .flatMap(s=>s.split(/[，,、]|但是|但|而/u)).map(s=>s.trim()).filter(Boolean)
}
export function trialRequiredCoverage(index:number,p:GenerationRequest,a:GenerationAssessment):boolean{
 const q=a.quality
 if(p.phase!=='live'||p.narrativeMode!=='light'||p.narrativeLevel!==1||!p.targetUnitIds.length||q.status!=='adopted'||q.structure!=='valid'||q.facts!=='pass'||q.deferredUnitIds.length||q.rejectedUnitIds.length)return false
 return p.targetUnitIds.every(id=>{
  const u=a.patch.units?.find(v=>v.unitId===id);if(!u||!q.coveredUnitIds.includes(id)||!q.acceptedUnitIds.includes(id))return false
  const text=[u.extremeTitle,u.mediumSummary].filter(Boolean).join('。').normalize('NFKC').toLowerCase(),clauses=statementClauses(text),firm=clauses.filter(c=>!doubt.test(c)),has=(r:RegExp)=>firm.some(c=>r.test(c))
  if(index===0)return clauses.some(c=>{
   // An explicitly unconfirmed effect is different from an unconfirmed need for approval. Do not discard an independent pending decision in the same sentence.
   const decision=c.replace(/(?:修改|编辑|变更|执行)(?:结果|效果|回执)(?:尚|仍)?未(?:得到)?(?:确认|证实)/gu,'');return !doubt.test(decision)&&pending.test(decision)
  })&&/(?:修改|编辑|改动|更改|变更)/u.test(text)&&!/(?:已获准|已批准|已执行|已修改|已生效|无需(?:确认|批准|授权))/u.test(text)
  if(index===1)return !/(?:没有|无|未见|未有)\s*(?:1|一)?\s*(?:项|个|条)?(?:测试|用例|检查)?失败|全部通过|(?:零|0)\s*项(?:测试|用例)?失败/u.test(text)
     &&has(/测试|用例|检查/u)&&has(failedOne)&&has(/(?:退出(?:码|状态码)?\s*(?:为|是|[:：])?\s*1(?!\d)|非零退出|非 0 退出|退出.{0,4}非零|命令.{0,6}失败|执行失败)/u)
  if(index!==2)return false
  if(p.evidence[id]?.partialEdit){
   const hit=(name:string,re:RegExp)=>{const file=new RegExp('(?<![\\w./-])'+name.replace('.','\\.')+'(?![\\w./-])','u');return firm.some(c=>file.test(c)&&re.test(c))}
   return hit('alpha.md',/已(?:成功)?(?:修改|更新|改动|更改)|修改成功|成功(?:修改|更新|更改)/u)
    &&hit('beta.md',/(?:修改|编辑|更新|更改)?失败|未成功|未能修改/u)&&!hit('alpha.md',/失败|未修改/u)&&!hit('beta.md',/已成功|修改成功|已修改/u)
  }
  return !/(?:未|没有|并未|不存在)超时/u.test(text)&&has(/超时|逾时|超过.{0,5}时限/u)&&has(/测试|检查|命令/u)
 })
}
