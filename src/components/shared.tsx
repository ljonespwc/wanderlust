'use client';
import {HttpError} from '@/lib/errors';
import { useEffect,useId,useRef,useState,type ReactNode,type FormEvent } from 'react';
import { X,ArrowLeft,ArrowRight,Check } from 'lucide-react';
import {createPortal} from 'react-dom';
import type { Person } from '@/lib/types';
import {readDraft,writeDraft,clearDraft} from './Workspace';
export async function request(path:string,body?:unknown,signal?:AbortSignal){const r=await fetch(path,{signal,method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json();if(!r.ok)throw new HttpError(data.error?.message||data.error||data.message||'Could not connect. Your input is still here.',r.status,data.code);return data;}
export type Act=(action:string,data:unknown)=>Promise<Record<string,unknown>>;
export function Mark(){return <span className="wordmark"><img src="/brand/ribbon-w-logo.webp" width={960} height={148} alt="Wanderlust"/></span>;}
export function Avatar({person}:{person:Person}){
 const [failed,setFailed]=useState('');
 const image=person.image&&/^\/api\/avatar\/[a-f0-9-]{36}$/.test(person.image)?person.image:'';
 return <span className="avatar" aria-hidden="true">{image&&image!==failed?<img key={image} src={image} alt="" onError={()=>setFailed(image)}/>:person.name.slice(0,1)}</span>;
}
function focusDialog(element:HTMLDialogElement|null){
 const target=Array.from(element?.querySelectorAll<HTMLElement>('[data-autofocus]')||[]).find(el=>el.getClientRects().length>0)||element?.querySelector<HTMLElement>('.dialog-head button[aria-label="Close"]');
 target?.focus();
}
export function Dialog({title,children,onClose,onBack,backLabel='Back to idea',wide=false,side=false,open=true,fullScreen=false}:{title:string;children:ReactNode;onClose:()=>void;onBack?:()=>void;backLabel?:string;wide?:boolean;side?:boolean;open?:boolean;fullScreen?:boolean}){
 const titleId=useId(),ref=useRef<HTMLDialogElement>(null);
 const opener=useRef<HTMLElement|null>(typeof document==='undefined'?null:document.activeElement as HTMLElement);
 useEffect(()=>{if(!open)return;const element=ref.current;if(document.activeElement instanceof HTMLElement&&!element?.contains(document.activeElement))opener.current=document.activeElement;const returnTo=opener.current;element?.showModal();focusDialog(element);return()=>{element?.close();requestAnimationFrame(()=>{const current=document.querySelector('dialog[open]');if(current&&(!returnTo||!current.contains(returnTo)))return;const target=returnTo?.isConnected&&returnTo!==document.body?returnTo:(document.querySelector<HTMLElement>('nav button[aria-current="page"]')||document.querySelector<HTMLElement>('button[aria-label="Settings"]'));target?.focus({preventScroll:true});});};},[open]);
 useEffect(()=>{if(!open)return;if(ref.current)ref.current.scrollTop=0;focusDialog(ref.current);},[title,open]);
 const dialog=<dialog ref={ref} className={`dialog${wide?' wide':''}${side?' side-panel':''}${fullScreen?' full-screen':''}`} onCancel={event=>{event.preventDefault();(fullScreen?onClose:onBack||onClose)();}} aria-labelledby={titleId}><div className="dialog-head">{onBack?<button className="icon-button" onClick={onBack} aria-label={backLabel} title={backLabel}><ArrowLeft size={22}/></button>:null}<h2 id={titleId} className={fullScreen?'sr-only':undefined}>{title}</h2>{fullScreen?<Mark/>:null}<button className="icon-button" onClick={onClose} aria-label="Close"><X size={22}/></button></div>{children}</dialog>;
 return typeof document==='undefined'?null:createPortal(dialog,document.body);
}
export function ActionForm({onSubmit,children,label='Save',busyLabel='Saving…',secondary,disabled=false,resetOnSuccess=false,draftKey,successLabel,retrySafe=false,submissionKey}:{onSubmit:(data:FormData)=>Promise<void>;children:ReactNode;label?:string;busyLabel?:string;secondary?:ReactNode;disabled?:boolean;resetOnSuccess?:boolean;draftKey?:string;successLabel?:string;retrySafe?:boolean;submissionKey?:string}){
 const retryKey=submissionKey||draftKey;
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
 useEffect(()=>{if(!done)return;const timer=setTimeout(()=>setDone(false),1600);return()=>clearTimeout(timer);},[done]);
 const ref=useRef<HTMLFormElement>(null),entryId=useRef('');
 useEffect(()=>{if(!draftKey||!ref.current)return;const values=readDraft<Record<string,string|boolean>>(draftKey,{});for(const el of Array.from(ref.current.elements)){if(!(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement||el instanceof HTMLSelectElement)||!el.name||el.type==='file')continue;const value=values[el.name];if(value===undefined)continue;if(el instanceof HTMLInputElement&&el.type==='checkbox')el.checked=Boolean(value);else el.value=String(value);}},[draftKey]);
 function remember(){setDone(false);if(!draftKey||!ref.current)return;const values:Record<string,string|boolean>={};for(const el of Array.from(ref.current.elements)){if(!(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement||el instanceof HTMLSelectElement)||!el.name||el.type==='file')continue;values[el.name]=el instanceof HTMLInputElement&&el.type==='checkbox'?el.checked:el.value;}writeDraft(draftKey,values);}
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;const form=e.currentTarget;const submitter=(e.nativeEvent as SubmitEvent).submitter;const data=new FormData(form,submitter);if(retrySafe){entryId.current=entryId.current||(retryKey?readDraft(retryKey+':submission',''):'')||crypto.randomUUID();if(retryKey)writeDraft(retryKey+':submission',entryId.current);data.set('entry_id',entryId.current);}setBusy(true);setDone(false);setError('');try{await onSubmit(data);setDone(true);entryId.current='';if(draftKey)clearDraft(draftKey);if(retryKey)clearDraft(retryKey+':submission');if(resetOnSuccess)form.reset();}catch(e){setError(e instanceof Error?e.message:'That did not save. Please try again.');}finally{setBusy(false);}}
 return <form ref={ref} onChange={remember} onSubmit={submit}>{children}{error?<p className="form-error" role="alert">{error}</p>:null}<div className="form-actions"><button className="primary" disabled={busy||disabled}>{busy?busyLabel:done&&(successLabel||resetOnSuccess)?successLabel||'Added':label}{done&&(successLabel||resetOnSuccess)?<Check className="save-check" size={18}/>:<ArrowRight size={16}/>}</button>{secondary}</div></form>;
}
export const field=(f:FormData,key:string)=>String(f.get(key)||'').trim();
export function Image({id,alt,className='',full=false}:{id:string;alt:string;className?:string;full?:boolean}){return <img className={className} src={`/api/media/${id}${full?'?full=1':''}`} alt={alt} loading="lazy"/>;}
