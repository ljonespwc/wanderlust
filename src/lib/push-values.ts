import {createHash} from 'node:crypto';
import {HttpError} from './errors';
import type {Preferences} from './companion-types';
export type PushKey={publicKey:string;privateKey:string;subject:string};
export function validateSubscription(input:unknown){
 const s=input as {endpoint?:unknown;keys?:{p256dh?:unknown;auth?:unknown}};
 if(typeof s?.endpoint!=='string'||s.endpoint.length>4096||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string')throw new HttpError('This browser did not provide a valid subscription.');
 let u:URL;try{u=new URL(s.endpoint)}catch{throw new HttpError('Invalid notification service.');}
 const host=u.hostname.toLowerCase();
 const allowed=host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.push.services.mozilla.com')||host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host.endsWith('.notify.windows.com');
 if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||!allowed)throw new HttpError('Unsupported notification service.');
 if(!/^[\w=-]+$/.test(s.keys.p256dh)||! /^[\w=-]+$/.test(s.keys.auth)||Buffer.from(s.keys.p256dh,'base64url').length!==65||Buffer.from(s.keys.auth,'base64url').length!==16)throw new HttpError('Invalid notification keys.');
 return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
}
export function subscriptionId(endpoint:string){return createHash('sha256').update(endpoint).digest('hex');}
export function quietUntil(p:Preferences,stamp:number){
 if(p.quietStart===p.quietEnd)return stamp;
 const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:p.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const inside=(ms:number)=>{const hhmm=formatter.format(new Date(ms));return p.quietStart<p.quietEnd?hhmm>=p.quietStart&&hhmm<p.quietEnd:hhmm>=p.quietStart||hhmm<p.quietEnd};
 if(!inside(stamp))return stamp;
 // Walk real minutes: DST gaps and repeated hours follow the chosen time zone.
 for(let i=1;i<=1500;i++){const next=Math.floor(stamp/60_000)*60_000+i*60_000;if(!inside(next))return next;}
 return stamp+86_400_000;
}
