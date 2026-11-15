import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {commit} from '@/lib/sql';
import {query} from './sql-types';
import {writableGuard} from './sql-access';
import {activityStatements} from './activity-plan';
import {emptyTravelStyle} from './travel-style';
import {parse} from './validation';
import {text,date} from './mutation-values';
import {HttpError} from './errors';
import type {Person} from './types';

export function tripCreationPlan(user:Person,input:unknown){
  const p=parse(z.object({title:text(160).min(1),destination:text(200).default(''),description:text(4000).default(''),start_date:date.default(null),end_date:date.default(null)}),input);
  if(p.start_date&&p.end_date&&p.end_date<p.start_date)throw new HttpError('Choose an end date on or after the start date.');
  const tripId=randomUUID(),stamp=new Date().toISOString();
  const statements=[
    query('INSERT INTO trips(id,title,destination,description,start_date,end_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',tripId,p.title,p.destination,p.description,p.start_date,p.end_date,stamp,stamp),
    query(`INSERT INTO trip_members(trip_id,user_id,role) SELECT ?,id,'owner' FROM user WHERE id=? OR
      (profile_group IS NOT NULL AND profile_group=(SELECT profile_group FROM user WHERE id=?))`,tripId,user.id,user.id),
    query(`INSERT INTO app_settings(key,value) SELECT ?,COALESCE((SELECT value FROM app_settings WHERE key=
      CASE WHEN (SELECT profile_group FROM user WHERE id=?)='original-household' THEN 'shared-travel-style' ELSE ? END),?)`,
      `travel-style:trip:${tripId}`,user.id,`travel-style:user:${user.id}`,JSON.stringify(emptyTravelStyle())),
    ...activityStatements({tripId,actorId:user.id,kind:'trip',entityId:tripId,title:p.title})
  ];
  return {tripId,statements,guards:[writableGuard(),{query:query('SELECT 1 FROM user WHERE id=?',user.id),error:new HttpError('Please sign in again.',401)}]};
}
export async function createTrip(user:Person,input:unknown){
  const plan=tripCreationPlan(user,input);await commit(plan.statements,plan.guards);return {tripId:plan.tripId};
}
