import type {Job} from './types';
export type TripView='ideas'|'favourites'|'plan'|'scout';
export function tripUrl(trip:string,view:TripView='ideas',extra:Record<string,string|undefined>={}){const p=new URLSearchParams({trip,view});for(const [k,v] of Object.entries(extra))if(v)p.set(k,v);return `/?${p}`;}
export function jobUrl(job:Pick<Job,'id'|'trip_id'|'kind'|'selected_ids'|'planning'|'dining'>){
 if(job.kind==='extract')return tripUrl(job.trip_id,'ideas',{idea:job.selected_ids[0],job:job.id});
 if(job.planning)return tripUrl(job.trip_id,'plan',{day:job.planning.applied_day_id||job.planning.day_id||'new',job:job.id});
 return tripUrl(job.trip_id,job.dining?.day_id?'plan':job.dining?.idea_id?'ideas':'scout',{job:job.id});
}
