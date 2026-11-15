import {generateRequestDetails} from 'web-push';
import {validateSubscription,type PushKey} from '../push-values';

export async function sendPush(subscription:{endpoint:string;keys:{p256dh:string;auth:string}},payload:string,key:PushKey,tag:string){
  const valid=validateSubscription(subscription);
  // Reuse the existing library's encryption/VAPID implementation; use Worker
  // fetch for transport, with no redirects that could disclose credentials.
  const request=generateRequestDetails(valid,payload,{vapidDetails:key,TTL:3600,urgency:'normal',topic:tag.replaceAll('-','').slice(0,32)});
  const response=await fetch(request.endpoint,{method:request.method,headers:request.headers,body:new Uint8Array(request.body),redirect:'manual',signal:AbortSignal.timeout(15_000)});
  await response.body?.cancel();
  if(!response.ok)throw Object.assign(new Error('Notification service rejected the request.'),{statusCode:response.status});
}
