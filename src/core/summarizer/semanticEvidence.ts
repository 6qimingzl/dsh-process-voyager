import type {GenerationFactScope} from './prompts.ts'
import {privateProse} from '../redact.ts'
import {isSubstantive,qualityText} from './textQuality.ts'

export type EvidenceKind='activity'|'result'|'purpose'|'reported'|'goal'
export type SemanticClause={kind:Exclude<EvidenceKind,'goal'>;text:string;ref:string}
export type SemanticCard={kind:EvidenceKind;text:string;ref:string;scope:GenerationFactScope}
export type SemanticGateResult={text:string;issue?:undefined}|{text?:undefined;issue:string}

// Deliberately narrow: a deterministic entailment bound, not a semantic judge.
// The caller resolves the random source reference in THIS action and supplies a
// fact scope captured for THAT receipt. Goals contextualize; they never prove
// findings. "reported" must remain explicitly attributed all the way to the UI.
// We only normalize ordinary presentation equivalents. Never compare word sets:
// keeping all words while swapping payer/payee, cause/result or negation is unsafe.
const equivalent:Array<[RegExp,string]>=[
 [/目前正在|当前正在|现正/gu,'正在'],
 [/还没有|仍然没有|仍没有|尚没有/gu,'尚无'],
 [/没有收到回执|尚无收到回执|尚无收到结果|尚未收到回执|尚未收到结果|还没收到结果|还没收到回执|尚无回执/gu,'尚无回执'],
 [/已(?:经)?确认(?:修改|改动)|已(?:经)?(?:修改|改动)了?|确认已经修改/gu,'已修改'],
 [/已经(?:查阅|查看)过了?|已(?:经)?(?:查阅|查看)了?|查阅了|查看了/gu,'已查看'],
 [/改动失败|修改未成功|未能修改/gu,'修改失败'],
 [/已返回错误回执|返回了错误回执|返回错误回执/gu,'返回错误回执'],
 [/需要再次核对|仍需再次核对/gu,'需再次核对'],
 [/为了(?=[\p{L}\p{N}])|目的是(?:要)?/gu,'为了'],
]
const fwNumbers:Readonly<Record<string,string>>={零:'0',一:'1',两:'2',二:'2',三:'3',四:'4',五:'5',六:'6',七:'7',八:'8',九:'9',十:'10'}
const spaceBetweenHan=/([\p{Script=Han}\uE000-\uF8FF])\s+(?=[\p{Script=Han}\uE000-\uF8FF])/gu
function normalize(s:string,card:SemanticCard,tokens:string[]):string{
 let v=s.normalize('NFKC').trim().replace(/[。.!！]+$/u,'').trim()
 // User-visible names are opaque. Do not rewrite verbs/numbers inside names.
 for(let i=0;i<tokens.length;i++)v=v.split(tokens[i]).join(String.fromCharCode(0xE040+i))
 v=v.replace(spaceBetweenHan,'$1').replace(/\s+/gu,' ').trim()
 for(const [re,to] of equivalent)v=v.replace(re,to)
 if(card.scope.pending)v=v.replace(/还在等(?:待)?(?:结果|回执)|正在等(?:待)?(?:结果|回执)|在等(?:结果|回执)/gu,'尚无回执')
 v=v.replace(/(?<![零一二两三四五六七八九十\d])([零一二两三四五六七八九十])(?=\s*[项处次个组份条])/gu,(_,n:string)=>fwNumbers[n]??n)
 return v.replace(/([\p{Script=Han}])\s+(?=\d+\s*[项处次个组份条])/gu,'$1').replace(/(第|\d)\s+(?=\d|[项处次个组份条])/gu,'$1').replace(/([\uE040-\uF8FF])\s+|\s+([\uE040-\uF8FF])/gu,(_,a?:string,b?:string)=>a||b||'')
}
// A simple predicate/object reversal is allowed for one object, but never for
// multiple actors, coordinated findings, conditions, or free-form relationships.
const terminalPred='(?:已确认修改|已修改|修改失败|已查看|返回错误回执)'
function unary(text:string):string|undefined{
 const pre=new RegExp('^('+terminalPred+')(.*)$','u').exec(text),post=new RegExp('^(.*?)('+terminalPred+')$','u').exec(text)
 const op=pre?.[1]??post?.[2],obj=(pre?.[2]??post?.[1]??'').trim()
 if(!op||!obj||/[,，、;；:：?？!！若如但且或因所以后前再待未没有不无已]/u.test(obj))return
 // Only host-pinned file/object names get order flexibility. Never license
 // arbitrary added or reordered natural-language subjects.
 if(!/^[\uE040-\uF8FF]$/u.test(obj))return
 return op+':'+obj
}
function visibleCardTokens(card:SemanticCard):string[]{
 const f=card.scope, tx=card.text.normalize('NFKC')
 const seen=[...(f.confirmedFiles??[]),...(f.failedFiles??[]),...(f.unconfirmedFiles??[]),...(f.knownErrorCodes??[]),...(f.recoveredTargets??[]),
  ...(tx.match(/[A-Za-z\d_-][A-Za-z\d_./-]*\.[A-Za-z][A-Za-z\d_-]{0,12}\b/gu)??[])]
 return [...new Set(seen.flatMap(x=>[x.replace(/\\/gu,'/'),x.split(/[/\\]/u).at(-1)??'']).filter(x=>x.length>0&&x.length<=160&&tx.includes(x)))].sort((a,b)=>b.length-a.length).slice(0,64)
}
const badControl=/[\p{Cc}\p{Cf}\p{Co}]/u
const body=(v:string)=>v.trim().replace(/[。.!！？?]+$/u,'').trim()
export function validateEvidenceClause(clause:SemanticClause,card:SemanticCard,limit=100):SemanticGateResult{
 if(!card||!clause||typeof card.ref!=='string'||!card.ref||card.ref!==clause.ref||card.kind==='goal'||card.kind!==clause.kind||
 !['activity','result','purpose','reported'].includes(clause.kind)||!card.scope)return {issue:'evidence-scope'}
 if(typeof clause.text!=='string'||typeof card.text!=='string'||!Number.isInteger(limit)||limit<1||limit>256||
  !body(clause.text)||!body(card.text)||Array.from(clause.text).length>limit||Array.from(card.text).length>512||
  badControl.test(clause.text)||badControl.test(card.text))return {issue:'evidence-shape'}
 if(privateProse(clause.text)||privateProse(card.text))return {issue:'internal-field-leak'}
 // One claim, one witness. Keep ? vs statement; do not remove a source's
 // qualifier by accepting an excerpt. Reject compound bundles instead of
 // treating their last operation as proof of everything said in the first.
 if(/[。！？?!；;]/u.test(body(clause.text))||/[。！？?!；;]/u.test(body(card.text))||
 /[？?]\s*$/u.test(clause.text)!==/[？?]\s*$/u.test(card.text))return {issue:'evidence-atomicity'}
 const text=clause.text.trim()
 const quality=qualityText(text,limit,card.scope,new Set())
 if(quality.issue||!quality.text||!isSubstantive(quality.text))return {issue:quality.issue??'no-action-information'}
 const tokens=visibleCardTokens(card),given=normalize(card.text,card,tokens),answer=normalize(text,card,tokens)
 const u=unary(given)
 if(given!==answer&&(!u||u!==unary(answer)))return {issue:'evidence-not-entailed'}
 return {text}
}
