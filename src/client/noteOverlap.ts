// Fold only the *verbatim source*, never the interpretation, and keep it
// reachable. Require identical quantitative coverage in the same time range.
export function overlapsNumbers(note:string,reading:string):boolean{
 const values=(s:string)=>[...new Set(s.match(/\d+(?:[.,]\d+)*/gu)??[])]
 const facts=values(note),seen=new Set(values(reading))
 if(facts.length<3||facts.some(n=>!seen.has(n)))return false
 const labels=note.match(/[A-Za-z][A-Za-z0-9_-]{2,}/gu)??[]
 if(labels.some(n=>!reading.includes(n)))return false
 return !/尚未|不代表|警告|风险|不得|除非|除外|未确认|未经|仅供|仍需|未获|待批|unless|warning|except|not yet/iu.test(note)
}
