'use client';
import {dayLabel} from '@/lib/day-order';
import {isTransportCategory} from '@/lib/types';
import {useEffect,useRef,useState} from 'react';
import {Check,Copy,ExternalLink,Link,Link2Off,RefreshCw,Globe,Images,ChevronDown} from 'lucide-react';
import {Dialog} from './shared';
import {Workspace,readDraft,writeDraft,clearDraft} from './Workspace';
import {PublicTripPage} from './PublicTripPage';
import {projectTripPage,pageCount,type TripPageOptions,type TripPageSource,type PageIdea} from '@/lib/trip-page-view';
import styles from './TripPageEditor.module.css';
type Settings={version:number;enabled:boolean;url:string;options:TripPageOptions;source:TripPageSource;signupEnabled:boolean};
type Draft={version:number;options:TripPageOptions};
function toggle(list:string[],id:string,on:boolean){return on?[...new Set([...list,id])]:list.filter(v=>v!==id);}
export function TripPageEditor({tripId,userId,onBack}:{tripId:string;userId:string;onBack:()=>void}){
 const key=`trip-page:${userId}:${tripId}`;
 const [saved,setSaved]=useState<Settings|null>(null),[options,setOptions]=useState<TripPageOptions|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false),[notice,setNotice]=useState(''),[conflict,setConflict]=useState(false),[confirm,setConfirm]=useState<'disable'|'replace'|null>(null);
 const copyRef=useRef<HTMLButtonElement>(null);
 const [settingsOpen,setSettingsOpen]=useState(true);
 async function load(signal?:AbortSignal,recover=false){const r=await fetch(`/api/trip-page?trip=${encodeURIComponent(tripId)}`,{cache:'no-store',signal});const d=await r.json();if(!r.ok)throw new Error(d.error);setSaved(d);const draft=recover?readDraft<Draft|null>(key,null):null;setOptions(draft&&draft.version===d.version?{...d.options,...draft.options}:d.options);setConflict(false);setError('');}
 useEffect(()=>{const controller=new AbortController();void load(controller.signal,true).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>controller.abort();},[tripId]);
 useEffect(()=>{if(options&&saved)writeDraft(key,{version:saved.version,options});},[options,saved?.version,key]);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),3000);return()=>clearTimeout(timer);},[notice]);
 function patch(p:Partial<TripPageOptions>){setOptions(o=>o?{...o,...p}:o);setNotice('');setCopied(false);}
 async function save(action:'save'|'disable'|'replace'){
  if(!saved||!options||busy)return;setBusy(true);setError('');
  try{const r=await fetch('/api/trip-page',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tripId,version:saved.version,action,options})});const d=await r.json();if(!r.ok){setConflict(r.status===409);throw new Error(d.error);}setSaved(d);setOptions(d.options);setSettingsOpen(false);setConfirm(null);setCopied(false);clearDraft(key);setNotice(action==='disable'?'Sharing stopped.':action==='replace'?'New link ready. The old link no longer works.':'Your trip page is ready.');if(action!=='disable')requestAnimationFrame(()=>copyRef.current?.focus());}catch(e){setError(e instanceof Error?e.message:'That didn’t save. Your choices are still here.');}finally{setBusy(false);}
 }
 async function copy(){try{await navigator.clipboard.writeText(saved!.url);setCopied(true);}catch{setError('Select the link to copy it.');}}
 if(!saved||!options)return <Workspace title="Share a trip page" onBack={onBack} backLabel="Back to trip"><p role="status">{error||'Getting your preview ready…'}</p>{error?<button className="primary" onClick={()=>void load(undefined,true).catch(e=>setError(e.message))}>Try again</button>:null}</Workspace>;
 const page=projectTripPage(saved.source,options),count=pageCount(page),dirty=JSON.stringify(options)!==JSON.stringify(saved.options);
 const sharedIdeas=[...page.stays,...page.days.flatMap(d=>d.ideas)];
 const eligible=(i:PageIdea)=>(i.category!=='stay'||options.includeStays)&&(!isTransportCategory(i.category)||options.includeFlights);
 const selected=(i:PageIdea)=>options.mode==='highlights'?options.selectedIdeas.includes(i.id):!options.excludedIdeas.includes(i.id);
 function chooseIdea(id:string,on:boolean){patch(options!.mode==='highlights'?{selectedIdeas:toggle(options!.selectedIdeas,id,on)}:{excludedIdeas:toggle(options!.excludedIdeas,id,!on)});}
 function choice(i:PageIdea,disabled=false){return <label className={styles.ideaChoice} key={i.id}><input type="checkbox" checked={selected(i)&&!disabled} disabled={busy||disabled} onChange={e=>chooseIdea(i.id,e.target.checked)}/><span>{i.title}</span></label>;}
 return <div className={styles.shell}><Workspace title="Your trip, ready to share." onBack={onBack} backLabel="Back to trip"><div className={styles.layout}>
  <details className={styles.controls} open={settingsOpen} onToggle={e=>setSettingsOpen(e.currentTarget.open)}><summary className={styles.settingsHeading}><strong>Sharing choices</strong><span>{options.mode==='plan'?'Whole plan':'Only what I choose'}</span><ChevronDown size={19}/></summary><fieldset disabled={busy} className={styles.fieldset}><legend className="sr-only">What would you like to share?</legend><div className={styles.modes}>
   <button type="button" aria-pressed={options.mode==='plan'} className={options.mode==='plan'?styles.selected:''} onClick={()=>patch({mode:'plan'})}><Globe size={22}/><span>Whole plan</span></button>
   <button type="button" aria-pressed={options.mode==='highlights'} className={options.mode==='highlights'?styles.selected:''} onClick={()=>patch({mode:'highlights'})}><Images size={22}/><span>Only what I choose</span></button>
  </div><p className={styles.hint}>{options.mode==='plan'?'New plans appear automatically. Hide anything you’d rather keep private.':'Only the things you choose appear. Changes to them stay up to date.'}</p>
  <div className={styles.switches}>{([{key:'showDates',label:'Show trip dates'},{key:'showPhotos',label:'Photos in the details'},{key:'includeStays',label:'Include stays'},{key:'includeFlights',label:'Flights & trains'}] as const).map(o=><label key={o.key}><span>{o.label}</span><input type="checkbox" role="switch" checked={options[o.key]} onChange={e=>patch({[o.key]:e.target.checked})}/></label>)}</div>
  <details className={styles.selectIdeas} open={options.mode==='highlights'?true:undefined}><summary>Choose what to share</summary><div>
   {options.includeStays&&saved.source.ideas.some(i=>i.category==='stay')?<section className={styles.dayChoices}><h3>Stays</h3>{saved.source.ideas.filter(i=>i.category==='stay').map(i=>choice(i))}</section>:null}
   {saved.source.days.map((day,index)=>{const items=day.items.map(id=>saved.source.ideas.find(i=>i.id===id)).filter((i):i is PageIdea=>Boolean(i&&i.category!=='stay'&&eligible(i)));if(!items.length&&options.mode==='highlights')return null;const included=options.mode==='plan'?!options.excludedDays.includes(day.id):items.every(i=>selected(i));return <section className={styles.dayChoices} key={day.id}><label className={styles.dayChoice}><input type="checkbox" checked={included} ref={node=>{if(node)node.indeterminate=options.mode==='highlights'&&!included&&items.some(selected);}} onChange={e=>{if(options.mode==='plan')patch({excludedDays:toggle(options.excludedDays,day.id,!e.target.checked)});else patch({selectedIdeas:e.target.checked?[...new Set([...options.selectedIdeas,...items.map(i=>i.id)])]:options.selectedIdeas.filter(id=>!items.some(i=>i.id===id))});}}/><span>{day.date?new Intl.DateTimeFormat('en',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(day.date+'T12:00:00Z')):'Date to come'}<strong>{dayLabel(day,index+1)}</strong></span></label>{items.map(i=>choice(i,options.mode==='plan'&&options.excludedDays.includes(day.id)))}</section>;})}
   {!saved.source.ideas.length?<p>Add a few things to Plan first.</p>:null}
  </div></details>
  <label className={styles.sharedBy}>Shared by<input value={options.sharedBy} maxLength={120} placeholder="Your name or names" onChange={e=>patch({sharedBy:e.target.value})}/></label>
  <details className={styles.extra}><summary>A short introduction <span>(optional)</span></summary><textarea aria-label="Trip introduction" rows={2} maxLength={500} value={options.intro} placeholder="A few words for friends and family." onChange={e=>patch({intro:e.target.value})}/></details>
  {sharedIdeas.length?<details className={styles.extra}><summary>Add descriptions <span>(optional)</span></summary><p className={styles.hint}>Shown on this page only.</p><div className={styles.captions}>{sharedIdeas.map(i=><label key={i.id}>{i.title}<textarea rows={2} maxLength={300} value={options.captions[i.id]||''} onChange={e=>patch({captions:{...options.captions,[i.id]:e.target.value}})}/></label>)}</div></details>:null}
  </fieldset><p className={styles.privacy}>Anyone with the link can view this page. Your private notes and booking references stay out.</p></details>
  <div className={styles.actions}>
   {saved.enabled?<div className={styles.linkRow}><Link size={19}/><input aria-label="Trip page link" value={saved.url} readOnly onFocus={e=>e.target.select()}/></div>:null}
   {!saved.enabled||dirty?<button className="primary" disabled={busy||!count||conflict} onClick={()=>void save('save')}>{busy?'Saving…':saved.enabled?'Save changes':'Create share link'}<Link size={18}/></button>:<button ref={copyRef} className="primary" onClick={()=>void copy()}>{copied?<Check size={18}/>:<Copy size={18}/>} {copied?'Link copied':'Copy link'}</button>}
   {saved.enabled&&!dirty?<a className="text-button" href={saved.url} target="_blank" rel="noreferrer">Open page<ExternalLink size={17}/></a>:null}
   {!count?<p className={styles.hint}>Choose something from your plan to share.</p>:null}
   {notice?<p role="status" className={styles.notice}>{notice}</p>:null}
   {error?<p className="form-error" role="alert">{error}</p>:null}{conflict?<button className="text-button" onClick={()=>void load().catch(e=>setError(e.message))}>Load latest settings</button>:null}
  </div>
  {saved.enabled?<details className={styles.manage}><summary>Manage link</summary><button className="text-button" disabled={busy||dirty} onClick={()=>setConfirm('disable')}><Link2Off size={18}/>Stop sharing</button><button className="text-button" disabled={busy||dirty} onClick={()=>setConfirm('replace')}><RefreshCw size={18}/>Replace link</button></details>:null}
  <section className={styles.preview} aria-label="Trip page preview"><div className={styles.previewLabel}><span>Preview</span><span>{count} included</span></div><PublicTripPage page={page} preview signupEnabled={saved.signupEnabled}/></section>
 </div>{confirm?<Dialog title={confirm==='disable'?'Stop sharing this trip?':'Replace the share link?'} onClose={()=>{if(!busy)setConfirm(null);}}><p className={styles.confirm}>{confirm==='disable'?'The shared page and its photos will stop opening. Your trip stays exactly as it is.':'The old link will stop working. You’ll get a new link to send instead.'}</p><button className="primary" disabled={busy} onClick={()=>void save(confirm)}>{busy?'Saving…':confirm==='disable'?'Stop sharing':'Replace link'}</button>{error?<p role="alert" className="form-error">{error}</p>:null}</Dialog>:null}</Workspace></div>;
}
