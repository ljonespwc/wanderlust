import {auth,checkOrigin} from '@/lib/auth';
import {emailReady,publicSignupEnabled} from '@/lib/email';
import {failure,jsonBody} from '@/lib/http';
import {HttpError} from '@/lib/errors';
import {z} from 'zod';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export function GET(){return Response.json({enabled:emailReady(),signup:publicSignupEnabled()},{headers:{'Cache-Control':'no-store'}});}
// Loading the page does not spend the token. A same-origin POST invokes
// Better Auth's rate-limited, one-use verifier and forwards only its cookies.
export async function POST(request:Request){try{
 checkOrigin(request);
 if(!emailReady())throw new HttpError('Email sign-in is not available yet.',503);
 const {token}=z.object({token:z.string().min(16).max(512)}).parse(await jsonBody(request));
 const url=new URL('/api/auth/magic-link/verify',process.env.BETTER_AUTH_URL);url.searchParams.set('token',token);
 const incoming=new Headers(request.headers);incoming.delete('content-length');incoming.delete('content-type');
 const response=await auth().handler(new Request(url,{headers:incoming}));
 if(response.status===429)throw new HttpError('Too many attempts. Wait a minute and try again.',429);
 if(response.status>=500)throw new HttpError('Sign-in is temporarily unavailable. Try this link again shortly.',503);
 if(!response.ok)throw new HttpError('That link has expired or has already been used. Request a new one.',400);
 const headers=new Headers({'Cache-Control':'no-store'});
 for(const cookie of response.headers.getSetCookie())headers.append('Set-Cookie',cookie);
 return Response.json({ok:true},{headers});
}catch(e){return failure(e);}}
