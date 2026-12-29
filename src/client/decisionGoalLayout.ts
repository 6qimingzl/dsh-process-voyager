/** Presentation-only geometry for the interval between two reads. A gap
 * never conveys source text, origin, permission, task status or target identity.
 * No stage/model/cache logic uses this module. */
export type MeasuredGoalSlot={width:number;height:number;deadline:number;gapUntil?:number}
const GRACE_MS=600
export function measuredGoalSlot(width:number,height:number,deadline:number|undefined,now:number):MeasuredGoalSlot|undefined{
 if(!Number.isFinite(now)||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||width>4096||height<=0||height>192||deadline===undefined||!Number.isFinite(deadline)||deadline<=now||deadline-now>3500)return
 return {width,height,deadline}
}
/** Cap the blank geometry at both the original observation's deadline and
 * a short UI-only grace. A stalled/expired read cannot keep a blank slot. */
export function beginGoalSlotGap(me:MeasuredGoalSlot|undefined,now:number):MeasuredGoalSlot|undefined{
 if(!me||!Number.isFinite(now)||now>=me.deadline)return
 const gapUntil=me.gapUntil??Math.min(me.deadline,now+GRACE_MS)
 return now<gapUntil?(me.gapUntil===gapUntil?me:{width:me.width,height:me.height,deadline:me.deadline,gapUntil}):undefined
}
