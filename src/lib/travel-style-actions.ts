import {first,commit} from '@/lib/sql';
import {query} from './sql-types';
import {parseTravelStyleInput,travelStyleKey,travelStylePlan} from './travel-style-plan';
import type {Person} from './types';
import {memberQuery} from './sql-access';
import {HttpError} from './errors';

export async function saveTravelStyleAsync(user:Person,input:unknown){
  const p=parseTravelStyleInput(input),person=await first<{profile_group:string|null}>(query('SELECT profile_group FROM user WHERE id=?',user.id));
  if(p.trip_id&&!await first(memberQuery(user.id,p.trip_id)))throw new HttpError('This trip was not found.',404);
  const group=person?.profile_group??null,key=travelStyleKey(user.id,group,p.trip_id);
  const prior=await first<{value:string}>(query('SELECT value FROM app_settings WHERE key=?',key));
  const plan=travelStylePlan(user,p,group,prior);
  await commit(plan.statements,plan.guards);return {travelStyle:plan.travelStyle};
}
