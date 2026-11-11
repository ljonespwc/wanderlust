import {categories,type Job,type Idea,type Person,type AppState} from './types';
import {isFavourite,isPassed} from './companion-types';
export type TripView='ideas'|'plan'|'scout';
export type IdeaBoard={filter:string;favourite:string;search:string;mapView:boolean};
export function readIdeaBoard(p:URLSearchParams,saved?:Partial<IdeaBoard>):IdeaBoard{
 const legacy=p.get('view')==='favourites',old=saved?.favourite||'all';
 const legacyShow=old==='all'?'favourites':['favourites','both','must'].includes(old)?old:old.startsWith('person:')?old:`person:${old}`;
 const show=p.get('show')??(legacy?legacyShow:saved?.favourite||'all'),category=p.get('type')??(legacy?'all':saved?.filter||'all');
 return {filter:categories.some(c=>c===category)?category:'all',favourite:['all','favourites','both','must','passed'].includes(show)||/^person:.+/.test(show)?show:'all',search:p.get('q')??saved?.search??'',mapView:p.has('map')?p.get('map')==='1':Boolean(saved?.mapView)};
}
export function matchesIdeaShow(idea:Pick<Idea,'reactions'>,show:string,people:Person[]=[]){
 if(show==='passed')return isPassed(idea);
 return !isPassed(idea)&&(show==='all'||isFavourite(idea,show==='favourites'?'all':show.replace(/^person:/,''),people));
}
export function reviewableScoutJob(state:Pick<AppState,'jobs'|'candidates'>){
 return state.jobs.filter(j=>j.status==='ready'&&j.kind!=='extract'&&!j.planning&&state.candidates.some(c=>c.job_id===j.id&&c.status==='pending'&&!c.target_idea_id&&!c.existing_idea_id))
  .sort((a,b)=>b.created_at.localeCompare(a.created_at))[0];
}
export function writeIdeaBoard(p:URLSearchParams,board:IdeaBoard){
 if(p.get('view')==='favourites')p.set('view','ideas');
 for(const key of ['show','type','q','map'])p.delete(key);
 if(board.favourite!=='all')p.set('show',board.favourite);
 if(board.filter!=='all')p.set('type',board.filter);
 if(board.search)p.set('q',board.search);
 if(board.mapView)p.set('map','1');
 return p;
}
// Keep existing bookmarks and callers using the former view working.
export function tripUrl(trip:string,view:TripView|'favourites'='ideas',extra:Record<string,string|undefined>={}){const p=new URLSearchParams({trip,view:view==='favourites'?'ideas':view});if(view==='favourites')p.set('show','favourites');for(const [k,v] of Object.entries(extra))if(v)p.set(k,v);return `/?${p}`;}
export function jobUrl(job:Pick<Job,'id'|'trip_id'|'kind'|'selected_ids'|'planning'|'dining'>){
 if(job.kind==='extract')return tripUrl(job.trip_id,'ideas',{idea:job.selected_ids[0],job:job.id});
 if(job.planning)return tripUrl(job.trip_id,'plan',{day:job.planning.applied_day_id||job.planning.day_id||'new',job:job.id});
 return tripUrl(job.trip_id,job.dining?.day_id?'plan':job.dining?.idea_id?'ideas':'scout',{job:job.id});
}
