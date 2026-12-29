/**
 * R12.2 P023 multi-subagent grouping (pure, presentation-only).
 *
 * A subtask's display group comes from its own status semantics and
 * readability — never from input order or from the main session's
 * `pendingConfirmation`. A subtask waiting for confirmation is its own
 * group ("待子任务确认（非主会话批准）"); it is not a main-session user
 * approval and needsUser stays false.
 */
export const CHILD_GROUP_ORDER = ['confirm', 'running', 'done', 'error', 'unverified'] as const
export type ChildGroupKey = (typeof CHILD_GROUP_ORDER)[number]

export function childGroupOf(status: unknown, readable: boolean): ChildGroupKey {
  if (!readable) return 'unverified'
  const raw = typeof status === 'string' ? status.trim() : ''
  const s = raw.toLowerCase().replace(/[\s_-]+/gu, '')
  // Match whole known statuses. Negated or qualified phrases are not proof of success.
  return STATUS.get(s)??'unverified'
}
const STATUS=new Map<string,ChildGroupKey>()
for(const [key,values] of [
 ['confirm',['等待确认','待确认','waitinguser','awaitingconfirmation','waitingconfirmation','waitingforconfirmation','needsconfirmation']],
 ['running',['运行中','处理中','已关联','重试中','空闲','thinking','running','linked','waitingtool','waitingbackground','retrying','idle']],
 ['done',['本轮结束','已完成','已回复','完成','已回复或已完成','replied','completed','done','finished','success']],
 ['error',['发生报错','报错','失败','已中止','中止','failed','errored','error','aborted','interrupted']],
] as const)for(const value of values)STATUS.set(value,key)
