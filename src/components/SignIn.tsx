'use client';
import {EmailSignIn,useEmailAuth} from './EmailSignIn';
import {clearDeviceOwner} from './Notifications';
import { useEffect,useState } from 'react';
import { Mark,ActionForm,field,request } from './shared';
export function SignIn({onSignedIn}:{onSignedIn:()=>void}){
 const {config,error}=useEmailAuth();
 const [email,setEmail]=useState('');useEffect(()=>{const saved=sessionStorage.getItem('wanderlust:login-email')||'';setEmail(saved.includes('@')&&!saved.endsWith('.local')?saved:'');},[]);
 return <main className="welcome"><div className="welcome-art" aria-hidden="true"><img src="/art/travel-cluster.png" alt=""/><div className="welcome-art-caption">Let’s get out of here.</div></div><div className="welcome-content"><Mark/><h1>Where are you<br/><em>off to?</em></h1>{config?.enabled?<EmailSignIn initialEmail={email} onSignedIn={onSignedIn}/>:config?<><ActionForm label="Come on in" onSubmit={async f=>{await request('/api/auth/sign-in/email',{email:field(f,'email').trim().toLowerCase(),password:field(f,'password'),rememberMe:true});onSignedIn();}}><label>Email<input type="email" name="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Your email address" required maxLength={254}/></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label></ActionForm><p className="fine-print">First visit? Use your private setup link to choose a password.</p></>:<p role="status">{error||'Getting sign-in ready…'}</p>}</div></main>;
}
export function Setup(){
 const [token,setToken]=useState(''),[done,setDone]=useState(false);
 useEffect(()=>{setToken(new URLSearchParams(window.location.hash.slice(1)).get('token')||'');},[]);
 return <main className="setup-shell"><Mark/><div className="setup-panel"><h1>{done?'You’re all set.':'First, a password.'}</h1>{done?<><p>Your password is saved. Let’s see where you’ll go.</p><a className="primary" href="/">Open Wanderlust</a></>:token?<><p>Choose your password. At least 12 characters.</p><ActionForm label="Set my password" onSubmit={async f=>{if(field(f,'password')!==field(f,'confirm'))throw new Error('The passwords do not match.');const result=await request('/api/enroll',{token,password:field(f,'password')});sessionStorage.setItem('wanderlust:login-email',String(result.email));await request('/api/auth/sign-out',{});await clearDeviceOwner();window.history.replaceState({},'','/setup');setToken('');setDone(true);}}><label>New password<input type="password" name="password" minLength={12} maxLength={128} autoComplete="new-password" required/></label><label>Confirm password<input type="password" name="confirm" minLength={12} autoComplete="new-password" required/></label></ActionForm></>:<p>Open the private setup link Lance has for you. It includes your invitation.</p>}</div></main>;
}
