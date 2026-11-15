import {z} from 'zod';
import {commit} from '@/lib/sql';
import {query} from './sql-types';
import {memberGuard,writableGuard} from './sql-access';
import {activityStatements} from './activity-plan';
import {parse} from './validation';
import {text,id,date} from './mutation-values';
import {HttpError} from './errors';
import type {Person} from './types';

export function tripEditPlan(user:Person,input:unknown){
  const p=parse(z.object({id,revision:z.number().int(),title:text(160).min(1),destination:text(200),description:text(4000),start_date:date,end_date:date,archived:z.boolean()}),input);
  if(p.start_date&&p.end_date&&p.end_date<p.start_date)throw new HttpError('Choose an end date on or after the start date.');
  const fields=[p.title,p.destination,p.description,p.start_date,p.end_date,p.archived?1:0];
  const changed=query('SELECT 1 FROM trips WHERE id=? AND NOT(title IS ? AND destination IS ? AND description IS ? AND start_date IS ? AND end_date IS ? AND archived IS ?)',p.id,...fields);
  return {statements:[
    // Check the prior fields before the update, within the same transaction.
    // Saving identical fields still increments revision without a fake event.
    ...activityStatements({tripId:p.id,actorId:user.id,kind:'trip',entityId:p.id,title:p.title},Date.now(),changed),
    query('UPDATE trips SET title=?,destination=?,description=?,start_date=?,end_date=?,archived=?,revision=revision+1,updated_at=? WHERE id=?',...fields,new Date().toISOString(),p.id)
  ],guards:[writableGuard(),memberGuard(user.id,p.id),{
    query:query('SELECT 1 FROM trips WHERE id=? AND revision=?',p.id,p.revision),error:new HttpError('This trip changed while you were editing. Your input is still here. Close and reopen to compare the latest version.',409)
  }]};
}
export async function editTrip(user:Person,input:unknown){const plan=tripEditPlan(user,input);await commit(plan.statements,plan.guards);return {};}
