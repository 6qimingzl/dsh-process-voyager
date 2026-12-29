import type {FishboneLayoutBox} from '../core/fishboneLayout.ts'
import type {StageReceipt} from './mapPhaseLandmarks.ts'
import type {MapReading} from './components/FishboneMeaning.tsx'
export type LeafBox={x:number;y:number;w:number;h:number}
export type ReceiptLeaf={scope:string;owner:string;r:StageReceipt;box:LeafBox;wire:string;more:number}
/** Pure placement of evidence handles only, not new action nodes. A fork means
 * these calls belong to the selected work group, never that a causal decision
 * was verified or that a reply completed the parent. No inferred links. */
export function layoutDelegationLeaves(readings:readonly MapReading[],boxes:ReadonlyMap<string,FishboneLayoutBox>,width:number,height:number):ReceiptLeaf[]{
 const placed:ReceiptLeaf[]=[],busy:LeafBox[]=Array.from(boxes.values())
 const touches=(a:LeafBox,b:LeafBox)=>Math.abs(a.x-b.x)*2<a.w+b.w+12&&Math.abs(a.y-b.y)*2<a.h+b.h+10
 const fits=(b:LeafBox)=>b.x-b.w/2>=4&&b.y-b.h/2>=3&&b.x+b.w/2<=width-4&&b.y+b.h/2<=height-3&&!busy.some(z=>touches(b,z))
 for(const m of readings){
  const d=m.delegated,b=boxes.get(m.node.id);if(!d||!b||m.node.kind!=='unit'||d.receipts.length<2||d.receipts.length>7)continue
  const all=d.receipts,done=all.find(r=>r.state==='recorded'&&r.outcome.code==='branch-return'),waiting=all.find(r=>r.state==='waiting'&&r.outcome.code==='branch-awaiting-reply')
  if(!done||!waiting||new Set(all.map(r=>r.call)).size!==all.length||!m.primary.action.ref?.turnId||all.some(r=>r.outcome.ref?.turnId!==m.primary.action.ref?.turnId||r.outcome.source!=='fact'||!r.outcome.ref||r.outcome.ref.turnIndex!==m.node.turnIndex||r.outcome.ref.unitId!==r.owner||r.outcome.ref.callIds?.length!==1||r.outcome.ref.callIds[0]!==r.call||!m.node.unitIds.includes(r.owner))||done.call===waiting.call)continue
  // Keep original call order even when only two representative records fit.
  const subset=all.filter(x=>x===done||x===waiting)
  const w=164,h=72,gap=12
  for(const side of [1,-1]){let result:ReceiptLeaf[]|undefined
   for(const [offset,shift] of [[0,0],[0,42],[0,-42],[22,0],[22,52],[22,-52],[46,0],[46,56],[46,-56],[84,0],[115,0]]){
    const from=b.y+side*b.h/2,to=from+side*(32+offset),elbow=from+side*(16+offset/2)
    const center=Math.max(w+gap/2+5,Math.min(width-w-gap/2-5,b.x+shift))
    const pair=subset.map((r,i)=>{const x=center+(i?1:-1)*(w+gap)/2,y=to+side*h/2,box={x,y,w,h};return {scope:m.node.id,owner:r.owner,r,box,more:all.length-2,wire:'M '+b.x+' '+from+' V '+elbow+' H '+x+' V '+to}})
    if(pair.every(p=>fits(p.box))&&!touches(pair[0].box,pair[1].box)){result=pair;break}
   }
   if(result){placed.push(...result);busy.push(...result.map(x=>x.box));break}
  }
 }
 return placed
}

