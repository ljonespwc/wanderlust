import { z } from 'zod';
import { auth,checkOrigin,HttpError } from '@/lib/auth';
import { jsonBody,failure } from '@/lib/http';
import {pushKey} from '@/lib/push-key';
import {subscribePush,unsubscribePush,queueTestPush,pushStatus} from '@/lib/push-actions';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{
 const s=await auth().api.getSession({headers:request.headers});if(!s)throw new HttpError('Please sign in to continue.',401);
 return Response.json({publicKey:pushKey()?.publicKey||null},{headers:{'Cache-Control':'private, no-store'}});
}catch(e){return failure(e)}}
export async function POST(request:Request){try{
 checkOrigin(request);const s=await auth().api.getSession({headers:request.headers});if(!s)throw new HttpError('Please sign in to continue.',401);
 const raw=await jsonBody(request);const p=z.object({action:z.enum(['subscribe','unsubscribe','test','status']),subscription:z.unknown().optional(),endpoint:z.string().max(4096).optional()}).safeParse(raw);if(!p.success)throw new HttpError('Check the notification request.');
 const {action,subscription,endpoint}=p.data;
 if(action==='subscribe'){await subscribePush(s.user.id,s.session.id,subscription);return Response.json({enabled:true});}
 if(!endpoint)throw new HttpError('This device does not have a subscription.');
 if(action==='unsubscribe'){await unsubscribePush(s.user.id,s.session.id,endpoint);return Response.json({enabled:false});}
 if(action==='test'){return Response.json({testId:await queueTestPush(s.user.id,s.session.id,endpoint)});}
 return Response.json(await pushStatus(s.user.id,s.session.id,endpoint));
}catch(e){return failure(e)}}
