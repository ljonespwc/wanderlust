import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {readBatch,commit} from '@/lib/sql';
import {query,type Statement} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {contentChangeStatements,emptyContent,type ContentRow} from './content-changes';
import {parse} from './validation';
import {id,text} from './mutation-values';
import {HttpError} from './errors';
import type {Person} from './types';

export const ideaFeedbackActions=new Set(['reaction','priority','comment']);
export function parseIdeaFeedback(action:string,input:unknown){
  if(action==='reaction')return {action,...parse(z.object({idea_id:id,response:z.enum(['love','interested','pass']).nullable()}),input)} as const;
  if(action==='priority')return {action,...parse(z.object({idea_id:id,enabled:z.boolean()}),input)} as const;
  if(action==='comment')return {action,...parse(z.object({idea_id:id,body:text(4000).min(1)}),input)} as const;
  throw new HttpError('Unknown action.');
}
export function feedbackQueries(user:Person,ideaId:string){
  const scoped='SELECT i.* FROM ideas i WHERE i.id=? AND EXISTS(SELECT 1 FROM trip_members WHERE trip_id=i.trip_id AND user_id=?)';
  const q=(sql:string)=>query(`WITH scoped_idea AS (${scoped}) ${sql}`,ideaId,user.id);
  return [
    q('SELECT i.*,t.revision _trip_revision FROM scoped_idea i JOIN trips t ON t.id=i.trip_id'),
    q('SELECT r.* FROM reactions r JOIN scoped_idea i ON i.id=r.idea_id ORDER BY r.user_id'),
    q('SELECT u.id,u.name FROM user u JOIN trip_members m ON m.user_id=u.id JOIN scoped_idea i ON i.trip_id=m.trip_id ORDER BY u.id')
  ];
}
export function feedbackSnapshot(rows:unknown[][]){
  const idea=rows[0][0] as ContentRow|undefined;if(!idea)throw new HttpError('This idea was not found.',404);
  return {idea,reactions:rows[1] as ContentRow[],people:rows[2] as Person[]};
}
export function ideaFeedbackPlan(user:Person,p:ReturnType<typeof parseIdeaFeedback>,snapshot:ReturnType<typeof feedbackSnapshot>,includeEffects=true){
  const {idea,reactions,people}=snapshot,tripId=String(idea.trip_id),stamp=new Date().toISOString();
  const changed=new HttpError('The trip changed while you were saving. Please try again.',409,'MUTATION_CHANGED');
  const guards=[writableGuard(),memberGuard(user.id,tripId),{
    query:query('SELECT 1 FROM trips WHERE id=? AND revision=?',tripId,idea._trip_revision),error:changed
  },{
    query:query('SELECT 1 WHERE (SELECT json_group_array(user_id) FROM (SELECT user_id FROM trip_members WHERE trip_id=? ORDER BY user_id))=?',tripId,JSON.stringify(people.map(person=>person.id))),error:changed
  }];
  const before={...emptyContent(),ideas:[idea],reactions},after=structuredClone(before),statements:Statement[]=[];
  const actor=after.reactions.find(row=>row.user_id===user.id);
  if(p.action==='reaction'){
    if(actor)actor.response=p.response;else after.reactions.push({idea_id:p.idea_id,user_id:user.id,response:p.response,must_do:0});
    statements.push(query('INSERT INTO reactions(idea_id,user_id,response,must_do) VALUES(?,?,?,0) ON CONFLICT(idea_id,user_id) DO UPDATE SET response=excluded.response',p.idea_id,user.id,p.response));
  }else if(p.action==='priority'){
    if(p.enabled&&reactions.some(row=>row.response==='pass'))throw new HttpError('This idea was passed. Bring it back from Passed in Ideas first.',409);
    if(reactions.some(row=>Boolean(row.must_do))===p.enabled)return {statements,guards,after,changed:false};
    if(p.enabled){
      if(actor)actor.must_do=1;else after.reactions.push({idea_id:p.idea_id,user_id:user.id,response:null,must_do:1});
      statements.push(query('INSERT INTO reactions(idea_id,user_id,response,must_do) VALUES(?,?,NULL,1) ON CONFLICT(idea_id,user_id) DO UPDATE SET must_do=1',p.idea_id,user.id));
    }else{
      for(const row of after.reactions)row.must_do=0;
      statements.push(query('UPDATE reactions SET must_do=0 WHERE idea_id=?',p.idea_id));
    }
  }else{
    const commentId=randomUUID();after.comments.push({id:commentId,idea_id:p.idea_id,user_id:user.id,body:p.body,created_at:stamp});
    statements.push(query('INSERT INTO comments VALUES(?,?,?,?,?)',commentId,p.idea_id,user.id,p.body,stamp));
  }
  statements.push(query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?',stamp,tripId));
  if(includeEffects)statements.push(...contentChangeStatements(user,before,after,()=>people));
  return {statements,guards,after,changed:true};
}
export async function mutateIdeaFeedback(user:Person,action:string,input:unknown){
  const p=parseIdeaFeedback(action,input);
  for(let attempt=0;attempt<3;attempt++){
    const snapshot=feedbackSnapshot(await readBatch(feedbackQueries(user,p.idea_id))),plan=ideaFeedbackPlan(user,p,snapshot);
    try{await commit(plan.statements,plan.guards);return {};}
    catch(error){
      // These actions have no client revision. Rebase only when our guard
      // proves the entire batch rolled back; never retry an unknown outcome.
      if(error instanceof HttpError&&error.code==='MUTATION_CHANGED'&&attempt<2)continue;
      throw error;
    }
  }
  throw new HttpError('The trip changed while you were saving. Please try again.',409);
}
