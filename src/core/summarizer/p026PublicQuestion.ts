/** Scope-preserving copies from an explicitly published question. The text is
 * never a source of permission, and this grammar does not recognize tasks.
 * Do not strip arbitrary introductory prose: it may negate, attribute or
 * condition the question. Keep all qualifications inside the proposition. */
import {safeSemanticText} from './semanticTypes.ts'

export type PublicQuestion={body:string;language:'zh'|'en'}
const end=(s:string)=>s.replace(/[。.!?！？]\s*$/u,'').trim()
const cnAsk=/(?:是否|有没有|能否|会不会|能不能|可否|是不是|有无)/u
const activeVerb='(?:核对|核实|验证|确认|查明|检查|判断|弄清)'
const boundHeader=new RegExp('^(?:(?:请|需要|要|还要|我们要|我们将|我会|我将|本次要|为了|目的是|目的是要)?'+activeVerb+'|[\\p{L}\\p{N}]{1,12}(?:是为了|的目的是)'+activeVerb+')(.+)$','u')
const unsafeLead=/(?:如果|除非|即使|只有|并非|并不|不是|没有|尚未|未曾|不想|不要|不需|不必|不用|原先|以前|曾经|取消|已经|已经不|不再|别人|对方|他们|她说|他说|有人|似乎|也许|可能)/u
export function explicitPublicQuestion(s:string):PublicQuestion|undefined{
 if(!safeSemanticText(s,144)||s!==s.trim())return
 const v=end(s)
 // One intact, explicit speech act only. Compound statements, embedded
 // quotations, abbreviation dots, condition prefixes, and implied goals
 // are deliberately not shortened.
 if(!v||/[。.!?！？;；,:：，、"'“”‘’「」『』（）()]/u.test(v))return
 const c=boundHeader.exec(v)
 if(c){
  const body=c[1],lead=v.slice(0,v.length-body.length)
  if(!unsafeLead.test(lead)&&!/(?:称|转述|声称|提到|据说|说法)/u.test(lead)&&cnAsk.test(body)&&Array.from(body).length>=6&&Array.from(body).length<=80)return {body,language:'zh'}
 }
 const e=/^(?:(?:please |we (?:will |need to )?|i (?:will |need to )?|the goal is to )?(?:check|verify|confirm|determine|find out)) (whether .+)$/iu.exec(v)
 if(e&&e[1].length<=110&&e[1].length>=12)return {body:e[1],language:'en'}
}
export function limitedPublicReport(s:string):boolean{
 if(!safeSemanticText(s,144))return false
 const v=end(s)
 return /^(?:(?:目前|本次|这次|至今|到目前为止|我们|我)?(?:只|仅)(?:核对|检查|测|复核|验证|比较|看到|看过|记录|检查过|采集|拿到|覆盖)|(?:so far[, ]+)?(?:we|i) (?:have )?only (?:checked|tested|verified|compared|observed|covered|recorded)\b)/iu.test(v)&& !/[?？]/u.test(s)
}
export function localQuestionSummary(q:PublicQuestion):{zh:string;en:string}{
 return q.language==='zh'?{zh:'还不能确认'+q.body+'。',en:'The stated question is still open: “'+q.body+'”.'}:{zh:'仍未解决的原问题是：“'+q.body+'”。',en:'It is still unclear '+q.body+'.'}
}
export function proposedComparison(q:PublicQuestion,_report:string,asked:string,reported:string){
 return {zh:'原问题是“'+q.body+'”。公开说明只提到“'+reported+'”；能否据此判断“'+asked+'”的情况，还要核对。',en:'The open question is “'+q.body+'”. The public update is limited to “'+reported+'”; whether it applies to “'+asked+'” still needs checking.'}
}


export type EvidenceSpan={start:number;end:number;text:string}
type NamedComparison={asked:EvidenceSpan;reported:EvidenceSpan}
/** Exact spans, not a model's assertion that two conditions are opposite. At
 * least two open questions must share the same explicit grammatical subject.
 * Separate the subject from each intact temporal/conditional modifier; no
 * English translation, entity guessing or arbitrary substring selection. */
export function conditionContrast(allQuestions:readonly string[],question:string,report:string):NamedComparison|undefined{
 const qs=allQuestions.map(explicitPublicQuestion),q=explicitPublicQuestion(question)
 if(!q||q.language!=='zh'||qs.some(x=>!x||x.language!=='zh')||!limitedPublicReport(report))return
 const body=/^(?:(?:目前|本次|这次|至今|到目前为止|我们|我)?(?:只|仅)(?:核对|检查|测试|复核|验证|比较|记录|采集|覆盖)(?:了|过)?)((?:[\p{L}\p{N}]{4,100}))$/u.exec(end(report))?.[1]
 if(!body)return
 const xs=[body,...qs.map(x=>x!.body)]
 let stem=xs[0];for(const x of xs.slice(1)){let k=0;while(k<stem.length&&stem[k]===x[k])k++;stem=stem.slice(0,k)}
 stem=stem.replace(/[在当于仅只未不没]$/u,'')
 if(Array.from(stem).length<3||!/^[\p{Script=Han}\p{N}]+$/u.test(stem))return
 const a=q.body.slice(stem.length),b=body.slice(stem.length)
 const ends='(?:的时候|之时|之前|之后|期间|情况下|过程中|以后|以前|时|前|后)'
 const asked=new RegExp('^([\\p{L}\\p{N}]{1,25}?'+ends+')'+cnAsk.source+'[\\p{L}\\p{N}]{2,45}$','u').exec(a)?.[1]
 const observed=new RegExp('^([\\p{L}\\p{N}]{1,25}?'+ends+')的[\\p{L}\\p{N}]{2,45}$','u').exec(b)?.[1]
 // This is a duplicate-suppression key only; it never alters a source span
 // or proves broad semantic equivalence. Never fold negation, a number,
 // a unit, 'until/as of', before/after or during/after into one another.
 const comparisonKey=(value:string)=>value.normalize('NFKC').replace(/^(?:在|当|于)(?=.{2,})/u,'')
   .replace(/(?:之前|以前)$/u,'前').replace(/(?:之后|以后)$/u,'后').replace(/(?:的时候|之时)$/u,'时')
 if(!asked||!observed||comparisonKey(asked)===comparisonKey(observed))return
 const span=(txt:string,part:string)=>{const start=txt.indexOf(part);return start<0||start!==txt.lastIndexOf(part)?undefined:{start,end:start+part.length,text:part}}
 const s=span(question,asked),t=span(report,observed);if(!s||!t)return
 return {asked:s,reported:t}
}
export function statesReceiptOutcome(q:PublicQuestion){
 const s=q.body
 return /退出|回执|用例|退出码|通过数|(?:运行|执行|命令|进程|测试).{0,12}(?:结束|终止|成功|失败|返回|开始|完成|重跑|重试)|(?:已经|终于|是否|能否)(?:结束|终止|完成|通过|失败|成功|重跑|重试)|\b(?:exit(?:ed)?|receipt|status code|test count|(?:process|command|test run).*(?:end|finish|fail|pass|return|complete))\b/iu.test(s)
}
