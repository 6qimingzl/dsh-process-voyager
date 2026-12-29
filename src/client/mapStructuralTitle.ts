import type {FishboneNode} from '../core/fishbone.ts'
import {normalizeFishboneTitle,fillTemplate} from './escapeStack.ts'
type T=(key:string)=>string
const baked:Record<string,string>={'起点':'start','需要你确认':'capsule.confirm','已中止':'goal.aborted','未完成':'goal.failed','本轮完成':'goal.done','重试中':'capsule.retrying','当前目标 · 进行中':'goal.running'}
/** Only product-owned structural anchors get translated. A user's visible
 * text or a model's words must not be silently translated as a system status. */
export function mapStructuralTitle(n:Pick<FishboneNode,'kind'|'unitIds'|'turnIndex'|'unresolvedAtEnd'>|undefined,title:string,t:T):string{
 if(!n||n.unitIds.length)return title
 if(n.kind==='goal'&&title==='本轮完成'&&n.unresolvedAtEnd){
  return fillTemplate(t(n.unresolvedAtEnd===1?'goal.checkOne':'goal.checkMany'),{n:n.unresolvedAtEnd})
 }
 if((n.kind==='start'&&title==='起点')||n.kind==='goal'&&Object.hasOwn(baked,title))return t(baked[title])
 if(n.kind==='topic_reset'){
  if(title==='新话题起点')return t('newTopic')
  if(title==='新话题起点 · 第 '+n.turnIndex+' 轮')return t('newTopic')+' · '+fillTemplate(t('scope.turn'),{n:n.turnIndex})
 }
 return n.kind==='waypoint'?normalizeFishboneTitle(title,t):title
}
