import {dayMutationPlan,parseDayInput,type DayState} from './day-plan';
import {validLocalTime,type FlightLeg} from './bookings';
import {HttpError} from './errors';
import type {Statement} from './sql-types';
import type {Person} from './types';

// Compose the existing day rules into one outer transaction. The caller guards
// the original snapshot and records activity for the complete content change.
export function transportSchedulePlan(user:Person,initial:DayState,ideaId:string,journey:Pick<FlightLeg,'departure'|'destination'>,expected:{day_id:string;timing:string}|null){
  if(!validLocalTime(journey.departure))throw new HttpError('Add a departure date and local time to update this journey in Plan.');
  let state=initial;const statements:Statement[]=[],date=journey.departure.slice(0,10);
  let dayId=[...state.days].filter(day=>day.date===date).sort((a,b)=>a.position-b.position||(a.id<b.id?-1:a.id>b.id?1:0))[0]?.id;
  if(!dayId){
    const plan=dayMutationPlan(user,parseDayInput('addDay',{trip_id:state.trip.id,title:`Travel to ${journey.destination}`.slice(0,120),date}),state,false);
    statements.push(...plan.statements);state=plan.state;dayId=String(plan.result.dayId);
  }
  const plan=dayMutationPlan(user,parseDayInput('schedule',{idea_id:ideaId,day_id:dayId,timing:journey.departure.slice(11,16),expected}),state,false);
  statements.push(...plan.statements);return {state:plan.state,statements,dayId};
}
