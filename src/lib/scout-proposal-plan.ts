import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {first,readBatch,commit} from '@/lib/sql';
import {query,type Statement} from './sql-types';
import {parse} from './validation';
import {id,text,date,category,url} from './mutation-values';
import {HttpError} from './errors';
import {isPassed} from './companion-types';
import {planChanged} from './proposal-conflicts';
import {positionDatedDay} from './day-order';
import {dayMutationPlan,parseDayInput,dayChangeStatements,dayContent} from './day-plan';
import {feedbackSnapshot,ideaFeedbackPlan,parseIdeaFeedback} from './idea-feedback';
import {contentChangeStatements} from './content-changes';
import {dayDraftSchema,planningJob,validateDraft} from './scout-draft';
import {acceptCandidatePlan} from './candidate-acceptance';
import {scoutTripQuery,scoutQueries,scoutSnapshot,scoutGuards,scoutChanged,jobGuard,scoutIdea,type ScoutState} from './scout-state';
import type {Person,Reaction} from './types';

export const scoutProposalActions=new Set(['acceptCandidate','applyDayDraft','applyDay']);
export function parseScoutProposal(action:string,input:unknown){
  if(action==='acceptCandidate')return {action,...parse(z.object({id,title:text(160).min(1).optional(),category:category.optional(),url:url.optional(),location:text(200).optional(),note:text(8000).optional(),details:z.record(z.string(),z.union([z.string().max(2000),z.number().finite(),z.null()])).optional(),target_revision:z.number().int().optional(),same_subject:z.boolean().optional(),confirm_changes:z.boolean().optional(),booked:z.boolean().optional(),day_id:id.optional(),new_day:z.object({title:text(120),date:date.default(null)}).optional(),timing:text(120).optional(),reaction:z.object({response:z.literal('love').nullable()}).optional(),priority:z.boolean().optional()}),input)} as const;
  if(action==='applyDayDraft')return {action,...parse(z.object({job_id:id,version:z.number().int(),draft:dayDraftSchema,confirm_revision:z.number().int().optional()}),input)} as const;
  if(action==='applyDay')return {action,...parse(z.object({job_id:id,day_id:id,revision:z.number().int(),candidate_ids:z.array(id).min(1).max(4)}),input)} as const;
  throw new HttpError('Unknown action.');
}
export function scoutProposalPlan(user:Person,p:ReturnType<typeof parseScoutProposal>,before:ScoutState,includeEffects=true){
  let state=structuredClone(before),result:Record<string,unknown>={};
  const statements:Statement[]=[],guards=scoutGuards(user,before),guardedJobs=new Set<string>(),stamp=new Date().toISOString();
  const guardJob=(id:string)=>{const job=before.jobs.find(j=>j.id===id);if(job&&!guardedJobs.has(id)){guards.push(jobGuard(job));guardedJobs.add(id);}};
  const accept=(id:string,edit:Parameters<typeof acceptCandidatePlan>[3])=>{
    const candidate=state.candidates.find(c=>c.id===id);if(candidate)guardJob(candidate.job_id);
    const plan=acceptCandidatePlan(user,state,id,edit);statements.push(...plan.statements);return plan.ideaId;
  };
  const changed=()=>{state.trip.revision++;statements.push(query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?',stamp,state.trip.id));};
  if(p.action==='acceptCandidate'){
    if(p.day_id&&p.new_day)throw new HttpError('Choose an existing day or create one.');
    if(p.timing!==undefined&&!p.day_id&&!p.new_day)throw new HttpError('Choose a day for this time.');
    if(p.day_id&&!state.days.some(day=>day.id===p.day_id))throw new HttpError('Choose a day from this trip.');
    const ideaId=accept(p.id,p);let dayId=p.day_id;
    if(p.day_id||p.new_day){
      const prior=state.items.find(item=>item.idea_id===ideaId);
      if(prior&&(p.new_day||prior.day_id!==p.day_id))throw new HttpError('This idea already has a day. Open it to move it.',409);
      if(!prior){
        if(scoutIdea(state,ideaId).booked)throw new HttpError('Open this booked idea to review its day.');
        const scheduled=dayMutationPlan(user,parseDayInput('schedule',{idea_id:ideaId,day_id:p.day_id||null,new_day:p.new_day,timing:p.timing,expected:null}),state,false);
        state={...state,...scheduled.state};statements.push(...scheduled.statements);dayId=String(scheduled.result.dayId);
      }
    }
    const feedback=(action:'reaction'|'priority',data:unknown)=>{
      const snapshot=feedbackSnapshot([[{...scoutIdea(state,ideaId),_trip_revision:state.trip.revision}],state.reactions.filter(r=>r.idea_id===ideaId),state.app.people]);
      const plan=ideaFeedbackPlan(user,parseIdeaFeedback(action,data),snapshot,false);statements.push(...plan.statements);
      state.reactions=[...state.reactions.filter(r=>r.idea_id!==ideaId),...plan.after.reactions as Reaction[]];if(plan.changed)state.trip.revision++;
    };
    if(p.reaction)feedback('reaction',{idea_id:ideaId,response:p.reaction.response});
    if(p.priority!==undefined)feedback('priority',{idea_id:ideaId,enabled:p.priority});
    result={ideaId,...(dayId?{dayId}:{})};
  }else if(p.action==='applyDayDraft'){
    const job=planningJob(state,p.job_id);guardJob(job.id);
    if(job.planning.applied_day_id)return {result:{dayId:job.planning.applied_day_id},statements,guards};
    if(job.planning.version!==p.version)throw new HttpError('This draft changed. Close and reopen it to see the latest version.',409);
    const current=state.app;
    if(planChanged(JSON.parse(job.context),{...current,ideas:current.ideas.filter(i=>!isPassed(i))},job.planning.day_id)&&p.confirm_revision!==current.trip!.revision)throw new HttpError('The plan changed. Compare this draft with the current day, then save the reviewed changes.',409);
    const resolved=validateDraft(state,job,p.draft),days=[...state.days].sort((a,b)=>a.position-b.position||(a.id<b.id?-1:a.id>b.id?1:0));
    const dayId=job.planning.day_id||randomUUID(),day={id:dayId,trip_id:job.trip_id,title:p.draft.title,date:p.draft.date,position:days.length+1};
    state.days=positionDatedDay(days,day).map((day,index)=>({...day,position:index+1}));
    const previous=state.items.filter(item=>item.day_id===dayId);
    state.items=state.items.filter(item=>item.day_id!==dayId||state.reactions.some(r=>r.idea_id===item.idea_id&&r.response==='pass'));
    resolved.forEach(({stop,ideaId},index)=>{
      if(!ideaId)ideaId=accept(stop.candidate_id!,{title:stop.title,same_subject:stop.same_subject});
      else if(stop.candidate_id)accept(stop.candidate_id,{});
      const old=previous.find(item=>item.idea_id===ideaId);
      state.items.push({id:old?.id||randomUUID(),day_id:dayId,idea_id:ideaId,timing:stop.timing,position:index+1});
    });
    statements.push(...dayChangeStatements(before,state));
    job.planning.draft=p.draft;job.planning.applied_day_id=dayId;job.planning.version++;
    statements.push(query('UPDATE ai_jobs SET context=?,updated_at=? WHERE id=?',JSON.stringify({...JSON.parse(job.context),planning:job.planning}),stamp,job.id));
    changed();result={dayId};
  }else{
    const job=state.jobs.find(j=>j.id===p.job_id);if(!job||job.kind!=='day'||job.status!=='ready')throw new HttpError('Choose a completed day proposal.');guardJob(job.id);
    if(state.trip.revision!==p.revision)throw new HttpError('The trip changed while you were reviewing it. Reopen the proposal to see the latest plan.',409);
    if(state.trip.revision!==job.trip_revision&&planChanged(JSON.parse(job.context),state.app,p.day_id))throw new HttpError('The trip changed since this proposal. Review the current day or save these ideas individually.',409);
    const day=state.days.find(d=>d.id===p.day_id);if(!day)throw new HttpError('Choose a day from this trip.');
    for(const id of p.candidate_ids)if(!state.candidates.some(c=>c.id===id&&c.job_id===job.id))throw new HttpError('Selected stops must come from this proposal.');
    const n=Math.max(0,...state.items.filter(item=>item.day_id===day.id).map(item=>item.position));let added=0;
    for(const id of new Set(p.candidate_ids)){
      const ideaId=accept(id,{}),idea=scoutIdea(state,ideaId);
      if(idea.booked||state.items.some(item=>item.idea_id===ideaId))throw new HttpError('A selected stop is already scheduled or booked. Save it individually and review its existing place in the plan.',409);
      state.items.push({id:randomUUID(),day_id:day.id,idea_id:ideaId,timing:idea.unscheduled_timing??'',position:n+(++added)});
    }
    statements.push(...dayChangeStatements(before,state));changed();result={added};
  }
  if(includeEffects)statements.push(...contentChangeStatements(user,dayContent(before),dayContent(state),()=>state.app.people));
  return {result,statements,guards};
}
export async function mutateScoutProposal(user:Person,action:string,input:unknown){
  const p=parseScoutProposal(action,input);
  for(let attempt=0;attempt<3;attempt++){
    const trip=await first<{id:string}>(scoutTripQuery(user,p));if(!trip)throw new HttpError('This item was not found.',404);
    const state=scoutSnapshot(user,trip.id,await readBatch(Object.values(scoutQueries(user,trip.id)))),plan=scoutProposalPlan(user,p,state);
    try{await commit(plan.statements,plan.guards);return plan.result;}
    catch(error){if(attempt<2&&error instanceof HttpError&&error.code==='SCOUT_CHANGED')continue;throw error;}
  }
  throw scoutChanged();
}
