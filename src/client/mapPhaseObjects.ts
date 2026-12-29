import type {ActionMeaning} from './actionMeaning.ts'
import {safePublicTarget} from '../core/fileOutcome.ts'

type Lang='zh'|'en'
type Category='read'|'search'
type ObjectLabel={key:string;label:string}
const plainName=(s:string)=>s.length>0&&Array.from(s).length<=45&&s.trim()===s&&s!=='.'&&s!=='..'&&/^[\p{L}\p{N}_. -]+$/u.test(s)&&safePublicTarget(s)
const width=(s:string)=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0)

/** A map caption may cite only a public label already present in both local
 * renderings of the same scoped, confirmed fact. Do not read a tool argument,
 * log, model suggestion, private grant, or guess purpose from a filename.
 * Unknown/changed/redacted sentence shapes stay unnamed, not reconstructed. */
function objects(a:ActionMeaning,category:Category,turn:number):{items:ObjectLabel[];partial:boolean}{
 const o=a.outcome,ref=o?.ref,none={items:[],partial:true}
 if(!o||a.category!==category||a.priority!=='normal'||a.memberCount!==1||a.callIds.length!==1||o.source!=='fact'||o.certainty!=='confirmed'||!ref||ref.turnIndex!==turn||!ref.turnId||ref.unitId!==a.unitId||ref.callIds?.length!==1||ref.callIds[0]!==a.callIds[0])return none
 if(category==='read'){
  if(o.code!=='read-confirmed'||!o.text.startsWith('已查看 '))return none
  const label=o.text.slice(4)
  // A collision may cause a suffix such as client/index.ts. Preserve the
  // exact disambiguated name in its original action; never flatten two
  // ambiguous files to a single basename in the fold.
  return plainName(label)&&o.textEn==='Viewed '+label?{items:[{key:label,label}],partial:false}:none
 }
 if(o.code!=='search-locations'||!o.text.startsWith('找到 '))return none
 const raw=o.text.slice(3),more=raw.endsWith(' 等位置'),locs=(more?raw.slice(0,-4):raw).split('、')
 if(!locs.length||locs.length>3||o.textEn!=='Found '+locs.join(', ')+(more?' and more':''))return none
 const items:ObjectLabel[]=[];let partial=more
 for(const loc of locs){
  // Both core strings already contain the relative public reference. In
  // the fold publish only its basename and line, not directory components.
  const m=/^((?:[\p{L}\p{N}_.-]+\/)*)([\p{L}\p{N}_.-]+):([1-9]\d{0,7})$/u.exec(loc)
  if(!m||loc.length>90||!safePublicTarget(loc)||m[1].split('/').some(k=>k==='..'||k==='.')||!plainName(m[2])){partial=true;continue}
  items.push({key:loc,label:m[2]+':'+m[3]})
 }
 return {items,partial}
}

/** Include at most two complete, distinguishable public labels. A repeated
 * read is not two different files; a hidden/ambiguous object does not acquire
 * a name. Never infer a causal relationship or a substantive search finding. */
export function routinePhaseLabel(category:Category,turn:number,actions:Iterable<ActionMeaning>,lang:Lang,partial=false,empty?:string):string{
 const labels=new Map<string,string|null>();
 for(const a of actions){const x=objects(a,category,turn);partial ||= x.partial
  for(const {label,key} of x.items){if(!labels.has(label))labels.set(label,key);else if(labels.get(label)!==key){labels.set(label,null);partial=true}}
 }
 const all=[...labels].flatMap(([label,key])=>key!==null?[label]:[])
 if(!all.length)return empty!==undefined?empty:lang==='en'?(category==='read'?'Review supporting files':'Find relevant locations'):(category==='read'?'查阅相关资料':'查找相关位置')
 const shown=all.slice(0,2);if(shown.length===2&&width(shown.join(' '))>52)shown.pop()
 const extra=all.length>shown.length,zh=lang==='zh'
 const names=zh?shown.map(n=>'「'+n+'」').join('和'):shown.join(' and ')
 if(category==='read'){
  if(partial)return zh?'查阅文件（含'+names+'）':'Reviewed files, including '+names
  return zh?'已查看'+names+(extra?'等文件':''):'Reviewed '+(extra?'files including ':'')+names
 }
 if(partial||extra)return zh?'检索命中位置，包括'+names:'Search matches include '+names
 return zh?'在'+names+'找到匹配':'Found matches at '+names
}

