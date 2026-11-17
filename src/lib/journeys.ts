import {isTransportCategory} from './types';
import {hasRestaurantTips} from './restaurant-tips';
import {categories,type Job,type Idea,type Person,type AppState,type Candidate,type Details} from './types';
import {isLoved,isPassed,hasPriority} from './companion-types';
export type TripView='ideas'|'plan'|'scout';
export type IdeaBoard={filter:string;favourite:string;search:string;mapView:boolean};
export type PlanView={openDays:string[];expandedId:string|null;search:string;category:string};
// Presentation state belongs to a browser history entry, not to the shared trip.
export function readPlanView(scope:string,saved?:Partial<PlanView>&{scope?:string}):PlanView{
 const empty:PlanView={openDays:[],expandedId:null,search:'',category:'all'};
 if(saved?.scope!==scope)return empty;
 return {
  openDays:Array.isArray(saved.openDays)?[...new Set(saved.openDays.filter((id):id is string=>typeof id==='string'))]:[],
  expandedId:typeof saved.expandedId==='string'?saved.expandedId:null,
  search:typeof saved.search==='string'?saved.search:'',
  category:categories.some(c=>!isTransportCategory(c)&&c===saved.category)?saved.category!:'all',
 };
}
export function readIdeaBoard(p:URLSearchParams,saved?:Partial<IdeaBoard>):IdeaBoard{
 const legacy=p.get('view')==='favourites',old=saved?.favourite||'all';
 const legacyShow=old==='all'?'favourites':['favourites','both','must'].includes(old)?old:old.startsWith('person:')?old:`person:${old}`;
 const previousShow=p.get('show')??(legacy?legacyShow:saved?.favourite||'all'),category=p.get('type')??(legacy?'all':saved?.filter||'all');
 // Retired personal and consensus filters reopen Loved instead of a hidden selection.
 const show=previousShow==='both'||previousShow.startsWith('person:')?'favourites':previousShow;
 return {filter:categories.some(c=>c===category)?category:'all',favourite:['all','favourites','interested','must','passed'].includes(show)?show:'all',search:p.get('q')??saved?.search??'',mapView:p.has('map')?p.get('map')==='1':Boolean(saved?.mapView)};
}
export function matchesIdeaShow(idea:Pick<Idea,'reactions'>,show:string,people:Person[]=[]){
 if(show==='passed')return isPassed(idea);
 if(isPassed(idea))return false;
 if(show==='interested')return idea.reactions.some(r=>r.response==='interested');
 return show==='all'||(show==='must'?hasPriority(idea):isLoved(idea,show==='favourites'?'all':show.replace(/^person:/,''),people));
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
function hasPracticalDetails(details:Details){
 return Object.entries(details).some(([key,value])=>!key.startsWith('_')&&!['currency','currency_digits','evidenceDate','evidenceNotes','checkedAt','photoCredit','partySize'].includes(key)&&value!==null&&String(value).trim()!=='');
}
export function ideaDetailResearch(idea:Pick<Idea,'id'|'enriched'|'details'>&Partial<Pick<Idea,'category'>>,state:Pick<AppState,'jobs'|'candidates'>){
 const jobs=state.jobs.filter(j=>j.kind==='extract'&&j.selected_ids[0]===idea.id).sort((a,b)=>b.created_at.localeCompare(a.created_at));
 const activeJob=jobs.find(j=>j.status==='queued'||j.status==='researching'),latest=jobs[0];
 const reviewJob=latest?.status==='ready'&&state.candidates.some(c=>c.job_id===latest.id&&c.target_idea_id===idea.id&&c.status==='pending'&&(idea.category==='food'?hasRestaurantTips(c.details):hasPracticalDetails(c.details)))?latest:undefined;
 // A search attempt, photo, booking flag, or evidence note alone is not completed research.
 const hasDetails=idea.category==='food'?hasRestaurantTips(idea.details):hasPracticalDetails(idea.details);
 const saved=Boolean(idea.enriched&&hasDetails);
 const status=activeJob?'finding':reviewJob?'review':saved?'saved':'fill';
 return {jobs,activeJob,reviewJob,hasDetails,saved,status,checkedAt:saved?(idea.category==='food'?idea.details._restaurantTipsCheckedAt:idea.details.evidenceDate||idea.details.checkedAt):undefined};
}
// Keep existing bookmarks and callers using the former view working.
export function tripUrl(trip:string,view:TripView|'favourites'='ideas',extra:Record<string,string|undefined>={}){const p=new URLSearchParams({trip,view:view==='favourites'?'ideas':view});if(view==='favourites')p.set('show','favourites');for(const [k,v] of Object.entries(extra))if(v)p.set(k,v);return `/app?${p}`;}
export function jobUrl(job:Pick<Job,'id'|'trip_id'|'kind'|'selected_ids'|'planning'|'dining'>){
 if(job.kind==='extract')return tripUrl(job.trip_id,'ideas',{idea:job.selected_ids[0],job:job.id});
 if(job.planning)return tripUrl(job.trip_id,'plan',{day:job.planning.applied_day_id||job.planning.day_id||'new',job:job.id});
 return tripUrl(job.trip_id,job.dining?.day_id?'plan':job.dining?.idea_id?'ideas':'scout',{job:job.id});
}
export function passedCandidateIdea(candidate:Candidate,ideas:Idea[]){
 return ideas.find(i=>[candidate.idea_id,candidate.existing_idea_id,candidate.target_idea_id].includes(i.id)&&isPassed(i));
}
export function scoutHistory(jobs:Job[]){return jobs.filter(j=>j.kind!=='extract'&&j.kind!=='day'&&!j.planning);}
export function scoutHistoryStatus(job:Job,state:Pick<AppState,'ideas'|'candidates'>){
 if(job.status!=='ready')return job.status==='researching'?'Scout is exploring…':job.status==='queued'?'Up next':job.status==='cancelled'?'Stopped':'Needs another try';
 const candidates=state.candidates.filter(c=>c.job_id===job.id);
 if(!candidates.length)return job.kind==='compare'?'Comparison ready':'No suggestions found';
 const passed=candidates.filter(c=>c.status==='dismissed'||passedCandidateIdea(c,state.ideas)).length;
 const saved=candidates.filter(c=>c.status==='accepted'&&!passedCandidateIdea(c,state.ideas)).length;
 const remaining=candidates.length-passed-saved;
 return [remaining?`${remaining} to explore`:'',saved?`${saved} saved`:'',passed?`${passed} passed`:''].filter(Boolean).join(' · ');
}
