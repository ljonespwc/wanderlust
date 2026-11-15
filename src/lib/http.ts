import {ZodError} from 'zod';
import { HttpError } from './auth';
export async function limitedBody(request:Request,limit=100_000) {
  if(Number(request.headers.get('content-length')||0)>limit)throw new HttpError('This upload is too large.',413);
  const reader=request.body?.getReader();if(!reader)return new Uint8Array();
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw new HttpError('This upload is too large.',413);}chunks.push(value);}
  return Buffer.concat(chunks);
}
export async function jsonBody(request:Request){try{return JSON.parse(Buffer.from(await limitedBody(request)).toString());}catch(e){if(e instanceof HttpError)throw e;throw new HttpError('The request could not be read.');}}
export function failure(error:unknown) {
  if(error instanceof ZodError)return Response.json({error:'Check the information and try again.'},{status:400,headers:{'Cache-Control':'no-store'}});
  if(error instanceof HttpError)return Response.json({error:error.message,...(error.code?{code:error.code}:{})},{status:error.status,headers:{'Cache-Control':'no-store'}});
  console.error('Request failed:',error instanceof Error ? error.name : 'UnknownError');
  return Response.json({error:'That did not save. Your input is still here; please try again.'},{status:500,headers:{'Cache-Control':'no-store'}});
}
