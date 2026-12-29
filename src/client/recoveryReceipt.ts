import type { EvidenceTool } from '../core/types.ts'
/** A recovery link needs an exact scoped ID AND a confirmed, completed operation.
 * Old hosts that do not provide the evidence bit cannot promote a pending row to success. */
export function recoveryReceipt(tool:EvidenceTool):boolean {
 return tool.evidenceConfirmed===true && tool.isError===false && tool.endedAt!==undefined && !tool.errorCode && !tool.operationFailure
}