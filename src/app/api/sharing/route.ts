import {z} from 'zod';
import {withUser,checkOrigin} from '@/lib/auth';
import {parse} from '@/lib/store';
import {failure,jsonBody} from '@/lib/http';
import {sharingState,inviteToTrip,revokeInvitation,removeMember} from '@/lib/sharing';
export const runtime='nodejs';
export async function GET(request:Request){try{return await withUser(request.headers,async user=>Response.json(sharingState(user,new URL(request.url).searchParams.get('trip')||''),{headers:{'Cache-Control':'private, no-store'}}));}catch(e){return failure(e);}}
export async function POST(request:Request){try{
 checkOrigin(request);return await withUser(request.headers,async user=>{
  const p=parse(z.discriminatedUnion('action',[
   z.object({action:z.literal('invite'),tripId:z.string().max(80),email:z.string().max(254)}),
   z.object({action:z.enum(['revoke','remove']),tripId:z.string().max(80),id:z.string().max(80)})
  ]),await jsonBody(request));
  if(p.action==='invite')return Response.json(inviteToTrip(user,p.tripId,p.email));
  if(p.action==='revoke')revokeInvitation(user,p.tripId,p.id);else removeMember(user,p.tripId,p.id);
  return Response.json({ok:true});
 });
}catch(e){return failure(e);}}
