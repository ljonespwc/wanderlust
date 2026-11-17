'use client';
import {EmailSignIn,useEmailAuth} from './EmailSignIn';
import {useEffect,useState} from 'react';
import {ArrowRight} from 'lucide-react';
import {ActionForm,Mark,field,request} from './shared';
import {clearDeviceOwner} from './Notifications';
import styles from './ShareTrip.module.css';
type Invite={title:string;inviter:string;email:string;existing:boolean};
export function JoinTrip(){
 const {config,error:configError}=useEmailAuth();
 const [verified,setVerified]=useState(false);
 const [token,setToken]=useState(''),[invite,setInvite]=useState<Invite|null>(null),[email,setEmail]=useState<string|null>(null),[error,setError]=useState(''),[ready,setReady]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{let current=0;function load(){const version=++current;const t=new URLSearchParams(location.hash.slice(1)).get('token')||sessionStorage.getItem('wanderlust:join')||'';setToken(t);setInvite(null);setEmail(null);setError('');setReady(false);if(!t){setError('Open the private invitation link to join a trip.');setReady(true);return;}sessionStorage.setItem('wanderlust:join',t);Promise.all([request('/api/join',{action:'info',token:t}),fetch('/api/auth/get-session',{cache:'no-store'}).then(r=>r.json())]).then(([i,s])=>{if(version===current){setInvite(i as Invite);setEmail(s?.user?.email||null);setVerified(Boolean(s?.user?.emailVerified));}}).catch(e=>{if(version===current)setError(e.message);}).finally(()=>{if(version===current)setReady(true);});}load();window.addEventListener('hashchange',load);return()=>{current++;window.removeEventListener('hashchange',load);};},[]);
 async function accept(details?:{name:string;password:string}){
  const result=await request('/api/join',{action:'accept',token,...details});
  sessionStorage.setItem('wanderlust:login-email',String(result.email));sessionStorage.removeItem('wanderlust:join');history.replaceState({},'','/join');
  if(result.created&&details)await request('/api/auth/sign-in/email',{email:result.email,password:details.password,rememberMe:true});
  location.assign(`/app?trip=${encodeURIComponent(String(result.tripId))}&view=ideas`);
 }
 const wrongAccount=email&&email.toLowerCase()!==invite?.email;
 if(!config)return <main className="setup-shell"><Mark/><div className="setup-panel"><p>{configError||'Opening your invitation…'}</p></div></main>;
 return <main className="setup-shell"><Mark/><div className="setup-panel"><h1>{invite?invite.title:ready?'Let’s get you there.':'Opening your invitation…'}</h1>
 {invite?<><p className={styles.joinIntro}>{invite.inviter} invited you to plan this trip together.</p><div className={styles.joinNote}>You’ll share this trip’s ideas, plan, and travel style. Your other trips stay private.</div>
 {wrongAccount?<><p>This invitation is for <strong>{invite.email}</strong>.</p><button className="primary" disabled={busy} onClick={async()=>{setBusy(true);try{await request('/api/auth/sign-out',{});await clearDeviceOwner();setEmail(null);}catch(e){setError(e instanceof Error?e.message:'Try again.');}finally{setBusy(false);}}}>Switch account<ArrowRight size={19}/></button></>:config?.enabled&&(!email||!verified)?<EmailSignIn initialEmail={invite.email} locked returnTo={'/join#token='+encodeURIComponent(token)} onSignedIn={async()=>{await accept();}}/>:invite.existing&&email?<button className="primary" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await accept();}catch(e){setError(e instanceof Error?e.message:'Try again.');}finally{setBusy(false);}}}>{busy?'Joining…':'Join this trip'}<ArrowRight size={19}/></button>:invite.existing?<ActionForm label="Sign in and join" onSubmit={async f=>{await request('/api/auth/sign-in/email',{email:invite.email,password:field(f,'password'),rememberMe:true});setEmail(invite.email);await accept();}}><label>Email<input type="email" autoComplete="username" value={invite.email} readOnly/></label><label>Password<input type="password" name="password" autoComplete="current-password" required/></label></ActionForm>:<ActionForm label="Create account and join" onSubmit={async f=>{if(field(f,'password')!==field(f,'confirm'))throw new Error('The passwords do not match.');await accept({name:field(f,'name'),password:field(f,'password')});}}><label>Your name<input name="name" autoComplete="given-name" required maxLength={80}/></label><label>Email<input type="email" autoComplete="username" value={invite.email} readOnly/></label><label>Choose a password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label><label>Confirm password<input name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label></ActionForm>}</>:null}
 {error?<p role="alert" className="form-error">{error}</p>:null}{ready&&!invite?<a className="primary" href="/sign-in">Back to sign in<ArrowRight size={19}/></a>:null}</div></main>;
}
