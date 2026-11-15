import {parseScoutProposal,scoutProposalPlan} from './scout-proposal-plan';
import {parseScoutJob,scoutJobPlan} from './scout-job-plan';
import {scoutTripQuery,scoutQueries,scoutSnapshot} from './scout-state';
import {asUser,requireTrip} from './access';
import {tripCreationPlan} from './trip-creation';
import {tripEditPlan} from './trip-edit';
import {parseIdeaCreation,ideaCreationPlan} from './idea-creation';
import {commitSync,readBatchSync} from './sql';
import {parseIdeaFeedback,feedbackQueries,feedbackSnapshot,ideaFeedbackPlan} from './idea-feedback';
import {parseDayInput,dayQueries,daySnapshot,dayMutationPlan} from './day-plan';
import {parseIdeaEdit,ideaEditQueries,ideaEditSnapshot,ideaEditPlan} from './idea-edit';
import {parseTransportEntry,transportEntryQueries,transportEntryPlan} from './transport-entry';
export {appState} from './app-state';
import {parse} from './validation';
export {parse} from './validation';
import { captureContent,recordContentChanges,companionActions,companionMutate } from './companion';
import { z } from 'zod';
import {saveTravelStyle} from './travel-style-store';
import { db, maintenance } from './db';
import { HttpError } from './auth';
import type {Idea,Person,Trip} from './types';

import {text,id} from './mutation-values';
function row<T>(sql:string,...args:(string|number|null)[]) {return db().prepare(sql).get(...args) as T|undefined;}
export function getTrip(tripId:string) {requireTrip(tripId);const t=row<Trip>('SELECT * FROM trips WHERE id=?',tripId);if(!t)throw new HttpError('This trip was not found.',404);return t;}
export function getIdea(ideaId:string) {const i=row<Idea>('SELECT * FROM ideas WHERE id=?',ideaId);if(!i)throw new HttpError('This idea was not found.',404);requireTrip(i.trip_id);return i;}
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
    case 'createJob':case 'cancelJob':case 'retryJob':case 'candidateStatus':case 'saveDayDraft':case 'dismissDayDraft':{
      const p=parseScoutJob(envelope.action,v),lookup=scoutTripQuery(user,p),trip=row<{id:string}>(lookup.sql,...lookup.values);if(!trip)throw new HttpError('This item was not found.',404);
      const state=scoutSnapshot(user,trip.id,readBatchSync(Object.values(scoutQueries(user,trip.id)))),plan=scoutJobPlan(user,p,state);commitSync(plan.statements,plan.guards);return plan.result;
    }
    case 'acceptCandidate':case 'applyDayDraft':case 'applyDay':{
      const p=parseScoutProposal(envelope.action,v),lookup=scoutTripQuery(user,p),trip=row<{id:string}>(lookup.sql,...lookup.values);if(!trip)throw new HttpError('This item was not found.',404);
      const state=scoutSnapshot(user,trip.id,readBatchSync(Object.values(scoutQueries(user,trip.id)))),plan=scoutProposalPlan(user,p,state,false);commitSync(plan.statements,plan.guards);return plan.result;
    }
    default:throw new HttpError('Unknown action.');
  }
}
