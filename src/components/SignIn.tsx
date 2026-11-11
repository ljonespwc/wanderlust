'use client';
import { useEffect,useState } from 'react';
import { Mark,ActionForm,field,request } from './shared';
export function SignIn({onSignedIn}:{onSignedIn:()=>void}){
 return <main className="welcome"><div className="welcome-art" aria-hidden="true"><img src="/art/travel-cluster.png" alt=""/><div className="welcome-art-caption">Let’s get out of here.</div></div><div className="welcome-content"><Mark/><h1>Where are we<br/><em>off to?</em></h1><ActionForm label="Come on in" onSubmit={async f=>{await request('/api/auth/sign-in/email',{email:`${field(f,'person')}@wanderlust.local`,password:field(f,'password'),rememberMe:true});onSignedIn();}}><label>Your name<select name="person"><option value="lance">Lance</option><option value="tina">Tina</option></select></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label></ActionForm><p className="fine-print">First visit? Use your private setup link to choose a password.</p></div></main>;
}
export function Setup(){
 const [token,setToken]=useState(''),[done,setDone]=useState(false);
 useEffect(()=>{setToken(new URLSearchParams(window.location.hash.slice(1)).get('token')||'');},[]);
 return <main className="setup-shell"><Mark/><div className="setup-panel"><h1>{done?'You’re all set.':'First, a password.'}</h1>{done?<><p>Your password is saved. Your shared trips are waiting.</p><a className="primary" href="/">Open Wanderlust</a></>:token?<><p>Choose your password. At least 12 characters.</p><ActionForm label="Set my password" onSubmit={async f=>{if(field(f,'password')!==field(f,'confirm'))throw new Error('The passwords do not match.');await request('/api/enroll',{token,password:field(f,'password')});window.history.replaceState({},'','/setup');setToken('');setDone(true);}}><label>New password<input type="password" name="password" minLength={12} maxLength={128} autoComplete="new-password" required/></label><label>Confirm password<input type="password" name="confirm" minLength={12} autoComplete="new-password" required/></label></ActionForm></>:<p>Open the private setup link Lance has for you. It includes your invitation.</p>}</div></main>;
}
