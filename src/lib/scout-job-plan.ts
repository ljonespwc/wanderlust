import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {first,readBatch,commit} from '@/lib/sql';
import {researchQueued} from '@/lib/background-dispatch';
import {query,type Statement} from './sql-types';
import {writableGuard,memberGuard} from './sql-access';
import {parse} from './validation';
import {id,text,date,ideaFields} from './mutation-values';
import {HttpError} from './errors';
import {scoutSelection} from './scout';
import {passedCandidateIdea} from './journeys';
import {dayDraftSchema,planningJob,validateDraft} from './scout-draft';
import {scoutTripQuery,scoutQueries,scoutSnapshot,scoutGuards,scoutChanged,jobGuard,activeScoutIdea,scoutContext,type ScoutState} from './scout-state';
import type {Person} from './types';

export const scoutJobActions=new Set(['createJob','cancelJob','retryJob','candidateStatus','saveDayDraft','dismissDayDraft']);
export function parseScoutJob(action:string,input:unknown){
  if(action==='createJob'){
    if(!process.env.GEMINI_API_KEY)throw new HttpError('The scout is not connected yet. You can keep planning together.');
    return {action,...parse(z.object({trip_id:id,kind:z.enum(['extract','similar','research','compare','day']),brief:text(4000).min(1),selected_ids:z.array(id).max(20).default([]),parent_id:id.optional(),capture:ideaFields.optional(),scout:z.object({category:z.enum(['all','stay','flight','activity','tour','hike','food','other']),area:text(200),origin:text(200).optional(),near:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).optional()}).optional(),planning:z.object({day_id:id.nullable(),title:text(120),date,draft:dayDraftSchema.optional()}).optional(),dining:z.object({area:text(200).min(1),day_id:id.optional(),idea_id:id.optional(),near:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).optional()}).optional()}),input)} as const;
  }
  if(action==='cancelJob')return {action,...parse(z.object({id}),input)} as const;
  if(action==='retryJob')return {action,...parse(z.object({id}),input)} as const;
  if(action==='candidateStatus')return {action,...parse(z.object({id,status:z.enum(['pending','dismissed'])}),input)} as const;
  if(action==='saveDayDraft')return {action,...parse(z.object({job_id:id,version:z.number().int(),draft:dayDraftSchema}),input)} as const;
  if(action==='dismissDayDraft')return {action,...parse(z.object({job_id:id,dismissed:z.boolean()}),input)} as const;
  throw new HttpError('Unknown action.');
}
export function scoutJobPlan(user:Person,input:ReturnType<typeof parseScoutJob>,before:ScoutState){
  const p={...structuredClone(input)},stamp=new Date().toISOString();
  const statements:Statement[]=[],guards=[writableGuard(),memberGuard(user.id,before.trip.id)];let result:Record<string,unknown>={};
  if(p.action==='createJob'){
      const state=before.app;let selected=state.ideas.filter(i=>p.selected_ids.includes(i.id));if(selected.length!==new Set(p.selected_ids).size)throw new HttpError('Selected ideas must belong to this trip.');
      selected.forEach(i=>activeScoutIdea(before,i.id));
      if(p.dining?.idea_id)activeScoutIdea(before,p.dining.idea_id);
      if(p.capture&&(p.kind!=='research'||p.selected_ids.length||p.planning||p.dining||p.scout))throw new HttpError('Use this request to fill in one new idea.');
      if(p.scout){
        if(!['research','compare'].includes(p.kind)||p.planning||p.dining)throw new HttpError('Use Scout to find or compare ideas.');
        if(p.scout.category!=='all'&&selected.some(i=>i.category!==p.scout!.category))throw new HttpError('Choose saved ideas of this type.');
        p.selected_ids=scoutSelection(state.ideas,p.scout.category,p.selected_ids);
        selected=selected.filter(i=>p.selected_ids.includes(i.id));
        if(p.kind!=='compare'&&!p.scout.area)throw new HttpError('Add a town, region, or destination.');
        if(p.kind!=='compare'&&p.scout.category==='flight'&&!p.scout.origin)throw new HttpError('Add the city or airport you are flying from.');
        if(p.scout.category!=='flight')delete p.scout.origin;
        if(p.scout.category!=='food')delete p.scout.near;
        if(p.scout.category==='food'&&p.kind==='research')p.dining={area:p.scout.area,...(p.scout.near?{near:p.scout.near}:{})};
      }
      if(p.kind==='extract'&&selected.length!==1)throw new HttpError('Choose one saved idea to fill in.');
      if(p.kind==='compare'&&(selected.length<2||selected.length>4||new Set(selected.map(i=>i.category)).size!==1))throw new HttpError('Choose two to four ideas of the same type to compare.');
      if(p.kind==='similar'&&!selected.length)throw new HttpError('Choose at least one idea for inspiration.');
      if(p.parent_id&&!before.jobs.find(j=>j.id===p.parent_id))throw new HttpError('Research context was not found.');
      if(p.dining&&(p.kind!=='research'||p.planning))throw new HttpError('Use a restaurant request for places to eat.');
      if(p.dining?.day_id&&!state.days.some(d=>d.id===p.dining!.day_id))throw new HttpError('Choose a day from this trip.');
      if(p.dining?.idea_id&&!state.ideas.some(i=>i.id===p.dining!.idea_id))throw new HttpError('Choose an idea from this trip.');
      if(p.planning){
        if(p.kind!=='day')throw new HttpError('Day planning needs a day request.');
        if(p.planning.day_id&&!state.days.some(d=>d.id===p.planning!.day_id))throw new HttpError('Choose a day from this trip.');
        if(p.planning.draft){
          if(!p.parent_id)throw new HttpError('Choose the draft to refine.');
          const parent=planningJob(before,p.parent_id);if(parent.trip_id!==p.trip_id||parent.planning.day_id!==p.planning.day_id)throw new HttpError('Choose a draft for this day.');
          validateDraft(before,parent,p.planning.draft,false);
        }
      }

    guards.push(...scoutGuards(user,before).slice(2));
    if(p.parent_id)guards.push(jobGuard(before.jobs.find(j=>j.id===p.parent_id)!));
    const captureKey=JSON.stringify(p.capture||null);
    if(!p.planning&&!p.dining){
      const matches=before.jobs.filter(j=>{
        const saved=JSON.parse(j.context);
        return ['queued','researching'].includes(j.status)&&j.kind===p.kind&&j.brief===p.brief&&j.selected_ids===JSON.stringify(p.selected_ids)&&(saved.travelStyle?.version||0)===state.travelStyle.version&&JSON.stringify(saved.capture||null)===captureKey&&(captureKey==='null'||j.user_id===user.id)&&JSON.stringify(saved.scout||null)===JSON.stringify(p.scout||null);
      });
      if(matches.length){guards.push(jobGuard(matches[0]));return {result:{jobId:matches[0].id},statements,guards};}
      guards.push({query:query("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ai_jobs WHERE trip_id=? AND kind=? AND brief=? AND selected_ids=? AND status IN ('queued','researching') AND COALESCE(json_extract(context,'$.travelStyle.version'),0)=? AND COALESCE(json_extract(context,'$.capture'),'null')=? AND (?='null' OR user_id=?) AND COALESCE(json_extract(context,'$.scout'),'null')=?)",p.trip_id,p.kind,p.brief,JSON.stringify(p.selected_ids),state.travelStyle.version,captureKey,captureKey,user.id,JSON.stringify(p.scout||null)),error:scoutChanged()});
    }
    const jobId=randomUUID();
      const context={scout:p.scout,capture:p.capture,travelStyle:state.travelStyle,trip:state.trip,people:state.people.map(({id,name})=>({id,name})),...scoutContext(state),parent:p.parent_id?{...state.jobs.find(j=>j.id===p.parent_id),candidates:state.candidates.filter(c=>c.job_id===p.parent_id&&!passedCandidateIdea(c,state.ideas))}:null,...(p.planning?{planning:{...p.planning,draft:undefined,version:1},refiningDraft:p.planning.draft}:{} )};
    statements.push(query("INSERT INTO ai_jobs(id,trip_id,user_id,kind,brief,selected_ids,parent_id,trip_revision,context,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'queued',?,?)",jobId,p.trip_id,user.id,p.kind,p.brief,JSON.stringify(p.selected_ids),p.parent_id||null,state.trip!.revision,JSON.stringify({...context,...(p.dining?{dining:p.dining,previousRestaurants:state.candidates.filter(c=>c.category==='food').slice(-60).map(c=>({title:c.title,location:c.location}))}:{})}),stamp,stamp));result={jobId};
  }else if(p.action==='candidateStatus'){
    if(!before.candidates.some(c=>c.id===p.id))throw new HttpError('This item was not found.',404);
    statements.push(query("UPDATE ai_candidates SET status=? WHERE id=? AND status!='accepted'",p.status,p.id));
  }else if(p.action==='cancelJob'){
    if(!before.jobs.some(j=>j.id===p.id))throw new HttpError('This item was not found.',404);
    statements.push(query("UPDATE ai_jobs SET status='cancelled',updated_at=? WHERE id=? AND status IN ('queued','researching')",stamp,p.id));
  }else if(p.action==='retryJob'){
    const j=before.jobs.find(j=>j.id===p.id&&(['failed','cancelled'].includes(j.status)||j.status==='ready'&&j.kind!=='compare'&&!before.candidates.some(c=>c.job_id===j.id)));if(!j)throw new HttpError('This request cannot be retried.');
    const state=before.app,context=JSON.parse(j.context);let selectedIds=JSON.parse(j.selected_ids) as string[];selectedIds.forEach(id=>activeScoutIdea(before,id));
    if(context.scout){
      selectedIds=scoutSelection(state.ideas,context.scout.category,selectedIds);
      const selected=state.ideas.filter(i=>selectedIds.includes(i.id));
      if(j.kind==='compare'&&(selected.length<2||selected.length>4||new Set(selected.map(i=>i.category)).size!==1))throw new HttpError('Choose two to four ideas of the same type to compare.');
    }
    if(context.dining?.idea_id)activeScoutIdea(before,context.dining.idea_id);
    guards.push(...scoutGuards(user,before).slice(2),jobGuard(j));
    if(j.status==='ready')guards.push({query:query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ai_candidates WHERE job_id=?)',j.id),error:scoutChanged()});
    statements.push(query("UPDATE ai_jobs SET status='queued',error='',claimed_at=NULL,trip_revision=?,selected_ids=?,context=?,updated_at=? WHERE id=?",state.trip!.revision,JSON.stringify(selectedIds),JSON.stringify({...context,travelStyle:state.travelStyle,trip:state.trip,people:state.people.map(({id,name})=>({id,name})),...scoutContext(state)}),stamp,p.id));
  }else{
    const job=planningJob(before,p.job_id,p.action==='saveDayDraft');
    guards.push(...scoutGuards(user,before).slice(2),jobGuard(job));
    if(p.action==='saveDayDraft'){
      if(job.planning.applied_day_id)throw new HttpError('This draft is already in your plan. Edit the day there.',409);
      if(job.planning.version!==p.version)throw new HttpError('This draft changed. Close and reopen it to see the latest version.',409);
      validateDraft(before,job,p.draft,false);job.planning.draft=p.draft;job.planning.version++;result={version:job.planning.version};
    }else job.planning.dismissed=p.dismissed;
    statements.push(query('UPDATE ai_jobs SET context=?,updated_at=? WHERE id=?',JSON.stringify({...JSON.parse(job.context),planning:job.planning}),stamp,job.id));
  }
  return {result,statements,guards};
}
export async function mutateScoutJob(user:Person,action:string,input:unknown){
  const p=parseScoutJob(action,input);
  for(let attempt=0;attempt<3;attempt++){
    const trip=await first<{id:string}>(scoutTripQuery(user,p));if(!trip)throw new HttpError('This item was not found.',404);
    const state=scoutSnapshot(user,trip.id,await readBatch(Object.values(scoutQueries(user,trip.id)))),plan=scoutJobPlan(user,p,state);
    try{await commit(plan.statements,plan.guards);if(p.action==='createJob')researchQueued(String(plan.result.jobId));else if(p.action==='retryJob')researchQueued(p.id);return plan.result;}
    catch(error){if(attempt<2&&error instanceof HttpError&&error.code==='SCOUT_CHANGED')continue;throw error;}
  }
  throw scoutChanged();
}
