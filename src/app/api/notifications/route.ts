import { z } from 'zod';
import { auth,checkOrigin,HttpError } from '@/lib/auth';
import { db,maintenance } from '@/lib/db';
import { jsonBody,failure } from '@/lib/http';
import { pushKey,saveSubscription,subscriptionId,queueTest } from '@/lib/push';
import { updateGuide } from '@/lib/companion';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){try{
 const s=await auth().api.getSession({headers:request.headers});if(!s)throw new HttpError('Please sign in to continue.',401);
 return Response.json({publicKey:pushKey()?.publicKey||null},{headers:{'Cache-Control':'private, no-store'}});
}catch(e){return failure(e)}}
export async function POST(request:Request){try{
 checkOrigin(request);const s=await auth().api.getSession({headers:request.headers});if(!s)throw new HttpError('Please sign in to continue.',401);
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 const raw=await jsonBody(request);const p=z.object({action:z.enum(['subscribe','unsubscribe','test','status']),subscription:z.unknown().optional(),endpoint:z.string().max(4096).optional()}).safeParse(raw);if(!p.success)throw new HttpError('Check the notification request.');
 const {action,subscription,endpoint}=p.data;
 if(action==='subscribe'){saveSubscription(s.user.id,s.session.id,subscription);updateGuide(s.user.id,{notificationsAsked:true});return Response.json({enabled:true});}
 if(!endpoint)throw new HttpError('This device does not have a subscription.');
 if(action==='unsubscribe'){db().prepare('DELETE FROM push_subscriptions WHERE id=? AND user_id=?').run(subscriptionId(endpoint),s.user.id);return Response.json({enabled:false});}
 if(action==='test'){return Response.json({testId:queueTest(s.user.id,s.session.id,endpoint)});}
 const device=db().prepare('SELECT id FROM push_subscriptions WHERE id=? AND user_id=? AND session_id=?').get(subscriptionId(endpoint),s.user.id,s.session.id) as {id:string}|undefined;
 return Response.json({enabled:Boolean(device),lastTest:device?(db().prepare("SELECT outcome FROM push_deliveries WHERE subscription_id=? AND activity_ids='[]' ORDER BY rowid DESC LIMIT 1").get(device.id) as {outcome:string}|undefined)?.outcome||null:null});
}catch(e){return failure(e)}}
