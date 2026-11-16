import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {readBatch,commit} from '@/lib/sql';
import {query,type Statement,type SqlValue} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {contentChangeStatements,emptyContent,type ContentSnapshot,type ContentRow} from './content-changes';
import {parse} from './validation';
import {id,text,date} from './mutation-values';
import {HttpError} from './errors';
import {dayName,positionDatedDay,tripDayDates,fixedBookingDays,cascadeDayDates,conflictingDayDates} from './day-order';
import {isMapIdea} from './place-types';
import {isTransportCategory,type Person,type Trip,type Day,type DayItem,type Idea,type Reaction} from './types';
import {unscheduledTimingChanges} from './plan-update';

export const dayActions=new Set(['addDay','createTripDays','editDay','reorderDays','deleteDay','schedule']);
export function parseDayInput(action:string,input:unknown){
  if(action==='addDay')return {action,...parse(z.object({trip_id:id,entry_id:z.string().uuid().optional(),title:text(120),date:date.default(null)}),input)} as const;
  if(action==='createTripDays')return {action,...parse(z.object({trip_id:id,start_date:date,end_date:date}),input)} as const;
  if(action==='editDay')return {action,...parse(z.object({id,revision:z.number().int(),title:text(120),date}),input)} as const;
  if(action==='reorderDays')return {action,...parse(z.object({trip_id:id,revision:z.number().int(),day_ids:z.array(id),cascade:z.boolean().default(false),moved_id:id.optional(),restore:z.array(z.object({id,title:text(120),date})).optional()}),input)} as const;
  if(action==='deleteDay')return {action,...parse(z.object({id,revision:z.number().int()}),input)} as const;
  if(action==='schedule')return {action,...parse(z.object({idea_id:id,day_id:id.nullable(),timing:text(120).optional(),expected:z.object({day_id:id,timing:text(120)}).nullable().optional(),direction:z.enum(['up','down']).optional(),placement:z.object({before_id:id.nullable(),revision:z.number().int()}).optional(),map_only:z.boolean().default(false),new_day:z.object({title:text(120),date:date.default(null)}).optional()}),input)} as const;
  throw new HttpError('Unknown action.');
}
type Input=ReturnType<typeof parseDayInput>;
export type StoredIdea=Omit<Idea,'details'|'sources'|'media'|'reactions'>&{details:string;sources:string}&ContentRow;
export type DayState={trip:Trip;days:Day[];items:DayItem[];ideas:StoredIdea[];reactions:Reaction[];receipt?:{entity_id:string}};
export function dayQueries(user:Person,p:Input){
  const lookup='trip_id' in p?query('SELECT id FROM trips WHERE id=?',p.trip_id):p.action==='schedule'?query('SELECT trip_id FROM ideas WHERE id=?',p.idea_id):query('SELECT trip_id FROM trip_days WHERE id=?',p.id);
  const scope=`WITH scoped_trip AS (SELECT t.* FROM trips t WHERE t.id=(${lookup.sql}) AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=t.id AND user_id=?)) `;
  const q=(sql:string,...values:SqlValue[])=>query(scope+sql,...lookup.values,user.id,...values);
  const queries=[q('SELECT * FROM scoped_trip'),q('SELECT * FROM trip_days WHERE trip_id=(SELECT id FROM scoped_trip) ORDER BY rowid'),
    q('SELECT di.* FROM day_items di JOIN trip_days d ON d.id=di.day_id WHERE d.trip_id=(SELECT id FROM scoped_trip) ORDER BY di.rowid'),
    q('SELECT * FROM ideas WHERE trip_id=(SELECT id FROM scoped_trip) ORDER BY rowid'),
    q('SELECT r.* FROM reactions r JOIN ideas i ON i.id=r.idea_id WHERE i.trip_id=(SELECT id FROM scoped_trip) ORDER BY r.rowid')];
  if(p.action==='addDay'&&p.entry_id)queries.push(q("SELECT entity_id FROM creation_receipts WHERE trip_id=(SELECT id FROM scoped_trip) AND user_id=? AND action='addDay' AND entry_id=?",user.id,p.entry_id));
  return queries;
}
export function daySnapshot(rows:unknown[][]):DayState{
  const trip=rows[0][0] as Trip|undefined;if(!trip)throw new HttpError('This trip was not found.',404);
  return {trip,days:rows[1] as Day[],items:rows[2] as DayItem[],ideas:rows[3] as StoredIdea[],reactions:rows[4] as Reaction[],receipt:rows[5]?.[0] as DayState['receipt']};
}
const order=<T extends {position:number;id:string}>(rows:T[])=>[...rows].sort((a,b)=>a.position-b.position||(a.id<b.id?-1:a.id>b.id?1:0));
function changes<T extends {id:string}>(table:'trip_days'|'day_items',columns:(keyof T&string)[],before:T[],after:T[]){
  const old=new Map(before.map(row=>[row.id,row])),next=new Map(after.map(row=>[row.id,row]));
  const removed=before.filter(row=>!next.has(row.id)).map(row=>query(`DELETE FROM ${table} WHERE id=?`,row.id)),saved:Statement[]=[];
  for(const row of after){
    const previous=old.get(row.id),values=columns.map(column=>row[column] as SqlValue);
    if(!previous)saved.push(query(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`,...values));
    else if(columns.some(column=>previous[column]!==row[column]))saved.push(query(`UPDATE ${table} SET ${columns.map(column=>column+'=?').join(',')} WHERE id=?`,...values,row.id));
  }
  return {removed,saved};
}
export const dayContent=(s:DayState):ContentSnapshot=>({...emptyContent(),trips:[s.trip],ideas:s.ideas,reactions:s.reactions,trip_days:s.days,day_items:s.items}) as ContentSnapshot;
export function dayChangeStatements(before:Pick<DayState,'days'|'items'>,after:Pick<DayState,'days'|'items'>){
  const days=changes('trip_days',['id','trip_id','title','date','position'],before.days,after.days),items=changes('day_items',['id','day_id','idea_id','timing','position'],before.items,after.items);
  const retained=Object.entries(unscheduledTimingChanges(before.items,after.items)).map(([ideaId,timing])=>query('UPDATE ideas SET unscheduled_timing=? WHERE id=?',timing,ideaId));
  return [...retained,...items.removed,...days.removed,...days.saved,...items.saved];
}

export function dayMutationPlan(user:Person,p:Input,before:DayState,includeEffects=true){
  const state=structuredClone(before),trip=state.trip,passed=new Set(state.reactions.filter(r=>r.response==='pass').map(r=>r.idea_id));
  let revisions=0,result:Record<string,unknown>={},receipt:Statement|undefined;
  const active=(ideaId:string)=>{if(passed.has(ideaId))throw new HttpError('This idea was passed. Bring it back from Passed in Ideas first.',409);};
  const days=()=>order(state.days);
  const arrange=(ordered:Day[])=>{const map=new Map(ordered.map((day,index)=>[day.id,{...day,position:index+1}]));state.days=state.days.map(day=>map.get(day.id)||day);};
  const addDay=(title:string,date:string|null)=>{const old=days(),day:Day={id:randomUUID(),trip_id:trip.id,title,date,position:old.length+1};state.days.push(day);arrange(positionDatedDay(old,day));return day.id;};
  if(p.action==='addDay'){
    if(state.receipt){if(!state.days.some(day=>day.id===state.receipt!.entity_id))throw new HttpError('This day was saved and later deleted. Close this form to start a new day.',409);result={dayId:state.receipt.entity_id};}
    else{const dayId=addDay(p.title,p.date);revisions++;result={dayId};if(p.entry_id)receipt=query('INSERT INTO creation_receipts VALUES(?,?,?,?,?)',user.id,trip.id,'addDay',p.entry_id,dayId);}
  }else if(p.action==='createTripDays'){
    if(trip.start_date!==p.start_date||trip.end_date!==p.end_date)throw new HttpError('The trip dates changed. Refresh the plan before adding days.',409);
    const dates=tripDayDates(trip.start_date,trip.end_date);if(!dates.length)throw new HttpError('Add a start and end date to the trip first.');
    const existing=new Set(state.days.map(day=>day.date)),dayIds=dates.filter(date=>!existing.has(date)).map(date=>addDay('',date));
    if(dayIds.length)revisions++;result={tripId:trip.id,dayIds};
  }else if(p.action==='editDay'){
    const day=state.days.find(day=>day.id===p.id);if(!day)throw new HttpError('This day was not found.',404);
    if(trip.revision!==p.revision)throw new HttpError('The trip changed while you were editing. Close and reopen this day to see the latest version.',409);
    arrange(positionDatedDay(days(),{...day,title:p.title===day.title?dayName(day):p.title,date:p.date}));revisions++;
  }else if(p.action==='reorderDays'){
    if(trip.revision!==p.revision)throw new HttpError('The plan changed while you were moving days. Try again with the updated plan.',409);
    const current=days(),byId=new Map(current.map(day=>[day.id,day]));
    if(p.day_ids.length!==current.length||new Set(p.day_ids).size!==current.length||p.day_ids.some(id=>!byId.has(id)))throw new HttpError('Choose the days from this trip.');
    if(p.cascade&&p.restore)throw new HttpError('Choose a move or Undo.');
    let ordered=p.day_ids.map(id=>byId.get(id)!);
    if(p.cascade||p.restore){
      const ideas=state.ideas.filter(idea=>!passed.has(idea.id)).map(idea=>({...idea,details:JSON.parse(idea.details)})),fixed=fixedBookingDays(current,state.items,ideas);
      if(p.cascade){
        if(!p.moved_id||!byId.has(p.moved_id))throw new HttpError('Choose a day to move.');
        if(fixed.has(p.moved_id))throw new HttpError('This day has a fixed booking. Move a flexible day instead.');
        if(conflictingDayDates(current).size)throw new HttpError('Sort the plan by date before moving days.');
        ordered=cascadeDayDates(current,p.day_ids,fixed);
      }else if(p.restore){
        const previous=new Map(p.restore.map(day=>[day.id,day]));
        if(previous.size!==current.length||p.restore.length!==current.length||p.restore.some(day=>!byId.has(day.id)))throw new HttpError('Choose the days from this trip.');
        const calendar=(values:{date:string|null}[])=>JSON.stringify(values.map(day=>day.date).sort());
        if(calendar(p.restore)!==calendar(current)||current.some(day=>fixed.has(day.id)&&previous.get(day.id)!.date!==day.date))throw new HttpError('Keep fixed bookings and the saved calendar dates.');
        ordered=ordered.map(day=>({...day,...previous.get(day.id)!}));
      }
    }
    const datesUpdated=ordered.some(day=>day.date!==byId.get(day.id)!.date),didChange=ordered.some((day,index)=>day.id!==current[index].id||day.date!==byId.get(day.id)!.date||day.title!==byId.get(day.id)!.title);
    if(didChange){arrange(ordered);revisions++;}result={revision:trip.revision+revisions,changed:didChange,datesUpdated};
  }else if(p.action==='deleteDay'){
    const day=state.days.find(day=>day.id===p.id);if(!day)throw new HttpError('This day was not found.',404);
    if(trip.revision!==p.revision)throw new HttpError('The trip changed while you were editing. Close and reopen this day before deleting it.',409);
    state.items=state.items.filter(item=>item.day_id!==day.id);state.days=state.days.filter(row=>row.id!==day.id);arrange(days());revisions++;
  }else{
    const idea=state.ideas.find(idea=>idea.id===p.idea_id);if(!idea)throw new HttpError('This idea was not found.',404);
    if(p.day_id||p.new_day||p.direction)active(idea.id);
    const prior=state.items.find(item=>item.idea_id===idea.id);let dayId=p.day_id;
    if(p.placement){
      if(p.direction||p.new_day||p.map_only)throw new HttpError('Choose one way to move this idea.');
      if(trip.revision!==p.placement.revision)throw new HttpError('The plan changed while you were moving this idea. Try again with the updated plan.',409);
      if(isTransportCategory(idea.category)||(idea.category==='stay'&&idea.booked))throw new HttpError('Edit the booking details to change these dates.');
      if(p.placement.before_id){const anchor=state.items.find(item=>item.id===p.placement!.before_id);if(!dayId||!anchor||anchor.day_id!==dayId||anchor.idea_id===idea.id)throw new HttpError('Choose a position in the destination day.');active(anchor.idea_id);}
    }
    if(p.expected!==undefined&&(p.expected?.day_id!==(prior?.day_id||undefined)||p.expected?.timing!==(prior?.timing??undefined))&&!(p.expected===null&&!prior))throw new HttpError('This stop moved while you were editing. Close and reopen it to see the latest plan.',409);
    if(p.new_day&&(dayId||p.direction))throw new HttpError('Choose an existing day or create one.');
    if(p.new_day){dayId=addDay(p.new_day.title,p.new_day.date);revisions++;}
    if(dayId&&!state.days.some(day=>day.id===dayId))throw new HttpError('Choose a day from this trip.');
    if(!dayId)state.items=state.items.filter(item=>item.idea_id!==idea.id);
    else if(p.direction){
      const all=order(state.items.filter(item=>item.day_id===dayId&&!passed.has(item.idea_id))).map(item=>({...item,category:state.ideas.find(idea=>idea.id===item.idea_id)!.category}));
      const a=all.findIndex(item=>item.idea_id===idea.id),step=p.direction==='up'?-1:1;let b=a+step;
      if(p.map_only)while(b>=0&&b<all.length&&!isMapIdea(all[b]))b+=step;
      if(a>=0&&b>=0&&b<all.length&&(!p.map_only||isMapIdea(all[a]))){[all[a],all[b]]=[all[b],all[a]];const positions=new Map(all.map((item,index)=>[item.id,index+1]));state.items=state.items.map(item=>positions.has(item.id)?{...item,position:positions.get(item.id)!}:item);}
    }else{
      const existing=state.items.find(item=>item.idea_id===idea.id),other=state.items.filter(item=>item.day_id===dayId),position=existing?.day_id===dayId?existing.position:other.length?Math.max(...other.map(item=>item.position))+1:1;
      const item:DayItem={id:existing?.id||randomUUID(),day_id:dayId,idea_id:idea.id,timing:p.timing??existing?.timing??idea.unscheduled_timing??'',position};
      if(existing)state.items=state.items.map(row=>row.id===existing.id?item:row);else state.items.push(item);
    }
    if(p.placement&&dayId){
      const all=order(state.items.filter(item=>item.day_id===dayId)),moved=all.find(item=>item.idea_id===idea.id)!,ordered=all.filter(item=>item.idea_id!==idea.id),index=p.placement.before_id?ordered.findIndex(item=>item.id===p.placement!.before_id):ordered.length;
      ordered.splice(index,0,moved);const positions=new Map(ordered.map((item,index)=>[item.id,index+1]));state.items=state.items.map(item=>positions.has(item.id)?{...item,position:positions.get(item.id)!}:item);
    }
    revisions++;result={dayId,...(p.placement?{revision:trip.revision+revisions}:{})};
  }
  const statements=dayChangeStatements(before,state);
  for(const [ideaId,timing] of Object.entries(unscheduledTimingChanges(before.items,state.items)))state.ideas.find(idea=>idea.id===ideaId)!.unscheduled_timing=timing;
  if(revisions){trip.revision+=revisions;statements.push(query('UPDATE trips SET revision=revision+?,updated_at=? WHERE id=?',revisions,new Date().toISOString(),trip.id));}
  if(receipt)statements.push(receipt);
  if(includeEffects)statements.push(...contentChangeStatements(user,dayContent(before),dayContent(state),()=>[],p.action==='createTripDays'?trip.id:undefined));
  const changed=new HttpError('The plan changed while you were saving. Please try again.',409,'DAY_MUTATION_CHANGED');
  if(p.action==='reorderDays'||p.action==='schedule'&&p.placement){
    result.plan={tripId:trip.id,revision:trip.revision,days:days(),dayItems:order(state.items.filter(item=>!passed.has(item.idea_id))),unscheduledTimings:Object.fromEntries(state.ideas.map(idea=>[idea.id,idea.unscheduled_timing??'']))};
  }
  return {result,state,statements,guards:[writableGuard(),memberGuard(user.id,trip.id),{query:query('SELECT 1 FROM trips WHERE id=? AND revision=?',trip.id,before.trip.revision),error:changed}]};
}
export async function mutateDays(user:Person,action:string,input:unknown){
  const p=parseDayInput(action,input),retry=!('revision' in p)&&!(p.action==='schedule'&&p.placement);
  for(let attempt=0;attempt<3;attempt++){
    const snapshot=daySnapshot(await readBatch(dayQueries(user,p))),plan=dayMutationPlan(user,p,snapshot);
    try{await commit(plan.statements,plan.guards);return plan.result;}
    catch(error){if(retry&&attempt<2&&error instanceof HttpError&&error.code==='DAY_MUTATION_CHANGED')continue;throw error;}
  }
  throw new HttpError('The plan changed while you were saving. Please try again.',409);
}
