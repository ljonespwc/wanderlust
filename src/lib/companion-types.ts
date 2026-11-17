import type { Idea, Person } from './types';
export type Guide = {mode:'new'|'active'|'paused'|'done';step:number;reacted:boolean;added:boolean;reactionsSeen:boolean;starSeen:boolean;planSeen:boolean;scoutSeen:boolean;notificationsAsked:boolean;travelStyleAsked:boolean};
export type Preferences = {timezone:string;quietStart:string;quietEnd:string;categories:string[];mutedTrips:string[];dismissedCards:Record<string,number>;guide:Guide};
export type Activity = {id:number;trip_id:string;trip_title:string;actor_id:string|null;actor_name:string|null;kind:string;entity_id:string;title:string;detail:string;created_at:number;updated_at:number;read_at:number|null;media_id:string|null};
export type CompanionState = {activity:Activity[];activityMore:boolean;unread:number;preferences:Preferences};
export const notificationCategories = ['ideas','comments','priorities','plan','reactions','edits','scout'] as const;
export function isPassed(idea:Pick<Idea,'reactions'>){return idea.reactions.some(r=>r.response==='pass');}
export function isLoved(idea:Pick<Idea,'reactions'>, filter='all', people:Person[]=[]){
 if(isPassed(idea))return false;
 if(filter==='both')return people.length>=2&&people.every(p=>idea.reactions.some(r=>r.user_id===p.id&&r.response==='love'));
 return idea.reactions.some(r=>(filter==='all'||r.user_id===filter)&&r.response==='love');
}
export function activityCategory(kind:string){return kind==='idea'?'ideas':kind==='comment'?'comments':['must','both'].includes(kind)?'priorities':['trip','day','schedule','booking'].includes(kind)?'plan':kind==='reaction'?'reactions':kind.startsWith('scout')?'scout':'edits';}
export function activityText(a:Activity){
 const name=a.actor_name||'Your scout';
 const verbs:Record<string,string>={idea:'added',comment:'left a thought on',must:'made a priority of',reaction:a.detail||'changed a reaction to',edit:'updated',photo:'added a photo to',trip:'updated',day:a.detail||'added a day:',schedule:a.detail||'changed the plan for',booking:a.detail||'updated the booking for'};
 if(a.kind==='travel_style')return `${name} updated this trip’s travel style`;
 if(a.kind==='both')return `You both love ${a.title}`;
 if(a.kind==='must')return `${name} ${a.detail==='removed priority from'?'removed priority from':'made a priority of'} ${a.title}`;
 if(a.kind==='scout_ready')return a.detail==='plan'?'Scout has a day for you to look at':'Your scout has new possibilities';
 if(a.kind==='scout_failed')return a.detail==='plan'?'Your day draft needs another try':'Your scout needs another try';
 return `${name} ${verbs[a.kind]||'updated'} ${a.title}`;
}
export function activityLink(a:Pick<Activity,'id'|'trip_id'|'kind'|'entity_id'>&{detail?:string}){
 if(a.kind==='travel_style')return `/app?trip=${encodeURIComponent(a.trip_id)}&preferences=travel`;
 const p=new URLSearchParams({trip:a.trip_id,view:a.kind.startsWith('scout')?(a.detail==='plan'?'plan':'scout'):a.kind==='day'||a.kind==='schedule'?'plan':'ideas',activity:String(a.id)});
 if(a.kind.startsWith('scout'))p.set('job',a.entity_id);
 else if(a.kind==='day')p.set('day',a.entity_id);
 else if(!['trip','scout_ready','scout_failed'].includes(a.kind)){p.set('idea',a.entity_id);if(a.kind==='comment')p.set('comments','1');}
 return `/app?${p}`;
}
export function groupActivity(items:Activity[],compact=false){
 const groups:Activity[][]=[];
 for(const a of items){const g=a.kind==='idea'?groups.find(g=>g[0].kind==='idea'&&g[0].trip_id===a.trip_id&&g[0].actor_id===a.actor_id&&Math.abs(g[0].created_at-a.created_at)<60_000):compact&&a.kind==='scout_ready'?groups.find(g=>g[0].kind==='scout_ready'&&g[0].trip_id===a.trip_id&&g[0].detail===a.detail):undefined;if(g)g.push(a);else groups.push([a]);}
 return groups;
}

// Existing stars are retained as one shared priority; reactions remain personal.
export function hasPriority(idea:Pick<Idea,'reactions'>){return idea.reactions.some(r=>Boolean(r.must_do));}
export function prioritiesFirst<T extends Pick<Idea,'reactions'>>(ideas:T[]){return [...ideas].sort((a,b)=>Number(hasPriority(b))-Number(hasPriority(a)));}
