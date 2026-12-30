import {StepList} from './StepList.tsx'
import * as React from 'react'
import {phaseHeadline,phaseOutcome,AcceptedMapText,type MapReader,type MapLang} from './FishboneMeaning.tsx'
import {fishbonePathKind,type FishboneNode,type FishboneFilter} from '../../core/fishbone.ts'
import type {ScopedResult} from '../../core/turnScope.ts'
import type {SummaryLevel} from '../../core/types.ts'
import {fishboneNodePresentation,fishboneNodeReceiptStatusKey,fishboneNodeUsesAiPresentation} from '../../core/fishboneView.ts'
import {mapStructuralTitle} from '../mapStructuralTitle.ts'
import {fillTemplate,normalizeFishboneTitle} from '../escapeStack.ts'
import {roleLabel,type T} from './parts.tsx'
import {nodeErrorReviewItems,errorReviewDisplayTitle,errorReviewRecoveryLabel} from './FishboneTab.tsx'
type Fold={id:string;label:string;aria:string;expanded:boolean}
type Props={substeps?:(n:FishboneNode)=>readonly string[]|undefined;storyProposal?:(n:FishboneNode)=>string|undefined;storyNode?:(n:FishboneNode)=>string|undefined;readMeaning?:MapReader;phaseForTurn?:(n:number)=>string;terminalCompletion?:{nodeId:string;text:string};mapLang?:MapLang;result:ScopedResult;nodes:FishboneNode[];selected:string|null|undefined;located:string|null|undefined;factsOnly:boolean;level:SummaryLevel;t:T;filter:FishboneFilter;onSelect:(id:string)=>void;folds:Fold[];onFold:(id:string)=>void}
/** Same scoped model, same ids, same selected detail / evidence. This component is presentation only. */
export function TurnRouteList({substeps,storyNode,storyProposal,readMeaning,phaseForTurn,terminalCompletion,mapLang='zh',result,nodes,selected,located,factsOnly,level,t,filter,onSelect,folds,onFold}:Props){
 const hit=new Set(result.hitIds),folded=new Map(folds.map(f=>[f.id,f])),allErrors=filter==='error'?nodes.flatMap(n=>nodeErrorReviewItems(n)):[]
 const grouped=new Map<number,FishboneNode[]>();for(const n of nodes){const group=grouped.get(n.turnIndex)||[];group.push(n);grouped.set(n.turnIndex,group)}
 const route=result.shown.map(s=>({idx:s.turnIndex,id:s.turnId,label:fillTemplate(t('map.turn'),{n:s.turnIndex}),count:result.counts[s.turnId]||0}))
 if(grouped.has(0))route.unshift({idx:0,id:'',label:t('map.origin'),count:0})
 return <>{route.map(({idx,id,label,count})=>{
  const group=(grouped.get(idx)||[]).slice().sort((a,b)=>(filter==='all'?0:Number(hit.has(b.id))-Number(hit.has(a.id)))||a.order-b.order)
  return <section key={idx} data-route-turn={id||'start'} className="dsv-route-turn" aria-label={label}>
   <div className="dsv-route-turn-head"><strong>{label}</strong>{idx>0?<small>{fillTemplate(t('scope.count'),{n:count})}</small>:null}</div>
   {idx>0&&phaseForTurn?.(idx)?<p className="dsv-map-phase-summary">{phaseForTurn(idx)}</p>:null}
   {group.length?<ol className="dsv-route-list-items">{group.map(n=>{
     const pres=fishboneNodePresentation(n,level,factsOnly),item=filter==='error'?nodeErrorReviewItems(n)[0]:undefined
     const reading=readMeaning?.(n)
     const storyTitle=storyNode?.(n),proposal=storyProposal?.(n)
     const title=item?errorReviewDisplayTitle(item,allErrors):storyTitle||phaseHeadline(reading,mapLang)||(n.unresolvedAtEnd?mapStructuralTitle(n,pres.title||n.title,t):normalizeFishboneTitle(pres.title||n.title,t))
     const status=n.unresolvedAtEnd?t('goal.ended'):item?errorReviewRecoveryLabel(item,t):phaseOutcome(reading,mapLang)||t(fishboneNodeReceiptStatusKey(n)??('map.status.'+n.status))
     const fromAi=!item&&fishboneNodeUsesAiPresentation(n,factsOnly),fold=folded.get(n.id)
     const final=terminalCompletion?.nodeId===n.id?terminalCompletion.text:undefined
     const glyph=n.kind==='start'?'○':n.kind==='waypoint'?'◆':n.kind==='topic_reset'?'◎':n.kind==='goal'?'◉':n.isBranch?'↳':fishbonePathKind(n)==='chronology'?'○':'●'
     return <li key={n.id}><button type="button" className={'dsv-node dsv-route-row'+(selected===n.id?' is-selected':'')} data-node-id={n.id} data-result-kind={hit.has(n.id)?'hit':'context'} data-result-turn-id={id||undefined}
       data-path-kind={fishbonePathKind(n)} data-route-branch={n.isBranch} data-role={n.role} data-status={n.status} data-kind={n.kind} data-located={located===n.id}
       data-route-source={fromAi?'ai':'facts'} title={final?(mapLang==='en'?'Turn summary: ':'本轮小结：')+final:title} aria-pressed={selected===n.id} onClick={()=>onSelect(n.id)}>
       <span className="dsv-route-role" aria-hidden="true">{glyph}</span><span className="dsv-route-body"><span className="dsv-route-row-title" data-map-final-entry={final?'':undefined}>{proposal?<span data-story-list-proposal="" dir="auto">{proposal}</span>:final||title}</span>
       {!item&&<StepList steps={substeps?.(n)}/>}
       <span className="dsv-route-meta">{filter!=='all'?<span>{t(hit.has(n.id)?'map.hit':'map.context')}</span>:null}
        {n.kind==='unit'&&!storyTitle&&status!==title?<span>{status}</span>:null}{proposal&&n.tools?.some(r=>r.commandReceiptState==='failed'||r.operationReceiptState==='failed')?<span>{mapLang==='en'?'Errors recorded':'有报错'}</span>:null}
        {!factsOnly && n.kind==='unit' && fishbonePathKind(n)!=='chronology'?<span>{roleLabel(t,n.role)}</span>:null}
        {n.kind==='unit'||n.kind==='waypoint'?<span className="dsv-route-source">{t(fromAi?'map.ai':'map.fact')}</span>:null}
        {located===n.id?<span>{t('map.located')}</span>:null}</span>{!storyNode&&hit.has(n.id)&&reading&&!factsOnly?<AcceptedMapText readings={[reading]} lang={mapLang} level={level}/>:null}</span></button>
       {fold?<button className="dsv-btn dsv-route-fold" type="button" data-route-fold={n.id} aria-expanded={fold.expanded} aria-label={fold.aria} onClick={()=>onFold(n.id)}>{fold.label}</button>:null}
       </li>})}</ol>:<p className="dsv-route-empty-turn">{t('map.emptyTurn')}</p>}
  </section>})}</>
}
