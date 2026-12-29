import type {LaneMember,LaneState} from '../core/collaborationLanes.ts'

/** Show independently recorded problems before routine activity when space is
 * scarce; displayed member numbers are always the source workflow's numbers. */
export function importantLaneMembers(members:readonly LaneMember[],limit=2):LaneMember[]{
 const n=Math.max(0,Math.floor(limit))
 if(members.length<=n)return [...members]
 const order:Record<LaneState,number>={failed:0,cancelled:1,'ended-unknown':2,started:3,registered:4,completed:5}
 return [...members].sort((a,b)=>order[a.state]-order[b.state]||a.n-b.n).slice(0,n)
}
