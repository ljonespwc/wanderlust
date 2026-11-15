import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
import {z} from 'zod';
import {HttpError} from './auth';
import {publicUrl} from '@/lib/public-fetch';

const schema=z.object({user:z.string(),kind:z.enum(['trip','idea']),tripId:z.string().optional(),ideaId:z.string().optional(),url:z.string().max(6000),source:z.string().max(3000),title:z.string().max(300),digest:z.string().regex(/^[a-f0-9]{64}$/),expires:z.number()});
type Ticket=z.infer<typeof schema>;
const signature=(body:string)=>createHmac('sha256',process.env.BETTER_AUTH_SECRET!).update('wanderlust-photo:'+body).digest('base64url');
export const imageDigest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
export function photoToken(value:Omit<Ticket,'expires'>){
 const ticket=schema.parse({...value,expires:Date.now()+24*60*60*1000});publicUrl(ticket.url);publicUrl(ticket.source);
 const body=Buffer.from(JSON.stringify(ticket)).toString('base64url');return body+'.'+signature(body);
}
export function readPhotoToken(value:string,user:string,target:{tripId:string;ideaId?:string}){
 try{
  if(value.length>16000)throw new Error();const [body,sig,...extra]=value.split('.');if(!body||!sig||extra.length)throw new Error();
  const actual=Buffer.from(sig),expected=Buffer.from(signature(body));if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw new Error();
  const ticket=schema.parse(JSON.parse(Buffer.from(body,'base64url').toString()));
  if(ticket.user!==user||ticket.expires<Date.now()||ticket.expires>Date.now()+25*60*60*1000||ticket.kind!==(target.ideaId?'idea':'trip')||(ticket.tripId&&ticket.tripId!==target.tripId)||(ticket.ideaId&&ticket.ideaId!==target.ideaId))throw new Error();
  publicUrl(ticket.url);publicUrl(ticket.source);return ticket;
 }catch{throw new HttpError('Find photos again to refresh this choice.',409);}
}
