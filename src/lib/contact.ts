import {createHash} from 'node:crypto';
import {z} from 'zod';
import {first} from '@/lib/sql';
import {query} from './sql-types';
import {authIpAddressHeaders} from '@/lib/auth-database';
import {checkOrigin} from './auth';
import {HttpError} from './errors';
import {limitedBody} from './http';
import {emailReady,sendEmail} from './email';
const fields=z.object({name:z.string().trim().max(100),email:z.email().max(254).transform(value=>value.toLowerCase()),message:z.string().trim().min(1).max(5000),website:z.string().max(200).optional()});
export function contactLimitQuery(key:string,now:number){return query(`INSERT INTO "rateLimit"(id,"key",count,lastRequest) VALUES(?,?,1,?) ON CONFLICT("key") DO UPDATE SET count=CASE WHEN lastRequest<=? THEN 1 ELSE count+1 END,lastRequest=CASE WHEN lastRequest<=? THEN excluded.lastRequest ELSE lastRequest END RETURNING count`,key,key,now,now-3600000,now-3600000);}
export async function deliverContact(request:Request){
 checkOrigin(request);
 let body:unknown;try{body=JSON.parse(Buffer.from(await limitedBody(request,24000)).toString());}catch(error){if(error instanceof HttpError)throw error;throw new HttpError('Check your message and try again.');}
 const input=fields.parse(body);
 if(input.website)throw new HttpError('This message could not be sent. Please email hello@wanderlust.day.');
 if(!emailReady())throw new HttpError('The contact form is temporarily unavailable. Please email hello@wanderlust.day.',503);
 const ip=authIpAddressHeaders.map(key=>request.headers.get(key)?.split(',')[0].trim()).find(Boolean)||'unknown';
 // Reuse the persistent limiter, storing digests rather than contact details.
 const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
 const now=Date.now();
 for(const [key,max] of [[`contact:ip:${digest(ip)}`,5],[`contact:email:${digest(input.email)}`,3]] as const){
  const result=await first<{count:number}>(contactLimitQuery(key,now));
  if(!result||result.count>max)throw new HttpError('Too many messages. Try again in an hour, or email hello@wanderlust.day.',429);
 }
 const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const text=`Wanderlust contact form\n\nName: ${input.name||'Not supplied'}\nEmail: ${input.email}\n\n${input.message}`;
 await sendEmail('hello@wanderlust.day','A message from the Wanderlust contact form',{text,html:`<pre style="white-space:pre-wrap;font:16px/1.5 sans-serif">${escape(text)}</pre>`},input.email);
}
