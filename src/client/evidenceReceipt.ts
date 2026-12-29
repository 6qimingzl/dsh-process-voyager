/** The host projects definite operation failures from this exact call's full
 * bounded receipt. Keep the legacy protocol/error predicate independent. */
import type { EvidenceTool,OperationFailure } from '../core/types.ts'
import {recoveryReceipt} from './recoveryReceipt.ts'
import { evidenceErrorItems as protocolErrorItems,isErrorTool as protocolError, type EvidenceErrorItem } from './escapeStack.ts'
export type ReviewEvidenceItem=EvidenceErrorItem & {operationFailure?:OperationFailure}
export function isReviewEvidenceTool(tool:EvidenceTool):boolean{return protocolError(tool)||tool.operationFailure==='exit-nonzero'||tool.operationFailure==='test-failed'||tool.operationFailure==='job-failed'}
export function reviewEvidenceErrorItems(tools:readonly EvidenceTool[]):ReviewEvidenceItem[]{
 return tools.flatMap(t=>{
  if(protocolError(t))return protocolErrorItems([t])
  const operation=t.operationFailure
  if(operation!=='exit-nonzero'&&operation!=='test-failed'&&operation!=='job-failed')return []
  // No argument strings, result text, raw IDs as labels or internal state
  // enums in the new summary. The user can still inspect the exact call.
  return [{toolCallId:t.toolCallId,toolName:t.toolName,actionLabelZh:t.actionLabelZh,message:'',operationFailure:operation}]
 })
}
export function orderReviewEvidenceTools(tools:readonly EvidenceTool[]):EvidenceTool[]{
 return [...tools.filter(isReviewEvidenceTool),...tools.filter(t=>!isReviewEvidenceTool(t))]
}

/** A navigation hint is not a verdict. Only the selected row's own returned
 * evidence can show a failure, recovery, a returned receipt, or an outstanding result. */
export type ExactFocusRole='error'|'success'|'receipt'
const ended=(t:EvidenceTool):boolean=>typeof t.endedAt==='number'&&Number.isFinite(t.endedAt)&&Number.isFinite(t.startedAt)&&t.endedAt>=t.startedAt
export function focusFitsReceipt(tool:EvidenceTool,role?:ExactFocusRole):boolean {
 if(role==='error')return isReviewEvidenceTool(tool)
 if(role==='success')return !isReviewEvidenceTool(tool)&&tool.isBackground!==true&&ended(tool)&&recoveryReceipt(tool)
 return true
}
export function receiptFocusLabel(tool:EvidenceTool,role?:ExactFocusRole):string {
 if(isReviewEvidenceTool(tool))return 'errorReview.evidenceFocus'
 if(tool.isBackground===true||tool.endedAt===undefined)return role==='receipt'?'errorReview.neutralRetryFocus':'evidence.focusAwaiting'
 if(!ended(tool))return 'evidence.focusSelected'
 if(role==='success'&&focusFitsReceipt(tool,role))return 'errorReview.evidenceFocusSuccess'
 return 'evidence.focusReceived'
}
