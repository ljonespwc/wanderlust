import {randomUUID} from 'node:crypto';
import {query,type Statement} from './sql-types';
import {HttpError} from './errors';
import {suggestionSubjectEdited,differentSubjectDetails} from './suggestion-subject';
import {proposalIdea,sameValue} from './proposal-conflicts';
import {hasRestaurantTips,restaurantTipsOnly,restaurantTipFields} from './restaurant-tips';
import {supportsActivityTips,activityTipFields} from './activity-tips';
import {clearMapMatch,mapIdentityChanged} from './place-types';
import {normalizeDetails} from './mutation-values';
import {candidatePhotoAttachment} from './candidate-photo-plan';
import {activeScoutIdea,scoutIdea,type ScoutState} from './scout-state';
import type {StoredIdea} from './day-plan';
import type {Person,Idea,Details} from './types';

// Mutate only this in-memory proposal; the caller commits all generated writes
// and the original snapshot guards in one transaction, including scheduling.
export function acceptCandidatePlan(user:Person,state:ScoutState,candidateId:string,edit:{title?:string;category?:Idea['category'];url?:string;location?:string;note?:string;details?:Details;target_revision?:number;same_subject?:boolean;confirm_changes?:boolean;booked?:boolean}):{ideaId:string;statements:Statement[]}{
  const statements:Statement[]=[],stamp=new Date().toISOString();
  const c=state.candidates.find(c=>c.id===candidateId);if(!c)throw new HttpError('Suggestion not found.',404);
  for(const ideaId of [c.idea_id,c.existing_idea_id,c.target_idea_id])if(ideaId)activeScoutIdea(state,ideaId);
  if(c.status==='accepted')return {ideaId:c.idea_id!,statements};
  if(c.status==='dismissed')throw new HttpError('Undo dismissal before adding this idea.');
  const originalDetails=JSON.parse(c.details) as Details;
  const editedSubject={title:edit.title??c.title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location};
  const subjectEdited=!c.target_idea_id&&!c.existing_idea_id&&suggestionSubjectEdited(c,editedSubject);
  if(subjectEdited&&edit.same_subject===undefined)throw new HttpError('Confirm whether this is still the same place.');
  const differentSubject=subjectEdited&&edit.same_subject===false;
  if(differentSubject)edit={...edit,details:differentSubjectDetails({...c,details:originalDetails,sources:JSON.parse(c.sources)},edit.details),url:edit.url===undefined||edit.url===c.url?'':edit.url,note:edit.note===undefined||edit.note===c.reason?'':edit.note};
  const tips=Boolean(c.target_idea_id&&c.category==='food'&&hasRestaurantTips(originalDetails));
  const activityUpdate=Boolean(c.target_idea_id&&supportsActivityTips(c.category)&&originalDetails._activityTipsVersion==='1');
  const candidateDetails=tips?restaurantTipsOnly(edit.details||originalDetails):{...edit.details||originalDetails};
  if(c.target_idea_id)for(const key of Object.keys(candidateDetails))if(key.startsWith('_'))delete candidateDetails[key];
  if(tips&&!restaurantTipFields(candidateDetails).length)throw new HttpError('There are no tips to save. Ask Scout again.');delete candidateDetails.planTime;delete candidateDetails.beforeBookedIdeaId;
  const title=edit.title||c.title,details=normalizeDetails({...candidateDetails,...(differentSubject?{_candidateSubjectChanged:'1'}:tips?{_restaurantTipsVersion:'1',_restaurantTipsCheckedAt:c.evidence_date,_restaurantTipsNotes:c.gaps||''}:{evidenceDate:c.evidence_date,...(activityUpdate?{_activityTipsVersion:'1',evidenceNotes:c.gaps||''}:c.gaps?{evidenceNotes:c.gaps}:{})})});let ideaId:string;
  const reference=c;
  if(reference.existing_idea_id){
    const existing=scoutIdea(state,reference.existing_idea_id);if(existing.trip_id!==c.trip_id)throw new HttpError('This idea belongs to a different trip.');
    ideaId=existing.id;
  }else if(c.target_idea_id){
    const target=scoutIdea(state,c.target_idea_id);if(target.trip_id!==c.trip_id)throw new HttpError('Suggestion and idea belong to different trips.');
    if(edit.target_revision!==target.revision)throw new HttpError('This idea changed while you were reviewing it. Reopen the details to see the latest version.',409);
    const job=state.jobs.find(j=>j.id===c.job_id);
    const base=job?JSON.parse(job.context).ideas?.find((i:Idea)=>i.id===target.id) as Idea|undefined:undefined;
    const latest={...target,details:JSON.parse(target.details),sources:JSON.parse(target.sources),media:[],reactions:[]};
    if(base){
      if(suggestionSubjectEdited(base,latest)||base.booked!==latest.booked)throw new HttpError('The place or its booking changed since this preview. Keep the current idea and discard these old suggested details.',409);
      if(!sameValue(proposalIdea(base),proposalIdea(latest))&&!edit.confirm_changes)throw new HttpError('Saved details changed. Review them before saving.',409,'DETAILS_CHANGED');
    }else if(reference.target_revision!==target.revision)throw new HttpError('The original idea changed since this preview and has no comparison snapshot. Keep its current details.',409);
    ideaId=target.id;const previous=JSON.parse(target.details as unknown as string) as Details;
    if(tips)for(const [key] of restaurantTipFields(previous))delete previous[key];
    if(activityUpdate)for(const [key] of activityTipFields(previous))delete previous[key];
    const merged={...previous,...details};
    if(mapIdentityChanged({...target,details:previous},{...target,title,details:merged}))clearMapMatch(merged);
    Object.assign(target,{title,details:JSON.stringify(merged),sources:c.sources,enriched:1,revision:target.revision+1,updated_at:stamp});
    statements.push(query('UPDATE ideas SET title=?,details=?,sources=?,enriched=1,revision=revision+1,updated_at=? WHERE id=?',title,target.details,c.sources,stamp,ideaId));
  }else{
    const job=state.jobs.find(j=>j.id===c.job_id);
    const capture=job?JSON.parse(job.context).capture as Idea|undefined:undefined;
    const original=job?.kind==='extract'?scoutIdea(state,JSON.parse(job.selected_ids)[0]):null;
    if(mapIdentityChanged({...c,details:originalDetails},{title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location,details}))clearMapMatch(details);
    ideaId=randomUUID();
    const idea:StoredIdea={id:ideaId,trip_id:c.trip_id,title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location,note:edit.note??(original?'':capture?.note||c.reason),details:JSON.stringify(details),sources:differentSubject?'[]':c.sources,contributor_id:original?.contributor_id||user.id,origin:original||capture?'human':'ai',enriched:!differentSubject&&(original||capture)?1:0,candidate_id:c.id,booked:edit.booked?1:0,revision:1,created_at:stamp,updated_at:stamp};
    state.ideas.push(idea);
    statements.push(query('INSERT INTO ideas(id,trip_id,title,category,url,location,note,details,sources,contributor_id,origin,enriched,candidate_id,booked,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',idea.id,idea.trip_id,idea.title,idea.category,idea.url,idea.location,idea.note,idea.details,idea.sources,idea.contributor_id,idea.origin,idea.enriched,c.id,idea.booked,stamp,stamp));
  }
  c.status='accepted';c.idea_id=ideaId;state.trip.revision++;
  statements.push(query("UPDATE ai_candidates SET status='accepted',idea_id=? WHERE id=?",ideaId,c.id),candidatePhotoAttachment(c.id,ideaId),query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?',stamp,c.trip_id));return {ideaId,statements};
}

