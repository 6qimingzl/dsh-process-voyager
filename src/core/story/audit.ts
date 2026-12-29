export type AuditSource={seq:number;text:string}
export type AuditItem={text:string;sources:AuditSource[]}
export type AuditFinding=AuditItem & {verdict:'contradicted'|'unknown'}
export type AuditReport={turn:string;checked:number;pending:number;failed:number;findings:AuditFinding[]}
