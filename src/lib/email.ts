import {HttpError} from './errors';
import {authReturn} from './auth-return';

export function emailReady(){return process.env.WANDERLUST_EMAIL_ENABLED==='true'&&Boolean(process.env.CLOUDFLARE_ACCOUNT_ID&&process.env.CLOUDFLARE_EMAIL_TOKEN&&process.env.WANDERLUST_EMAIL_FROM);}
export function publicSignupEnabled(){return emailReady()&&process.env.WANDERLUST_PUBLIC_SIGNUP==='true';}
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function message(title:string,body:string,action?:{label:string;url:string}){
 const content=`<h1 style="font-size:28px;color:#19203f">${escape(title)}</h1><p style="line-height:1.6">${escape(body)}</p>${action?`<p style="margin:30px 0"><a style="background:#4655ff;color:white;padding:16px 24px;border-radius:12px;text-decoration:none;font-weight:600" href="${escape(action.url)}">${escape(action.label)}</a></p>`:''}`;
 return {html:`<!doctype html><html><body style="margin:0;background:#fff;color:#414b68;font:17px Arial,sans-serif"><div style="max-width:520px;padding:36px 24px;margin:auto"><p style="font-size:24px;font-weight:bold;color:#673bf0">Wanderlust</p>${content}<p style="margin-top:36px;color:#73798b;font-size:14px">Something to look forward to!</p></div></body></html>`,text:`Wanderlust\n\n${title}\n\n${body}${action?`\n\n${action.label}: ${action.url}`:''}\n\nSomething to look forward to!`};
}
export async function sendEmail(to:string,subject:string,content:{html:string;text:string},replyTo?:string){
 if(!emailReady())throw new HttpError('Email sign-in is not available yet. Use your password for now.',503);
 try{
  // The REST API uses address for named senders (the Workers binding uses email).
  const from=process.env.WANDERLUST_EMAIL_FROM_NAME?{address:process.env.WANDERLUST_EMAIL_FROM,name:process.env.WANDERLUST_EMAIL_FROM_NAME}:process.env.WANDERLUST_EMAIL_FROM;
  const response=await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(process.env.CLOUDFLARE_ACCOUNT_ID!)}/email/sending/send`,{method:'POST',headers:{Authorization:`Bearer ${process.env.CLOUDFLARE_EMAIL_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({to,from,reply_to:replyTo||process.env.WANDERLUST_EMAIL_REPLY_TO||undefined,subject,...content}),signal:AbortSignal.timeout(15_000)});
  const result=await response.json() as {success?:boolean;result?:{delivered?:string[];queued?:string[];permanent_bounces?:string[]}};
  const contains=(list?:string[])=>list?.some(address=>address.toLowerCase()===to.toLowerCase());
  if(!response.ok||!result.success||contains(result.result?.permanent_bounces)||!(contains(result.result?.delivered)||contains(result.result?.queued)))throw new Error('Delivery unavailable');
 }catch{throw new HttpError('That email could not be sent. Please try again shortly.',503);}
}
export async function sendSignInLink(email:string,token:string,returnTo:unknown){
 const link=new URL('/auth/confirm',process.env.BETTER_AUTH_URL);
 link.hash=new URLSearchParams({token,next:authReturn(returnTo)}).toString();
 await sendEmail(email,'Your way into Wanderlust',message('Your next trip is waiting.','Sign in with this one-use link. It expires in 10 minutes. If you didn’t request it, you can ignore this email.',{label:'Open Wanderlust',url:link.toString()}));
}
export async function sendSignInCode(email:string,code:string){
 await sendEmail(email,`${code} is your Wanderlust sign-in code`,message('Here’s your sign-in code.',`${code}\n\nEnter it in Wanderlust within 10 minutes. If you didn’t request it, you can ignore this email.`));
}
export async function sendTripInvitation(email:string,inviter:string,title:string,url:string){
 await sendEmail(email,`${inviter} invited you to plan a trip`,message(`You’re invited to ${title}.`,`${inviter} wants to plan this trip with you. Your other trips stay private. This invitation expires in seven days.`,{label:'See the invitation',url}));
}
