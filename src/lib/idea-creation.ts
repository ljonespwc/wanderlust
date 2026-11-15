import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {commit} from '@/lib/sql';
import {query,type WriteGuard} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {contentChangeStatements,emptyContent} from './content-changes';
import {parse} from './validation';
import {ideaFields,id,normalizeDetails} from './mutation-values';
import {HttpError} from './errors';
import type {Person} from './types';
import type {StoredIdea} from './day-plan';

export const parseIdeaCreation=(input:unknown)=>parse(ideaFields.extend({trip_id:id,entry_id:z.string().uuid().optional(),booked:z.boolean().default(false)}),input);
const receiptQuery=(user:Person,p:ReturnType<typeof parseIdeaCreation>)=>query("SELECT entity_id FROM creation_receipts WHERE user_id=? AND trip_id=? AND action='createIdea' AND entry_id=?",user.id,p.trip_id,p.entry_id!);
export function ideaCreationPlan(user:Person,p:ReturnType<typeof parseIdeaCreation>,includeEffects=true){
  const ideaId=randomUUID(),stamp=new Date().toISOString(),details=normalizeDetails(p.details);
  const idea:StoredIdea={id:ideaId,trip_id:p.trip_id,title:p.title,category:p.category,url:p.url,location:p.location,note:p.note,details:JSON.stringify(details),sources:'[]',contributor_id:user.id,origin:'human',enriched:0,candidate_id:null,booked:p.booked?1:0,revision:1,created_at:stamp,updated_at:stamp};
  const guards:WriteGuard[]=[writableGuard(),memberGuard(user.id,p.trip_id)];
  const statements=[
    query('INSERT INTO ideas(id,trip_id,title,category,url,location,note,details,contributor_id,booked,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',ideaId,p.trip_id,p.title,p.category,p.url,p.location,p.note,JSON.stringify(details),user.id,p.booked?1:0,stamp,stamp),
    query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?',stamp,p.trip_id)
  ];
  if(p.entry_id){
    const receipt=receiptQuery(user,p);
    guards.push({query:query(`SELECT 1 WHERE NOT EXISTS(${receipt.sql})`,...receipt.values),error:new HttpError('This entry was already saved.',409,'CREATION_REPLAY')});
    statements.push(query('INSERT INTO creation_receipts VALUES(?,?,?,?,?)',user.id,p.trip_id,'createIdea',p.entry_id,ideaId));
  }
  if(includeEffects){
    const before=emptyContent(),after={...emptyContent(),ideas:[{id:ideaId,trip_id:p.trip_id,title:p.title}]};
    statements.push(...contentChangeStatements(user,before,after,()=>[]));
  }
  return {ideaId,idea,statements,guards};
}
export async function createIdea(user:Person,input:unknown){
  const p=parseIdeaCreation(input),access=[writableGuard(),memberGuard(user.id,p.trip_id)];
  const prior=async()=>{
    if(!p.entry_id)return undefined;
    const [rows]=await commit([receiptQuery(user,p)],access);
    const row=rows[0] as {entity_id:string}|undefined;
    if(row)return {ideaId:row.entity_id};
  };
  const existing=await prior();if(existing)return existing;
  const plan=ideaCreationPlan(user,p);
  try{await commit(plan.statements,plan.guards);return {ideaId:plan.ideaId};}
  catch(error){
    // Only a competing receipt claim is an idempotent replay. Other failures
    // remain failures, including an unknown write outcome or later SQL error.
    if(error instanceof HttpError&&error.code==='CREATION_REPLAY'){const saved=await prior();if(saved)return saved;}
    throw error;
  }
}
