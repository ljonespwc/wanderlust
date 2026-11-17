'use client';
import {useEffect,useState} from 'react';
import {ActionForm,Mark,field,request} from './shared';
import {authReturn,signInUrl} from '@/lib/auth-return';

export function useEmailAuth(){
 const [config,setConfig]=useState<{enabled:boolean;signup:boolean}|null>(null),[error,setError]=useState('');
 useEffect(()=>{const controller=new AbortController();fetch('/api/email-auth',{cache:'no-store',signal:controller.signal}).then(async response=>{if(!response.ok)throw new Error('Could not connect. Refresh to try again.');setConfig(await response.json());}).catch(error=>{if(!controller.signal.aborted)setError(error.message);});return()=>controller.abort();},[]);
 return {config,error};
}
export function EmailSignIn({initialEmail='',locked=false,returnTo='/app',onSignedIn}:{initialEmail?:string;locked?:boolean;returnTo?:string;onSignedIn:()=>void|Promise<void>}){
 const [email,setEmail]=useState(initialEmail),[stage,setStage]=useState<'email'|'link'|'code'>('email'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[cooldown,setCooldown]=useState(0);
 useEffect(()=>{if(!cooldown)return;const timer=setTimeout(()=>setCooldown(n=>n-1),1000);return()=>clearTimeout(timer);},[cooldown]);
 async function send(kind:'link'|'code'){
  setBusy(true);setError('');try{
   const value=email.trim().toLowerCase();
   if(kind==='link')await request('/api/auth/sign-in/magic-link',{email:value,callbackURL:authReturn(returnTo)});
   else await request('/api/auth/email-otp/send-verification-otp',{email:value,type:'sign-in'});
   setEmail(value);sessionStorage.setItem('wanderlust:login-email',value);setStage(kind);setCooldown(60);
  }catch(e){const message=e instanceof Error?e.message:'That email could not be sent. Try again.';setError(message);throw e;}finally{setBusy(false);}
 }
 return <div className="email-access">
  {stage==='email'?<ActionForm label="Email me a sign-in link" busyLabel="Sending…" onSubmit={async()=>{await send('link');}}><label>Email<input type="email" autoComplete="email" required maxLength={254} value={email} readOnly={locked} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label></ActionForm>:<>
   <h2>{stage==='link'?'Check your email.':'Enter your code.'}</h2><p>{stage==='link'?'Your sign-in link is on its way to':'We sent a six-digit code to'} <strong>{email}</strong>.</p>
   {stage==='code'?<ActionForm label="Sign in" busyLabel="Signing in…" onSubmit={async form=>{await request('/api/auth/sign-in/email-otp',{email,otp:field(form,'code')});await onSignedIn();}}><label>Sign-in code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus/></label></ActionForm>:null}
   <div className="email-access-actions">
    <button className="text-button" disabled={busy||cooldown>0} onClick={()=>void send(stage).catch(()=>{})}>{cooldown?`Resend in ${cooldown}s`:'Send again'}</button>
    {stage==='link'||!locked?<div className="email-access-alternatives">
     {stage==='link'?<button className="text-button" disabled={busy} onClick={()=>void send('code').catch(()=>{})}>Email me a sign-in code</button>:null}
     {!locked?<button className="text-button" disabled={busy} onClick={()=>{setStage('email');setError('');}}>Use a different email address</button>:null}
    </div>:null}
   </div>
   {error?<p role="alert" className="form-error">{error}</p>:null}
  </>}
 </div>;
}
export function MagicLinkConfirm(){
 const [link,setLink]=useState<{token:string;next:string}|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{const query=new URLSearchParams(location.hash.slice(1));setLink({token:query.get('token')||'',next:authReturn(query.get('next'))});},[]);
 return <main className="setup-shell"><Mark/><div className="setup-panel"><h1>Ready when you are.</h1>{link?.token?<><p>Continue to sign in on this device.</p><ActionForm label="Continue to Wanderlust" busyLabel="Signing in…" onSubmit={async()=>{try{await request('/api/email-auth',{token:link.token});history.replaceState({},'','/auth/confirm');location.replace(link.next);}catch(error){setFailed(true);throw error;}}}>{null}</ActionForm>{failed?<a className="text-button" href={signInUrl(link.next)}>Request a new sign-in link</a>:null}</>:<p>{link?'Open the sign-in link from your email.':'Opening your sign-in link…'}</p>}</div></main>;
}
export function CompleteName({onSaved}:{onSaved:()=>void|Promise<void>}){
 return <main className="setup-shell"><Mark/><div className="setup-panel"><h1>What should we call you?</h1><ActionForm label="Let’s get started" onSubmit={async form=>{await request('/api/auth/update-user',{name:field(form,'name').trim()});await onSaved();}}><label>Your name<input name="name" autoComplete="given-name" required maxLength={80} pattern=".*\S.*" autoFocus/></label></ActionForm></div></main>;
}
