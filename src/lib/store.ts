import {asUser,requireTrip} from './access';
import {tripCreationPlan} from './trip-creation';
import {tripEditPlan} from './trip-edit';
import {parseIdeaCreation,ideaCreationPlan} from './idea-creation';
import {commitSync,readBatchSync} from './sql';
import {parseIdeaFeedback,feedbackQueries,feedbackSnapshot,ideaFeedbackPlan} from './idea-feedback';
import {parseDayInput,dayQueries,daySnapshot,dayMutationPlan} from './day-plan';
import {parseIdeaEdit,ideaEditQueries,ideaEditSnapshot,ideaEditPlan} from './idea-edit';
import {parseTransportEntry,transportEntryQueries,transportEntryPlan} from './transport-entry';
import {appState} from './app-state';
export {appState} from './app-state';
import {parse} from './validation';
export {parse} from './validation';
import {attachCandidatePhoto} from './candidate-photo-store';
import {suggestionSubjectEdited,differentSubjectDetails} from './suggestion-subject';
import {proposalIdea,sameValue,planChanged} from './proposal-conflicts';
import { randomUUID } from 'node:crypto';
import { captureContent,recordContentChanges,companionActions,companionMutate } from './companion';
import { z } from 'zod';
import {saveTravelStyle} from './travel-style-store';
import { db, now, maintenance } from './db';
import { HttpError } from './auth';
import {isPassed} from './companion-types';
import {positionDatedDay} from './day-order';
import {passedCandidateIdea} from './journeys';
import {scoutSelection} from './scout';
import {hasRestaurantTips,restaurantTipsOnly,restaurantTipFields} from './restaurant-tips';
import {supportsActivityTips,activityTipFields} from './activity-tips';
import {clearMapMatch,mapIdentityChanged} from './place-types';
import type { AppState, Candidate, Day, DayItem, Idea, Job, Person, Trip, Details, Planning, DayDraft } from './types';

import {text,id,category,date,url,ideaFields,normalizeDetails} from './mutation-values';
function row<T>(sql:string,...args:(string|number|null)[]) {return db().prepare(sql).get(...args) as T|undefined;}
function rows<T>(sql:string,...args:(string|number|null)[]) {return db().prepare(sql).all(...args) as T[];}
export function getTrip(tripId:string) {requireTrip(tripId);const t=row<Trip>('SELECT * FROM trips WHERE id=?',tripId);if(!t)throw new HttpError('This trip was not found.',404);return t;}
export function getIdea(ideaId:string) {const i=row<Idea>('SELECT * FROM ideas WHERE id=?',ideaId);if(!i)throw new HttpError('This idea was not found.',404);requireTrip(i.trip_id);return i;}
function requireActiveIdea(ideaId:string){if(row('SELECT 1 FROM reactions WHERE idea_id=? AND response=?',ideaId,'pass'))throw new HttpError('This idea was passed. Bring it back from Passed in Ideas first.',409);}
function scoutContext(state:AppState){return {ideas:state.ideas.filter(i=>!isPassed(i)),days:state.days,dayItems:state.dayItems,dismissed:[...state.candidates.filter(c=>c.status==='dismissed'),...state.ideas.filter(isPassed)].map(({title,url})=>({title,url}))};}
function saveDayOrder(days:Day[]) {const update=db().prepare('UPDATE trip_days SET position=? WHERE id=?');days.forEach((day,index)=>update.run(index+1,day.id));}
function changed(tripId:string) {db().prepare('UPDATE trips SET revision=revision+1, updated_at=? WHERE id=?').run(now(),tripId);}
function writable() {if(maintenance())throw new HttpError('A backup is in progress. Your input is safe; try saving again shortly.',503);}
export function mutate(user:Person,raw:unknown):Record<string,unknown> {
  return asUser(user,()=>{
  const envelope=parse(z.object({action:text(60).min(1),data:z.unknown()}),raw);
  if(envelope.action==='createTrip'){const plan=tripCreationPlan(user,envelope.data);commitSync(plan.statements,plan.guards);return {tripId:plan.tripId};}
  if(envelope.action==='editTrip'){const plan=tripEditPlan(user,envelope.data);commitSync(plan.statements,plan.guards);return {};}
  if(envelope.action==='saveTravelStyle')return saveTravelStyle(user,envelope.data);
  if(companionActions.has(envelope.action))return companionMutate(user,envelope.action,envelope.data);
  return db().transaction(()=>{
    const scope=contentTrip(envelope.action,envelope.data),before=scope!==null?captureContent(scope):null;
    const result=mutateCore(user,raw);
    if(before)recordContentChanges(user,before,captureContent(scope||String(result.tripId)),envelope.action==='createTripDays'?String(result.tripId):undefined);
    return result;
  })();
  });
}
// Return null for operations that do not alter trip content; undefined for a
// new trip. Resolve IDs server-side, never from an untrusted alternate trip ID.
function contentTrip(action:string,data:unknown):string|null|undefined {
 if(action==='createTrip')return undefined;
 const value=z.object({id:id.optional(),trip_id:id.optional(),idea_id:id.optional(),job_id:id.optional()}).safeParse(data);
 if(!value.success)return null;
 const p=value.data;
 if(['createIdea','saveFlights','saveTrain','addDay','createTripDays','reorderDays'].includes(action))return p.trip_id?getTrip(p.trip_id).id:null;
 if(action==='editTrip')return p.id?getTrip(p.id).id:null;
 if(['editIdea','linkPlace'].includes(action))return p.id?getIdea(p.id).trip_id:null;
 if(['reaction','priority','comment','schedule'].includes(action))return p.idea_id?getIdea(p.idea_id).trip_id:null;
 const table=['editDay','deleteDay'].includes(action)?'trip_days':action==='acceptCandidate'?'ai_candidates':['applyDayDraft','applyDay'].includes(action)?'ai_jobs':null;
 if(!table)return null;
 const key=p.job_id||p.id;
 const entity=key?row<{trip_id:string}>(`SELECT trip_id FROM ${table} WHERE id=?`,key):undefined;
 return entity?getTrip(entity.trip_id).id:null;
}
function priorCreation(user:Person,tripId:string,action:string,entryId?:string){
 if(!entryId)return;
 return row<{entity_id:string}>('SELECT entity_id FROM creation_receipts WHERE user_id=? AND trip_id=? AND action=? AND entry_id=?',user.id,tripId,action,entryId)?.entity_id;
}
function mutateCore(user:Person,raw:unknown):Record<string,unknown> {
  writable();
  const envelope=parse(z.object({action:text(60).min(1),data:z.unknown()}),raw);
  const v=envelope.data;
  switch(envelope.action){
    case 'createIdea':{
      const p=parseIdeaCreation(v);getTrip(p.trip_id);const prior=priorCreation(user,p.trip_id,'createIdea',p.entry_id);if(prior)return {ideaId:prior};
      // The enclosing Node mutation records the complete composite change,
      // including flights/trains that create ideas before scheduling them.
      const plan=ideaCreationPlan(user,p,false);commitSync(plan.statements,plan.guards);return {ideaId:plan.ideaId};
    }
    case 'saveFlights':case 'saveTrain':{
      const p=parseTransportEntry(envelope.action,v),snapshot=daySnapshot(readBatchSync(transportEntryQueries(user,p)));
      const plan=transportEntryPlan(user,p,snapshot,false);commitSync(plan.statements,plan.guards);return plan.result;
    }
    case 'editIdea':case 'linkPlace':{
      const p=parseIdeaEdit(envelope.action,v),snapshot=ideaEditSnapshot(readBatchSync(ideaEditQueries(user,p)));
      const plan=ideaEditPlan(user,p,snapshot,false);commitSync(plan.statements,plan.guards);return {};
    }
    case 'reaction':case 'priority':case 'comment':{
      const p=parseIdeaFeedback(envelope.action,v),snapshot=feedbackSnapshot(readBatchSync(feedbackQueries(user,p.idea_id)));
      const plan=ideaFeedbackPlan(user,p,snapshot,false);commitSync(plan.statements,plan.guards);return {};
    }
    case 'addDay':case 'createTripDays':case 'editDay':case 'reorderDays':case 'deleteDay':case 'schedule':{
      const p=parseDayInput(envelope.action,v),snapshot=daySnapshot(readBatchSync(dayQueries(user,p)));
      const plan=dayMutationPlan(user,p,snapshot,false);commitSync(plan.statements,plan.guards);return plan.result;
    }
    case 'createJob':{
      if(!process.env.GEMINI_API_KEY)throw new HttpError('The scout is not connected yet. You can keep planning together.');
      const p=parse(z.object({trip_id:id,kind:z.enum(['extract','similar','research','compare','day']),brief:text(4000).min(1),selected_ids:z.array(id).max(20).default([]),parent_id:id.optional(),capture:ideaFields.optional(),scout:z.object({category:z.enum(['all','stay','flight','activity','tour','hike','food','other']),area:text(200),origin:text(200).optional(),near:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).optional()}).optional(),planning:z.object({day_id:id.nullable(),title:text(120),date,draft:dayDraftSchema.optional()}).optional(),dining:z.object({area:text(200).min(1),day_id:id.optional(),idea_id:id.optional(),near:z.object({lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180)}).optional()}).optional()}),v);
      const state=appState(user,p.trip_id);let selected=state.ideas.filter(i=>p.selected_ids.includes(i.id));if(selected.length!==new Set(p.selected_ids).size)throw new HttpError('Selected ideas must belong to this trip.');
      selected.forEach(i=>requireActiveIdea(i.id));
      if(p.dining?.idea_id)requireActiveIdea(p.dining.idea_id);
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
      if(p.parent_id&&!row<Job>('SELECT id FROM ai_jobs WHERE id=? AND trip_id=?',p.parent_id,p.trip_id))throw new HttpError('Research context was not found.');
      if(p.dining&&(p.kind!=='research'||p.planning))throw new HttpError('Use a restaurant request for places to eat.');
      if(p.dining?.day_id&&!state.days.some(d=>d.id===p.dining!.day_id))throw new HttpError('Choose a day from this trip.');
      if(p.dining?.idea_id&&!state.ideas.some(i=>i.id===p.dining!.idea_id))throw new HttpError('Choose an idea from this trip.');
      if(p.planning){
        if(p.kind!=='day')throw new HttpError('Day planning needs a day request.');
        if(p.planning.day_id&&!state.days.some(d=>d.id===p.planning!.day_id))throw new HttpError('Choose a day from this trip.');
        if(p.planning.draft){
          if(!p.parent_id)throw new HttpError('Choose the draft to refine.');
          const parent=planningJob(p.parent_id);if(parent.trip_id!==p.trip_id||parent.planning.day_id!==p.planning.day_id)throw new HttpError('Choose a draft for this day.');
          validateDraft(parent,p.planning.draft,false);
        }
      }
      const captureKey=JSON.stringify(p.capture||null);
      const duplicate=!p.planning&&!p.dining&&row<{id:string}>('SELECT id FROM ai_jobs WHERE trip_id=? AND kind=? AND brief=? AND selected_ids=? AND status IN (\'queued\',\'researching\') AND COALESCE(json_extract(context,\'$.travelStyle.version\'),0)=? AND COALESCE(json_extract(context,\'$.capture\'),\'null\')=? AND (?=\'null\' OR user_id=?) AND COALESCE(json_extract(context,\'$.scout\'),\'null\')=?',p.trip_id,p.kind,p.brief,JSON.stringify(p.selected_ids),state.travelStyle.version,captureKey,captureKey,user.id,JSON.stringify(p.scout||null));if(duplicate)return {jobId:duplicate.id};
      const jobId=randomUUID();
      const context={scout:p.scout,capture:p.capture,travelStyle:state.travelStyle,trip:state.trip,people:state.people.map(({id,name})=>({id,name})),...scoutContext(state),parent:p.parent_id?{...state.jobs.find(j=>j.id===p.parent_id),candidates:state.candidates.filter(c=>c.job_id===p.parent_id&&!passedCandidateIdea(c,state.ideas))}:null,...(p.planning?{planning:{...p.planning,draft:undefined,version:1},refiningDraft:p.planning.draft}:{} )};
      db().prepare('INSERT INTO ai_jobs (id,trip_id,user_id,kind,brief,selected_ids,parent_id,trip_revision,context,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,\'queued\',?,?)').run(jobId,p.trip_id,user.id,p.kind,p.brief,JSON.stringify(p.selected_ids),p.parent_id||null,state.trip!.revision,JSON.stringify({...context,...(p.dining?{dining:p.dining,previousRestaurants:state.candidates.filter(c=>c.category==='food').slice(-60).map(c=>({title:c.title,location:c.location}))}:{})}),now(),now());return {jobId};
    }
    case 'cancelJob':{
      const p=parse(z.object({id}),v);ownedEntity('ai_jobs',p.id);db().prepare("UPDATE ai_jobs SET status='cancelled',updated_at=? WHERE id=? AND status IN ('queued','researching')").run(now(),p.id);return {};
    }
    case 'retryJob':{
      const p=parse(z.object({id}),v);const j=row<{trip_id:string;kind:string;selected_ids:string;context:string}>('SELECT trip_id,kind,selected_ids,context FROM ai_jobs WHERE id=? AND status IN (\'failed\',\'cancelled\')',p.id);if(!j)throw new HttpError('This request cannot be retried.');
      const state=appState(user,j.trip_id),context=JSON.parse(j.context);let selectedIds=JSON.parse(j.selected_ids) as string[];selectedIds.forEach(requireActiveIdea);
      if(context.scout){
        selectedIds=scoutSelection(state.ideas,context.scout.category,selectedIds);
        const selected=state.ideas.filter(i=>selectedIds.includes(i.id));
        if(j.kind==='compare'&&(selected.length<2||selected.length>4||new Set(selected.map(i=>i.category)).size!==1))throw new HttpError('Choose two to four ideas of the same type to compare.');
      }
      if(context.dining?.idea_id)requireActiveIdea(context.dining.idea_id);
      db().prepare("UPDATE ai_jobs SET status='queued',error='',claimed_at=NULL,trip_revision=?,selected_ids=?,context=?,updated_at=? WHERE id=?").run(state.trip!.revision,JSON.stringify(selectedIds),JSON.stringify({...context,travelStyle:state.travelStyle,trip:state.trip,people:state.people.map(({id,name})=>({id,name})),...scoutContext(state)}),now(),p.id);return {};
    }
    case 'candidateStatus':{
      const p=parse(z.object({id,status:z.enum(['pending','dismissed'])}),v);ownedEntity('ai_candidates',p.id);db().prepare("UPDATE ai_candidates SET status=? WHERE id=? AND status!='accepted'").run(p.status,p.id);return {};
    }
    case 'acceptCandidate':{
      const p=parse(z.object({id,title:text(160).min(1).optional(),category:category.optional(),url:url.optional(),location:text(200).optional(),note:text(8000).optional(),details:z.record(z.string(),z.union([z.string().max(2000),z.number().finite(),z.null()])).optional(),target_revision:z.number().int().optional(),same_subject:z.boolean().optional(),confirm_changes:z.boolean().optional(),booked:z.boolean().optional(),day_id:id.optional(),new_day:z.object({title:text(120),date:date.default(null)}).optional(),timing:text(120).optional(),reaction:z.object({response:z.literal('love').nullable()}).optional(),priority:z.boolean().optional()}),v);
      if(p.day_id&&p.new_day)throw new HttpError('Choose an existing day or create one.');
      if(p.timing!==undefined&&!p.day_id&&!p.new_day)throw new HttpError('Choose a day for this time.');
      if(p.day_id){const candidate=row<Candidate>('SELECT * FROM ai_candidates WHERE id=?',p.id),day=row<Day>('SELECT * FROM trip_days WHERE id=?',p.day_id);if(!candidate||!day||day.trip_id!==candidate.trip_id)throw new HttpError('Choose a day from this trip.');}
      const result=acceptCandidate(user,p.id,p);
      const ideaId=String(result.ideaId);let dayId=p.day_id;
      if(p.day_id||p.new_day){const prior=row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',ideaId);if(prior&&(p.new_day||prior.day_id!==p.day_id))throw new HttpError('This idea already has a day. Open it to move it.',409);if(!prior){if(getIdea(ideaId).booked)throw new HttpError('Open this booked idea to review its day.');const scheduled=mutateCore(user,{action:'schedule',data:{idea_id:ideaId,day_id:p.day_id||null,new_day:p.new_day,timing:p.timing,expected:null}});dayId=String(scheduled.dayId);}}
      if(p.reaction)mutateCore(user,{action:'reaction',data:{idea_id:ideaId,response:p.reaction.response}});
      if(p.priority!==undefined)mutateCore(user,{action:'priority',data:{idea_id:ideaId,enabled:p.priority}});
      return {...result,...(dayId?{dayId}:{})};
    }
    case 'saveDayDraft':{
      const p=parse(z.object({job_id:id,version:z.number().int(),draft:dayDraftSchema}),v),job=planningJob(p.job_id);
      if(job.planning.applied_day_id)throw new HttpError('This draft is already in your plan. Edit the day there.',409);
      if(job.planning.version!==p.version)throw new HttpError('This draft changed. Close and reopen it to see the latest version.',409);
      validateDraft(job,p.draft,false);job.planning.draft=p.draft;job.planning.version++;savePlanning(job);return {version:job.planning.version};
    }
    case 'dismissDayDraft':{
      const p=parse(z.object({job_id:id,dismissed:z.boolean()}),v),job=planningJob(p.job_id,false);
      job.planning.dismissed=p.dismissed;savePlanning(job);return {};
    }
    case 'applyDayDraft':{
      const p=parse(z.object({job_id:id,version:z.number().int(),draft:dayDraftSchema,confirm_revision:z.number().int().optional()}),v),job=planningJob(p.job_id);
      if(job.planning.applied_day_id)return {dayId:job.planning.applied_day_id};
      if(job.planning.version!==p.version)throw new HttpError('This draft changed. Close and reopen it to see the latest version.',409);
      const current=appState(user,job.trip_id);
      if(planChanged(JSON.parse(job.context),{...current,ideas:current.ideas.filter(i=>!isPassed(i))},job.planning.day_id)&&p.confirm_revision!==current.trip!.revision)throw new HttpError('The plan changed. Compare this draft with the current day, then save the reviewed changes.',409);
      const resolved=validateDraft(job,p.draft);
      const days=rows<Day>('SELECT * FROM trip_days WHERE trip_id=? ORDER BY position,id',job.trip_id);
      let dayId=job.planning.day_id;
      if(!dayId){dayId=randomUUID();const n=row<{n:number}>('SELECT COALESCE(MAX(position),0)+1 n FROM trip_days WHERE trip_id=?',job.trip_id)!.n;db().prepare('INSERT INTO trip_days VALUES (?,?,?,?,?)').run(dayId,job.trip_id,p.draft.title,p.draft.date,n);}
      else db().prepare('UPDATE trip_days SET title=?,date=? WHERE id=?').run(p.draft.title,p.draft.date,dayId);
      saveDayOrder(positionDatedDay(days,{id:dayId,trip_id:job.trip_id,title:p.draft.title,date:p.draft.date,position:days.length+1}));
      const previous=rows<DayItem>('SELECT * FROM day_items WHERE day_id=?',dayId);
      db().prepare("DELETE FROM day_items WHERE day_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=day_items.idea_id AND r.response='pass')").run(dayId);
      resolved.forEach(({stop,ideaId},index)=>{
        if(!ideaId)ideaId=String(acceptCandidate(user,stop.candidate_id!,{title:stop.title,same_subject:stop.same_subject}).ideaId);
        else if(stop.candidate_id)acceptCandidate(user,stop.candidate_id!,{});
        const old=previous.find(item=>item.idea_id===ideaId);
        db().prepare('INSERT INTO day_items VALUES (?,?,?,?,?)').run(old?.id||randomUUID(),dayId,ideaId,stop.timing,index+1);
      });
      job.planning.draft=p.draft;job.planning.applied_day_id=dayId;job.planning.version++;savePlanning(job);changed(job.trip_id);return {dayId};
    }
    case 'applyDay':{
      const p=parse(z.object({job_id:id,day_id:id,revision:z.number().int(),candidate_ids:z.array(id).min(1).max(4)}),v);
      return db().transaction(()=>{
        const job=row<Job & {context:string}>('SELECT * FROM ai_jobs WHERE id=?',p.job_id);if(!job||job.kind!=='day'||job.status!=='ready')throw new HttpError('Choose a completed day proposal.');
        const trip=getTrip(job.trip_id);if(trip.revision!==p.revision)throw new HttpError('The trip changed while you were reviewing it. Reopen the proposal to see the latest plan.',409);
        if(trip.revision!==job.trip_revision&&planChanged(JSON.parse(job.context),appState(user,trip.id),p.day_id))throw new HttpError('The trip changed since this proposal. Review the current day or save these ideas individually.',409);
        const day=row<Day>('SELECT * FROM trip_days WHERE id=? AND trip_id=?',p.day_id,trip.id);if(!day)throw new HttpError('Choose a day from this trip.');
        for(const cid of p.candidate_ids){const c=row<Candidate>('SELECT * FROM ai_candidates WHERE id=? AND job_id=?',cid,job.id);if(!c)throw new HttpError('Selected stops must come from this proposal.');}
        const n=row<{n:number}>('SELECT COALESCE(MAX(position),0) n FROM day_items WHERE day_id=?',day.id)!.n;
        let added=0;
        for(const cid of [...new Set(p.candidate_ids)]){
          const result=acceptCandidate(user,cid,{});const ideaId=String(result.ideaId);const idea=getIdea(ideaId);
          if(idea.booked||row<DayItem>('SELECT id FROM day_items WHERE idea_id=?',ideaId))throw new HttpError('A selected stop is already scheduled or booked. Save it individually and review its existing place in the plan.',409);
          db().prepare('INSERT INTO day_items VALUES (?,?,?,?,?)').run(randomUUID(),day.id,ideaId,'',n+(++added));
        }changed(trip.id);return {added};
      })();
    }
    default:throw new HttpError('Unknown action.');
  }
}
function acceptCandidate(user:Person,candidateId:string,edit:{title?:string;category?:Idea['category'];url?:string;location?:string;note?:string;details?:Details;target_revision?:number;same_subject?:boolean;confirm_changes?:boolean;booked?:boolean}):Record<string,unknown>{
  const c=row<Candidate & {details:string;sources:string}>('SELECT * FROM ai_candidates WHERE id=?',candidateId);if(!c)throw new HttpError('Suggestion not found.',404);getTrip(c.trip_id);
  for(const ideaId of [c.idea_id,c.existing_idea_id,c.target_idea_id])if(ideaId)requireActiveIdea(ideaId);
  if(c.status==='accepted')return {ideaId:c.idea_id};
  if(c.status==='dismissed')throw new HttpError('Undo dismissal before adding this idea.');
  const originalDetails=JSON.parse(c.details) as Details;
  const editedSubject={title:edit.title??c.title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location};
  const subjectEdited=!c.target_idea_id&&!c.existing_idea_id&&suggestionSubjectEdited(c,editedSubject);
  if(subjectEdited&&edit.same_subject===undefined)throw new HttpError('Confirm whether this is still the same place.');
  const differentSubject=subjectEdited&&edit.same_subject===false;
  if(differentSubject)edit={...edit,details:differentSubjectDetails({...c,details:originalDetails},edit.details),url:edit.url===undefined||edit.url===c.url?'':edit.url,note:edit.note===undefined||edit.note===c.reason?'':edit.note};
  const tips=Boolean(c.target_idea_id&&c.category==='food'&&hasRestaurantTips(originalDetails));
  const activityUpdate=Boolean(c.target_idea_id&&supportsActivityTips(c.category)&&originalDetails._activityTipsVersion==='1');
  const candidateDetails=tips?restaurantTipsOnly(edit.details||originalDetails):{...edit.details||originalDetails};
  if(c.target_idea_id)for(const key of Object.keys(candidateDetails))if(key.startsWith('_'))delete candidateDetails[key];
  if(tips&&!restaurantTipFields(candidateDetails).length)throw new HttpError('There are no tips to save. Ask Scout again.');delete candidateDetails.planTime;delete candidateDetails.beforeBookedIdeaId;
  const title=edit.title||c.title,details=normalizeDetails({...candidateDetails,...(differentSubject?{_candidateSubjectChanged:'1'}:tips?{_restaurantTipsVersion:'1',_restaurantTipsCheckedAt:c.evidence_date,_restaurantTipsNotes:c.gaps||''}:{evidenceDate:c.evidence_date,...(activityUpdate?{_activityTipsVersion:'1',evidenceNotes:c.gaps||''}:c.gaps?{evidenceNotes:c.gaps}:{})})});let ideaId:string;
  const reference=c as typeof c & {existing_idea_id:string|null;target_revision:number|null};
  if(reference.existing_idea_id){
    const existing=getIdea(reference.existing_idea_id);if(existing.trip_id!==c.trip_id)throw new HttpError('This idea belongs to a different trip.');
    ideaId=existing.id;
  }else if(c.target_idea_id){
    const target=getIdea(c.target_idea_id);if(target.trip_id!==c.trip_id)throw new HttpError('Suggestion and idea belong to different trips.');
    if(edit.target_revision!==target.revision)throw new HttpError('This idea changed while you were reviewing it. Reopen the details to see the latest version.',409);
    const job=row<{context:string}>('SELECT context FROM ai_jobs WHERE id=?',c.job_id);
    const base=job?JSON.parse(job.context).ideas?.find((i:Idea)=>i.id===target.id) as Idea|undefined:undefined;
    const latest={...target,details:JSON.parse(target.details as unknown as string)};
    if(base){
      if(suggestionSubjectEdited(base,latest)||base.booked!==latest.booked)throw new HttpError('The place or its booking changed since this preview. Keep the current idea and discard these old suggested details.',409);
      if(!sameValue(proposalIdea(base),proposalIdea(latest))&&!edit.confirm_changes)throw new HttpError('Saved details changed. Review them before saving.',409,'DETAILS_CHANGED');
    }else if(reference.target_revision!==target.revision)throw new HttpError('The original idea changed since this preview and has no comparison snapshot. Keep its current details.',409);
    ideaId=target.id;const previous=JSON.parse(target.details as unknown as string) as Details;
    if(tips)for(const [key] of restaurantTipFields(previous))delete previous[key];
    if(activityUpdate)for(const [key] of activityTipFields(previous))delete previous[key];
    const merged={...previous,...details};
    if(mapIdentityChanged({...target,details:previous},{...target,title,details:merged}))clearMapMatch(merged);
    db().prepare('UPDATE ideas SET title=?,details=?,sources=?,enriched=1,revision=revision+1,updated_at=? WHERE id=?').run(title,JSON.stringify(merged),c.sources,now(),ideaId);
  }else{
    const job=row<{kind:string;selected_ids:string;context:string}>('SELECT kind,selected_ids,context FROM ai_jobs WHERE id=?',c.job_id);
    const capture=job?JSON.parse(job.context).capture as Idea|undefined:undefined;
    const original=job?.kind==='extract'?getIdea(JSON.parse(job.selected_ids)[0]):null;
    if(mapIdentityChanged({...c,details:originalDetails},{title,category:edit.category??c.category,url:edit.url??c.url,location:edit.location??c.location,details}))clearMapMatch(details);
    ideaId=randomUUID();db().prepare('INSERT INTO ideas (id,trip_id,title,category,url,location,note,details,sources,contributor_id,origin,enriched,candidate_id,booked,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(ideaId,c.trip_id,title,edit.category??c.category,edit.url??c.url,edit.location??c.location,edit.note??(original?'':capture?.note||c.reason),JSON.stringify(details),differentSubject?'[]':c.sources,original?.contributor_id||user.id,original||capture?'human':'ai',!differentSubject&&(original||capture)?1:0,c.id,edit.booked?1:0,now(),now());
  }
  db().prepare("UPDATE ai_candidates SET status='accepted',idea_id=? WHERE id=?").run(ideaId,c.id);attachCandidatePhoto(c.id,ideaId);changed(c.trip_id);return {ideaId};
}

const dayDraftSchema=z.object({title:text(120),date,stops:z.array(z.object({same_subject:z.boolean().optional(),idea_id:id.optional(),candidate_id:id.optional(),title:text(160).min(1),timing:text(120)}).refine(s=>Boolean(s.idea_id)!==Boolean(s.candidate_id),'Choose an idea or a suggestion.')).max(40)});
type PlanJob=Job & {context:string;planning:Planning};
function planningJob(jobId:string,ready=true):PlanJob{
 const job=row<Job & {context:string}>('SELECT * FROM ai_jobs WHERE id=?',jobId);
 const planning=job&&JSON.parse(job.context).planning as Planning|undefined;
 if(!job||job.kind!=='day'||!planning||(ready&&job.status!=='ready'))throw new HttpError('Choose a completed day draft.');
 getTrip(job.trip_id);return {...job,planning};
}
function savePlanning(job:PlanJob){db().prepare('UPDATE ai_jobs SET context=?,updated_at=? WHERE id=?').run(JSON.stringify({...JSON.parse(job.context),planning:job.planning}),now(),job.id);}
function validateDraft(job:PlanJob,draft:DayDraft,checkSchedule=true){
 const seen=new Set<string>();
 const resolved=draft.stops.map(stop=>{
   const c=stop.candidate_id?row<Candidate>('SELECT * FROM ai_candidates WHERE id=? AND job_id=?',stop.candidate_id,job.id):undefined;
   if(stop.candidate_id&&(!c||c.status==='dismissed'||c.target_idea_id))throw new HttpError('Choose stops from this draft.');
   const ideaId=stop.idea_id||c?.existing_idea_id||c?.idea_id;
   const key=ideaId||stop.candidate_id!;if(seen.has(key))throw new HttpError('Each stop can appear only once in a day.');seen.add(key);
   if(ideaId){
     requireActiveIdea(ideaId);const idea=getIdea(ideaId);if(idea.trip_id!==job.trip_id)throw new HttpError('Choose ideas from this trip.');
     const scheduled=row<DayItem>('SELECT * FROM day_items WHERE idea_id=?',ideaId);
     if(checkSchedule&&scheduled&&scheduled.day_id!==job.planning.day_id)throw new HttpError('A stop is already on another day. Move it in Plan before asking Scout to use it.',409);
     if(checkSchedule&&idea.booked&&(!scheduled||scheduled.day_id!==job.planning.day_id||scheduled.timing!==stop.timing))throw new HttpError('Keep booked stops at their saved day and time.',409);
   }
   return {stop,ideaId};
 });
 if(checkSchedule&&job.planning.day_id){
   const day=row<Day>('SELECT * FROM trip_days WHERE id=? AND trip_id=?',job.planning.day_id,job.trip_id);if(!day)throw new HttpError('This day was not found.',404);
   const booked=rows<DayItem>("SELECT di.* FROM day_items di JOIN ideas i ON i.id=di.idea_id WHERE day_id=? AND i.booked=1 AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') ORDER BY di.position,di.id",day.id);
   if(booked.length&&(draft.date!==day.date||booked.some(b=>!resolved.some(r=>r.ideaId===b.idea_id))))throw new HttpError('Keep booked stops at their saved day and time.',409);
   const kept=resolved.filter(r=>booked.some(b=>b.idea_id===r.ideaId)).map(r=>r.ideaId);
   if(kept.some((id,index)=>id!==booked[index].idea_id))throw new HttpError('Keep booked stops in their saved order.',409);
 }
 return resolved;
}

function ownedEntity(table:'ai_jobs'|'ai_candidates',id:string){const entity=row<{trip_id:string}>(`SELECT trip_id FROM ${table} WHERE id=?`,id);if(!entity)throw new HttpError('This item was not found.',404);getTrip(entity.trip_id);}
