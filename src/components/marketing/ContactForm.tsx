'use client';
import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
export function ContactForm(){
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[sent,setSent]=useState<{name:string;email:string}|null>(null);
 const done=useRef<HTMLElement>(null),form=useRef<HTMLFormElement>(null);
 useEffect(()=>setReady(true),[]);
 useEffect(()=>{if(sent)done.current?.focus();},[sent]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;setBusy(true);setError('');
  const values=new FormData(event.currentTarget),data=Object.fromEntries(['name','email','message','website'].map(key=>[key,String(values.get(key)||'').trim()]));
  try{const response=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(25000)});const result=await response.json();if(!response.ok)throw new Error(result.error||'Your message could not be sent. Please try again.');setSent({name:data.name.split(/\s+/)[0],email:data.email});}
  catch(error){setError(error instanceof Error&&error.name!=='TimeoutError'?error.message:'Delivery could not be confirmed. Please email hello@wanderlust.day if you need help.');}finally{setBusy(false);}
 }
 return <div>{sent?<section className="hp-done" ref={done} tabIndex={-1} role="status"><h2>Sent. <em>Thank you.</em></h2><p>{sent.name?`Thanks, ${sent.name}. `:''}Your message is on its way, and a reply will come to {sent.email}.</p><button className="hp-again" type="button" onClick={()=>{setSent(null);requestAnimationFrame(()=>form.current?.querySelector('input')?.focus());}}>Send another message</button></section>:<form className="hp-card" method="post" action="/api/contact" ref={form} onSubmit={submit} aria-busy={busy}>
 <label>Your name<input name="name" type="text" autoComplete="name" maxLength={100}/></label>
 <label>Your email<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
 <label>What’s on your mind?<textarea name="message" required maxLength={5000}/></label>
 <div className="hp-honey" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off"/></label></div>
 {error?<p className="hp-contact-error" role="alert">{error}</p>:null}
 <button className="hp-send" type="submit" disabled={busy||!ready}>{busy?'Sending…':'Send it'}</button><p className="hp-alt">Prefer email? <a href="mailto:hello@wanderlust.day">hello@wanderlust.day</a></p>
 </form>}</div>;
}
