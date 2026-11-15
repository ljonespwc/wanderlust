import {z} from 'zod';
import {readBatch,commit} from '@/lib/sql';
import {query,type Statement} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {contentChangeStatements} from './content-changes';
import {dayQueries,daySnapshot,parseDayInput,dayContent,type DayState} from './day-plan';
import {transportSchedulePlan} from './transport-plan';
import {parse} from './validation';
import {id,text,ideaFields,normalizeDetails} from './mutation-values';
import {validPlaceId,clearMapMatch,mapIdentityChanged} from './place-types';
import {HttpError} from './errors';
import type {Person,Details} from './types';
import type {FlightLeg,TrainLeg} from './bookings';

export const ideaEditActions=new Set(['editIdea','linkPlace']);
export function parseIdeaEdit(action:string,input:unknown){
  if(action==='editIdea')return {action,...parse(ideaFields.extend({id,revision:z.number().int(),booked:z.boolean(),flight_schedule:z.object({day_id:id,timing:text(120)}).nullable().optional(),train_schedule:z.object({day_id:id,timing:text(120)}).nullable().optional()}),input)} as const;
  if(action==='linkPlace')return {action,...parse(z.object({id,revision:z.number().int(),place_id:z.string().nullable(),pin_kind:z.enum(['area','place']).default('place')}),input)} as const;
  throw new HttpError('Unknown action.');
}
type Input=ReturnType<typeof parseIdeaEdit>;
export function ideaEditQueries(user:Person,p:Input){
  return [...dayQueries(user,parseDayInput('schedule',{idea_id:p.id,day_id:null})),query('SELECT 1 FROM ai_candidates c WHERE c.idea_id=? AND c.target_idea_id IS NULL AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=c.trip_id AND user_id=?) LIMIT 1',p.id,user.id)];
}
export function ideaEditSnapshot(rows:unknown[][]){return {...daySnapshot(rows.slice(0,5)),fromCandidate:rows[5].length>0};}
export function ideaEditPlan(user:Person,p:Input,before:DayState&{fromCandidate:boolean},includeEffects=true){
  let state=structuredClone(before);const idea=state.ideas.find(idea=>idea.id===p.id);if(!idea)throw new HttpError('This idea was not found.',404);
  const stale=new HttpError(p.action==='linkPlace'?'This idea changed. Reopen it before changing the location.':'This idea was updated while you were editing. Copy your changes before closing, then reopen it to see the latest version.',409);
  if(idea.revision!==p.revision)throw stale;
  const stamp=new Date().toISOString(),statements:Statement[]=[];
  if(p.action==='linkPlace'){
    const details=JSON.parse(idea.details) as Details;if(p.place_id)details._placeId=validPlaceId(p.place_id);else delete details._placeId;
    if(p.place_id&&p.pin_kind==='area')details._pinKind='area';else delete details._pinKind;
    idea.details=JSON.stringify(details);idea.revision++;idea.updated_at=stamp;
    statements.push(query('UPDATE ideas SET details=?,revision=revision+1,updated_at=? WHERE id=?',idea.details,stamp,idea.id));
  }else{
    const details=normalizeDetails(p.details);
    if(mapIdentityChanged({...idea,details:JSON.parse(idea.details)},p)){clearMapMatch(details);if(before.fromCandidate)details._candidateSubjectChanged='1';}
    Object.assign(idea,{title:p.title,category:p.category,url:p.url,location:p.location,note:p.note,details:JSON.stringify(details),booked:p.booked?1:0,revision:idea.revision+1,updated_at:stamp});
    statements.push(query('UPDATE ideas SET title=?,category=?,url=?,location=?,note=?,details=?,booked=?,revision=revision+1,updated_at=? WHERE id=?',p.title,p.category,p.url,p.location,p.note,idea.details,idea.booked,stamp,p.id));
    for(const [category,expected] of [['flight',p.flight_schedule],['train',p.train_schedule]] as const){
      if(expected===undefined)continue;
      if(p.category!==category||details[`_${category}`]!=='1')throw new HttpError(`Choose a ${category} to update its date in Plan.`);
      const plan=transportSchedulePlan(user,state,p.id,details as FlightLeg|TrainLeg,expected);statements.push(...plan.statements);state={...plan.state,fromCandidate:before.fromCandidate};
    }
  }
  state.trip.revision++;statements.push(query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?',stamp,state.trip.id));
  if(includeEffects)statements.push(...contentChangeStatements(user,dayContent(before),dayContent(state),()=>[]));
  return {statements,guards:[writableGuard(),memberGuard(user.id,state.trip.id),{query:query('SELECT 1 FROM ideas WHERE id=? AND revision=?',p.id,p.revision),error:stale},{query:query('SELECT 1 FROM trips WHERE id=? AND revision=?',state.trip.id,before.trip.revision),error:new HttpError('The plan changed while you were saving. Please try again.',409,'IDEA_PLAN_CHANGED')}]};
}
export async function mutateIdeaEdit(user:Person,action:string,input:unknown){
  const p=parseIdeaEdit(action,input);
  for(let attempt=0;attempt<3;attempt++){
    const snapshot=ideaEditSnapshot(await readBatch(ideaEditQueries(user,p))),plan=ideaEditPlan(user,p,snapshot);
    try{await commit(plan.statements,plan.guards);return {};}
    catch(error){if(attempt<2&&error instanceof HttpError&&error.code==='IDEA_PLAN_CHANGED')continue;throw error;}
  }
  throw new HttpError('The plan changed while you were saving. Please try again.',409);
}
