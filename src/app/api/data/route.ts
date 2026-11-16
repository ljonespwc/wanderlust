import { checkOrigin, withUser, HttpError } from '@/lib/auth';
import { failure, jsonBody } from '@/lib/http';
import {readAppState} from '@/lib/app-state-reader';
import {companionActions} from '@/lib/companion-plan';
import {mutateCompanion} from '@/lib/companion-reader';
import {saveTravelStyleAsync} from '@/lib/travel-style-actions';
import {createTrip} from '@/lib/trip-creation';
import {editTrip} from '@/lib/trip-edit';
import {createIdea} from '@/lib/idea-creation';
import {ideaFeedbackActions,mutateIdeaFeedback} from '@/lib/idea-feedback';
import {dayActions,mutateDays} from '@/lib/day-plan';
import {ideaEditActions,mutateIdeaEdit} from '@/lib/idea-edit';
import {transportEntryActions,saveTransportEntry} from '@/lib/transport-entry';
import {scoutJobActions,mutateScoutJob} from '@/lib/scout-job-plan';
import {scoutProposalActions,mutateScoutProposal} from '@/lib/scout-proposal-plan';
import {dayNamesQueued} from '@/lib/background-dispatch';
const saved=async(result:Promise<unknown>)=>{const data=await result;dayNamesQueued();return Response.json(data);};
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{return await withUser(request.headers,async user=>{return Response.json(await readAppState(user,new URL(request.url).searchParams.get('trip')||undefined),{headers:{'Cache-Control':'private, no-store'}});});}catch(e){return failure(e);}}
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async user=>{const body=await jsonBody(request);
  if(companionActions.has(body.action))return Response.json(await mutateCompanion(user,body.action,body.data));
  if(body.action==='saveTravelStyle')return Response.json(await saveTravelStyleAsync(user,body.data));
  if(body.action==='createTrip')return Response.json(await createTrip(user,body.data));
  if(body.action==='editTrip')return saved(editTrip(user,body.data));
  if(body.action==='createIdea')return saved(createIdea(user,body.data));
  if(ideaFeedbackActions.has(body.action))return saved(mutateIdeaFeedback(user,body.action,body.data));
  if(ideaEditActions.has(body.action))return saved(mutateIdeaEdit(user,body.action,body.data));
  if(transportEntryActions.has(body.action))return saved(saveTransportEntry(user,body.action,body.data));
  if(dayActions.has(body.action))return saved(mutateDays(user,body.action,body.data));
  if(scoutJobActions.has(body.action))return Response.json(await mutateScoutJob(user,body.action,body.data));
  if(body.action==='candidatePhoto'){if(typeof body.data?.candidate_id!=='string'||body.data.candidate_id.length>80)throw new HttpError('Choose a suggestion.');const {previewCandidate}=await import('@/lib/media');return Response.json({photo:await previewCandidate(body.data.candidate_id)},{headers:{'Cache-Control':'private, no-store'}});}
  if(body.action==='preview'){if(typeof body.data?.idea_id!=='string')throw new HttpError('Choose an idea.');const {previewIdea}=await import('@/lib/media');return Response.json(await previewIdea(body.data.idea_id));}
  if(scoutProposalActions.has(body.action))return saved(mutateScoutProposal(user,body.action,body.data));
  throw new HttpError('Unknown action.');
});}catch(e){return failure(e);}}
