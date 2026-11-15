import {z} from 'zod';
import {emailReady,sendTripInvitation} from '@/lib/email';
import {getTrip} from '@/lib/store';
import {withUser,checkOrigin} from '@/lib/auth';
import {parse} from '@/lib/store';
import {failure,jsonBody} from '@/lib/http';
import {sharingState,inviteToTrip,revokeInvitation,removeMember} from '@/lib/sharing';
export const runtime='nodejs';
export async function GET(request:Request){try{return await withUser(request.headers,async user=>Response.json({...sharingState(user,new URL(request.url).searchParams.get('trip')||''),emailReady:emailReady()},{headers:{'Cache-Control':'private, no-store'}}));}catch(e){return failure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);return await withUser(request.headers,async user=>{
  const p=parse(z.discriminatedUnion('action',[
   z.object({action:z.literal('invite'),tripId:z.string().max(80),email:z.string().max(254)}),
   z.object({action:z.enum(['revoke','remove']),tripId:z.string().max(80),id:z.string().max(80)})
  ]),await jsonBody(request));
  if(p.action==='invite'){
   const result=inviteToTrip(user,p.tripId,p.email);let emailed=false;
   if(emailReady())try{await sendTripInvitation(p.email.trim().toLowerCase(),user.name,getTrip(p.tripId).title,result.url);emailed=true;}catch{/* Keep the valid invitation copyable when delivery fails. */}
   return Response.json({...result,emailed,emailFailed:emailReady()&&!emailed});
  }
  if(p.action==='revoke')revokeInvitation(user,p.tripId,p.id);else removeMember(user,p.tripId,p.id);
  return Response.json({ok:true});
 });
}catch(e){return failure(e);}}
