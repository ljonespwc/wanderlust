import {contentChangeStatements} from './content-changes';
import {requireTrip,tripPeople} from './access';
import {activityStatements,type ActivityEvent} from './activity-plan';
import {db} from './db';
import {commitSync} from './sql';
import {companionPlan,guideStatements} from './companion-plan';
export {companionActions} from './companion-plan';
import { type Preferences, type Guide, type Activity, type CompanionState } from './companion-types';
import type { Person } from './types';
import {readPreferences,activityPageSql,unreadActivitySql} from './companion-view';
export function preferences(userId:string):Preferences{
 const r=db().prepare('SELECT * FROM companion_preferences WHERE user_id=?').get(userId) as Record<string,string>|undefined;
 return readPreferences(r);
}
export function updateGuide(userId:string,patch:Partial<Guide>){commitSync(guideStatements(userId,patch));}
export function activityPage(userId:string,before=Number.MAX_SAFE_INTEGER){
 const activity=db().prepare(activityPageSql).all(userId,before) as Activity[];
 return {items:activity.slice(0,200),hasMore:activity.length>200};
}
export function companionState(userId:string):CompanionState{
 const page=activityPage(userId);
 return {activity:page.items,activityMore:page.hasMore,unread:(db().prepare(unreadActivitySql).get(userId) as {n:number}).n,preferences:preferences(userId)};
}
export function companionMutate(user:Person,action:string,data:unknown){
 const plan=companionPlan(user,action,data);commitSync(plan.statements,plan.guards);return {};
}
export function recordActivity(event:ActivityEvent){commitSync(activityStatements(event));}
// Snapshot only the affected trip, inside the mutation transaction.
type Row=Record<string,string|number|null>;
const contentTables=['trips','ideas','reactions','comments','trip_days','day_items'] as const;
export function captureContent(tripId?:string){
 const empty=():Record<typeof contentTables[number],Row[]>=>({trips:[],ideas:[],reactions:[],comments:[],trip_days:[],day_items:[]});
 if(!tripId)return empty();
 requireTrip(tripId);
 const queries={trips:'SELECT * FROM trips WHERE id=?',ideas:'SELECT * FROM ideas WHERE trip_id=?',
  reactions:'SELECT r.* FROM reactions r JOIN ideas i ON i.id=r.idea_id WHERE i.trip_id=?',
  comments:'SELECT c.* FROM comments c JOIN ideas i ON i.id=c.idea_id WHERE i.trip_id=?',
  trip_days:'SELECT * FROM trip_days WHERE trip_id=?',
  day_items:'SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=?'};
 return Object.fromEntries(contentTables.map(t=>[t,db().prepare(queries[t]).all(tripId)])) as ReturnType<typeof empty>;
}
export function recordContentChanges(user:Person,before:ReturnType<typeof captureContent>,after:ReturnType<typeof captureContent>,daySetupTripId?:string){
 commitSync(contentChangeStatements(user,before,after,tripPeople,daySetupTripId));
}
