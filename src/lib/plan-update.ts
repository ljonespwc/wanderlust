import {withDayNames} from './day-naming';
import {cascadeDayDates,fixedBookingDays} from './day-order';
import {isPassed} from './companion-types';
import type {AppState,Day,DayItem} from './types';

export type PlanUpdate={tripId:string;revision:number;days:Day[];dayItems:DayItem[];unscheduledTimings:Record<string,string>};
// All placement writers share this retention rule, including day deletion and
// Scout removing a stop from a reviewed draft. An explicit blank stays blank.
export function unscheduledTimingChanges(before:DayItem[],after:DayItem[]):Record<string,string>{
  const previous=new Set(before.map(item=>item.idea_id)),current=new Set(after.map(item=>item.idea_id));
  return Object.fromEntries([
    ...before.filter(item=>!current.has(item.idea_id)).map(item=>[item.idea_id,item.timing]),
    ...after.filter(item=>!previous.has(item.idea_id)).map(item=>[item.idea_id,'']),
  ]);
}
export function planSnapshot(state:AppState):PlanUpdate{
  return {tripId:state.trip!.id,revision:state.trip!.revision,days:state.days,dayItems:state.dayItems,unscheduledTimings:Object.fromEntries(state.ideas.map(idea=>[idea.id,idea.unscheduled_timing??'']))};
}
// Only the Plan's drag/Undo protocol gets an immediate preview. The server
// still validates membership, revision, placement and protected bookings.
export function previewPlanMove(state:AppState,action:string,input:unknown):PlanUpdate|null{
  if(!state.trip)return null;
  const p=input as {trip_id?:string;revision?:number;day_ids?:string[];cascade?:boolean;restore?:Pick<Day,'id'|'title'|'date'>[];idea_id:string;day_id:string|null;timing?:string;placement?:{before_id:string|null;revision:number}};
  const before=planSnapshot(state);
  if(action==='reorderDays'&&p.trip_id===before.tripId&&p.revision===before.revision&&p.day_ids){
    const byId=new Map(before.days.map(d=>[d.id,d]));
    if(p.day_ids.length!==byId.size||new Set(p.day_ids).size!==byId.size||p.day_ids.some(id=>!byId.has(id)))return null;
    let days=p.day_ids.map(id=>byId.get(id)!);
    if(p.cascade)days=cascadeDayDates(before.days,p.day_ids,fixedBookingDays(before.days,before.dayItems,state.ideas.filter(i=>!isPassed(i))));
    if(p.restore){const restore=new Map(p.restore.map(d=>[d.id,d]));days=days.map(d=>({...d,...restore.get(d.id)}));}
    return {...before,days:days.map((day,index)=>({...day,position:index+1}))};
  }
  if(action!=='schedule'||!p.placement||p.placement.revision!==before.revision||!state.ideas.some(i=>i.id===p.idea_id))return null;
  if(p.day_id&&!before.days.some(d=>d.id===p.day_id))return null;
  const prior=before.dayItems.find(i=>i.idea_id===p.idea_id);
  let dayItems=before.dayItems.filter(i=>i.idea_id!==p.idea_id);
  if(p.day_id){
    const destination=dayItems.filter(i=>i.day_id===p.day_id).sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id));
    const index=p.placement.before_id?destination.findIndex(i=>i.id===p.placement!.before_id):destination.length;
    if(index<0)return null;
    destination.splice(index,0,{id:prior?.id||`pending-${p.idea_id}`,idea_id:p.idea_id,day_id:p.day_id,timing:p.timing??prior?.timing??before.unscheduledTimings[p.idea_id]??'',position:0});
    dayItems=[...dayItems.filter(i=>i.day_id!==p.day_id),...destination.map((item,index)=>({...item,position:index+1}))];
  }
  return {...before,dayItems,unscheduledTimings:{...before.unscheduledTimings,...unscheduledTimingChanges(before.dayItems,dayItems)}};
}
export function applyPlanUpdate(state:AppState,plan:PlanUpdate):AppState{
  if(state.trip?.id!==plan.tripId||state.trip.revision>plan.revision)return state;
  return {...state,trip:{...state.trip,revision:plan.revision},days:withDayNames(plan.days,plan.dayItems,state.ideas.filter(i=>!isPassed(i))),dayItems:plan.dayItems,ideas:state.ideas.map(idea=>({...idea,unscheduled_timing:plan.unscheduledTimings[idea.id]??idea.unscheduled_timing??''}))};
}
// IDs of newly created stop rows are assigned by the server, not the preview.
export function samePlan(a:PlanUpdate,b:PlanUpdate){
  const shape=(p:PlanUpdate)=>({trip:p.tripId,days:p.days.map(({id,title,date,position})=>({id,title,date,position})),items:p.dayItems.map(({idea_id,day_id,timing,position})=>({idea_id,day_id,timing,position})).sort((a,b)=>a.idea_id.localeCompare(b.idea_id)),unscheduledTimings:Object.entries(p.unscheduledTimings).sort(([a],[b])=>a.localeCompare(b))});
  return JSON.stringify(shape(a))===JSON.stringify(shape(b));
}
