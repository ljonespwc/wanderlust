import {z} from 'zod';
import {readBatch,commit} from '@/lib/sql';
import {query,type Statement} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {dayQueries,daySnapshot,parseDayInput,dayContent,type DayState} from './day-plan';
import {parseIdeaCreation,ideaCreationPlan} from './idea-creation';
import {transportSchedulePlan} from './transport-plan';
import {contentChangeStatements} from './content-changes';
import {flightKeys,flightTitle,trainKeys,trainTitle,validLocalTime,type FlightLeg,type TrainLeg} from './bookings';
import {parse} from './validation';
import {id,text,url,normalizeDetails} from './mutation-values';
import {HttpError} from './errors';
import type {Person} from './types';

export const transportEntryActions=new Set(['saveFlights','saveTrain']);
export function parseTransportEntry(action:string,input:unknown){
  if(action==='saveFlights'){
    const leg=z.object(Object.fromEntries(flightKeys.map(k=>[k,text(k==='baggage'?500:120).default('')])) as Record<typeof flightKeys[number],z.ZodDefault<z.ZodString>>);
    return {action,...parse(z.object({trip_id:id,entry_id:z.string().uuid(),booked:z.boolean(),add_to_plan:z.boolean(),flights:z.array(leg).min(1).max(8),sources:z.array(z.object({title:text(200),url})).max(20).default([])}),input)} as const;
  }
  if(action==='saveTrain'){
    const leg=z.object(Object.fromEntries(trainKeys.map(key=>[key,text(120).default('')])) as Record<typeof trainKeys[number],z.ZodDefault<z.ZodString>>);
    return {action,...parse(z.object({trip_id:id,entry_id:z.string().uuid(),train:leg,booked:z.boolean(),add_to_plan:z.boolean(),url:url.default(''),note:text(8000).default('')}),input)} as const;
  }
  throw new HttpError('Unknown action.');
}
type Input=ReturnType<typeof parseTransportEntry>;
export const transportEntryQueries=(user:Person,p:Input)=>dayQueries(user,parseDayInput('addDay',{trip_id:p.trip_id,title:''}));
export function transportEntryPlan(user:Person,p:Input,before:DayState,includeEffects=true){
  let state=structuredClone(before);const statements:Statement[]=[],flight=p.action==='saveFlights',entryKey=flight?'_flightEntry':'_trainEntry';
  const existing=state.ideas.filter(idea=>idea.contributor_id===user.id&&JSON.parse(idea.details)[entryKey]===p.entry_id).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))||(a.id<b.id?-1:a.id>b.id?1:0));
  const result:Record<string,unknown>=flight?{ideaIds:existing.map(idea=>idea.id)}:existing.length?{ideaId:existing[0].id,dayId:state.items.find(item=>item.idea_id===existing[0].id)?.day_id}:{};
  if(!existing.length){
    const ideaIds:string[]=[];
    for(const value of p.action==='saveFlights'?p.flights:[p.train]){
      const journey=flight?{...value,origin:value.origin.toUpperCase(),destination:value.destination.toUpperCase()} as FlightLeg:value as TrainLeg;
      if(flight&&(!journey.origin||!journey.destination))throw new HttpError('Add both airports for each flight.');
      if(p.add_to_plan&&!validLocalTime(journey.departure))throw new HttpError(`Add a departure date and local time to place this ${flight?'flight':'train'} in the plan.`);
      const details=normalizeDetails({...journey,[flight?'_flight':'_train']:'1',[entryKey]:p.entry_id});
      const created=ideaCreationPlan(user,parseIdeaCreation({trip_id:p.trip_id,title:flight?flightTitle(journey as FlightLeg):trainTitle(journey as TrainLeg),category:flight?'flight':'train',location:`${journey.origin} → ${journey.destination}`,booked:p.booked,details,...(p.action==='saveTrain'?{url:p.url,note:p.note}:{})}),false);
      ideaIds.push(created.ideaId);statements.push(...created.statements);state.ideas.push(created.idea);state.trip.revision++;
      if(p.action==='saveFlights'){created.idea.sources=JSON.stringify(p.sources);statements.push(query('UPDATE ideas SET sources=? WHERE id=?',created.idea.sources,created.ideaId));}
      if(p.add_to_plan){const plan=transportSchedulePlan(user,state,created.ideaId,journey,null);state=plan.state;statements.push(...plan.statements);}
    }
    if(flight)result.ideaIds=ideaIds;else{result.ideaId=ideaIds[0];result.dayId=state.items.find(item=>item.idea_id===ideaIds[0])?.day_id;}
    if(includeEffects)statements.push(...contentChangeStatements(user,dayContent(before),dayContent(state),()=>[]));
  }
  return {result,statements,guards:[writableGuard(),memberGuard(user.id,p.trip_id),{query:query('SELECT 1 FROM trips WHERE id=? AND revision=?',p.trip_id,before.trip.revision),error:new HttpError('The plan changed while you were saving. Please try again.',409,'TRANSPORT_PLAN_CHANGED')}]};
}
export async function saveTransportEntry(user:Person,action:string,input:unknown){
  const p=parseTransportEntry(action,input);
  for(let attempt=0;attempt<3;attempt++){
    const snapshot=daySnapshot(await readBatch(transportEntryQueries(user,p))),plan=transportEntryPlan(user,p,snapshot);
    try{await commit(plan.statements,plan.guards);return plan.result;}
    catch(error){if(attempt<2&&error instanceof HttpError&&error.code==='TRANSPORT_PLAN_CHANGED')continue;throw error;}
  }
  throw new HttpError('The plan changed while you were saving. Please try again.',409);
}
