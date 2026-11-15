import {z} from 'zod';
import {id,text,date} from './mutation-values';
import {HttpError} from './errors';
import {activeScoutIdea,scoutIdea,type ScoutState,type StoredJob} from './scout-state';
import type {DayDraft,Planning} from './types';

export const dayDraftSchema=z.object({title:text(120),date,stops:z.array(z.object({same_subject:z.boolean().optional(),idea_id:id.optional(),candidate_id:id.optional(),title:text(160).min(1),timing:text(120)}).refine(s=>Boolean(s.idea_id)!==Boolean(s.candidate_id),'Choose an idea or a suggestion.')).max(40)});
export type PlanJob=StoredJob&{planning:Planning};
export function planningJob(state:ScoutState,jobId:string,ready=true):PlanJob{
  const job=state.jobs.find(j=>j.id===jobId),planning=job&&JSON.parse(job.context).planning as Planning|undefined;
  if(!job||job.kind!=='day'||!planning||(ready&&job.status!=='ready'))throw new HttpError('Choose a completed day draft.');
  return {...job,planning};
}
export function validateDraft(state:ScoutState,job:PlanJob,draft:DayDraft,checkSchedule=true){
  const seen=new Set<string>();
  const resolved=draft.stops.map(stop=>{
    const c=stop.candidate_id?state.candidates.find(c=>c.id===stop.candidate_id&&c.job_id===job.id):undefined;
    if(stop.candidate_id&&(!c||c.status==='dismissed'||c.target_idea_id))throw new HttpError('Choose stops from this draft.');
    const ideaId=stop.idea_id||c?.existing_idea_id||c?.idea_id;
    const key=ideaId||stop.candidate_id!;if(seen.has(key))throw new HttpError('Each stop can appear only once in a day.');seen.add(key);
    if(ideaId){
      activeScoutIdea(state,ideaId);const idea=scoutIdea(state,ideaId);
      const scheduled=state.items.find(item=>item.idea_id===ideaId);
      if(checkSchedule&&scheduled&&scheduled.day_id!==job.planning.day_id)throw new HttpError('A stop is already on another day. Move it in Plan before asking Scout to use it.',409);
      if(checkSchedule&&idea.booked&&(!scheduled||scheduled.day_id!==job.planning.day_id||scheduled.timing!==stop.timing))throw new HttpError('Keep booked stops at their saved day and time.',409);
    }
    return {stop,ideaId};
  });
  if(checkSchedule&&job.planning.day_id){
    const day=state.days.find(d=>d.id===job.planning.day_id);if(!day)throw new HttpError('This day was not found.',404);
    const booked=state.items.filter(item=>item.day_id===day.id&&state.ideas.some(i=>i.id===item.idea_id&&i.booked)&&!state.reactions.some(r=>r.idea_id===item.idea_id&&r.response==='pass')).sort((a,b)=>a.position-b.position||(a.id<b.id?-1:a.id>b.id?1:0));
    if(booked.length&&(draft.date!==day.date||booked.some(b=>!resolved.some(r=>r.ideaId===b.idea_id))))throw new HttpError('Keep booked stops at their saved day and time.',409);
    const kept=resolved.filter(r=>booked.some(b=>b.idea_id===r.ideaId)).map(r=>r.ideaId);
    if(kept.some((id,index)=>id!==booked[index].idea_id))throw new HttpError('Keep booked stops in their saved order.',409);
  }
  return resolved;
}
