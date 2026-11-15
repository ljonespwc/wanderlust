'use client';
import {isTransportCategory} from '@/lib/types';
import {suggestionSubjectEdited} from '@/lib/suggestion-subject';
import {SuggestionSubject} from './SuggestionSubject';
import {activityTipLabels} from '@/lib/activity-tips';
import {useEffect,useRef,useState} from 'react';
import {Check,ImagePlus,Sparkles,X} from 'lucide-react';
import {PhotoPicker,uploadPhoto,type PhotoSelection} from './PhotoPicker';
import {ActionForm,Dialog,type Act} from './shared';
import {ScoutWait} from './Delight';
import {LinkPreview} from './LinkPreview';
import {IdeaPhoto} from './IdeaPhoto';
import {linkImport} from '@/lib/link-import';
import {ideaFormDraft,recoverIdeaDraft,unchangedIdeaDraft,type FormDraft} from '@/lib/idea-draft';
import {FlightForm,FlightFields} from './Flights';
import {flightDetails,flightTitle} from '@/lib/bookings';
import {readDraft,writeDraft,clearDraft} from './Workspace';
import {hasPhotoSubject} from '@/lib/photo-types';
import {categories,categoryLabels,detailFields,type AppState,type Idea,type IdeaDraft,type Candidate} from '@/lib/types';

export function IdeaCapture({open,flight=false,userId,tripId,state,act,refresh,onClose,onSaved,onFlightsSaved}:{open:boolean;flight?:boolean;userId:string;tripId:string;state:AppState;act:Act;refresh:()=>Promise<void>;onClose:()=>void;onSaved:(id:string)=>void;onFlightsSaved:(ids:string[],plan:boolean)=>void}){
 const [started,setStarted]=useState(open),[flightMode,setFlightMode]=useState(flight);
 useEffect(()=>{if(open)setStarted(true);},[open]);
 useEffect(()=>{if(open)setFlightMode(flight);},[open,flight]);
 // Closing keeps the draft and staged file; saving removes them.
 return open||started?<Dialog title={flightMode?'Add a flight':'Add your own idea'} open={open} onClose={onClose} wide><div hidden={flightMode}><IdeaForm active={!flightMode} draftKey={`${userId}:idea-capture:${tripId}`} tripId={tripId} state={state} act={act} refresh={refresh} onSaved={id=>{setStarted(false);onSaved(id);}}/></div>{flightMode?<FlightForm tripId={tripId} userId={userId} aiReady={state.aiReady} act={act} onSaved={(ids,plan)=>{setStarted(false);onFlightsSaved(ids,plan);}}/>:null}</Dialog>:null;
}
function initialDraft(idea:Idea|undefined,draftKey?:string):FormDraft{
 const old=draftKey?readDraft<Record<string,string|boolean>>(draftKey,{}):{};
 const base=ideaFormDraft(idea),details=base.details;
 for(const [key,value] of Object.entries(old))if(key.startsWith('detail.'))details[key.slice(7)]=String(value);
 const value:FormDraft={...base,title:String(old.title??base.title),category:draftKey?readDraft(draftKey+':category',base.category):base.category,url:String(old.url??base.url),location:String(old.location??base.location),note:String(old.note??base.note),details,booked:Boolean(old.booked??base.booked)};
 return draftKey?readDraft(draftKey+':form',value):value;
}
function ideaValues(form:FormDraft,photo:boolean):IdeaDraft{
 let title=form.title.trim(),url=form.url.trim();
 if(/^https?:\/\//i.test(title)){url=url||title;title=new URL(title).hostname.replace(/^www\./,'');}
 if(!title&&url)title=new URL(url).hostname.replace(/^www\./,'');
 if(!title&&photo)title='A photo worth keeping';
 if(!title)throw new Error('Add a name, a link, or a photo.');
 return {title,category:form.category,url,location:form.location.trim(),note:form.note.trim(),details:form.details};
}
const fieldName=(key:string)=>Object.hasOwn(activityTipLabels,key)?activityTipLabels[key]:key.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase());

export function IdeaForm({idea:currentIdea,tripId,state,act,refresh,onSaved,draftKey,active=true}:{active?:boolean;idea?:Idea;tripId:string;state?:AppState;act:Act;refresh:()=>Promise<void>;onSaved:(id:string)=>void;draftKey?:string}){
 const [recovery]=useState(()=>{const base=draftKey?readDraft<Idea|undefined>(draftKey+':base',currentIdea):currentIdea;return recoverIdeaDraft(currentIdea,base,initialDraft(base,draftKey));});
 const idea=recovery.idea;
 const [flightSchedule]=useState(()=>state?.dayItems.find(i=>i.idea_id===currentIdea?.id));
 const [form,setForm]=useState(recovery.form);
 const [subjectChoice,setSubjectChoice]=useState('');
 const [photo,setPhoto]=useState<PhotoSelection|null>(null),[photoBusy,setPhotoBusy]=useState(false),[scoutBusy,setScoutBusy]=useState(false),[scoutError,setScoutError]=useState('');
 const [photosOpen,setPhotosOpen]=useState(!idea?.media.length);
 const [detailsOpen,setDetailsOpen]=useState(()=>Boolean(idea&&Object.entries(form.details).some(([key,value])=>!key.startsWith('_')&&!['photoCredit','evidenceDate','evidenceNotes','checkInDate','checkOutDate'].includes(key)&&value!==''&&value!==null)));
 const [costOpen,setCostOpen]=useState(()=>Boolean(idea&&['price','amount_minor','currency','priceBasis','checkedAt','partySize'].some(key=>form.details[key]!==undefined&&form.details[key]!==null&&form.details[key]!=='')));
 const completed=useRef(false);
 const photoSection=useRef<HTMLElement>(null);
 const titleInput=useRef<HTMLInputElement>(null),requestId=useRef(0);
 useEffect(()=>{if(draftKey&&!completed.current){if(unchangedIdeaDraft(form,idea)){for(const suffix of ['',':form',':base',':category'])clearDraft(draftKey+suffix);}else{writeDraft(draftKey+':form',form);if(idea)writeDraft(draftKey+':base',idea);}}},[draftKey,form,idea]);
 useEffect(()=>()=>{requestId.current++;},[]);
 const job=state?.jobs.find(j=>j.id===form.jobId),pending=Boolean(job&&['queued','researching'].includes(job.status));
 const candidate=state?.candidates.find(c=>c.job_id===job?.id&&c.status!=='dismissed');
 const editedCandidate=state?.candidates.find(c=>c.id===form.candidateId);
 const needsSubjectChoice=Boolean(editedCandidate&&suggestionSubjectEdited(editedCandidate,form));
 const used=Boolean(form.candidateId&&form.candidateId===candidate?.id),details=form.details;
 let changedSubject=false;
 if(job?.capture&&!used){try{const current=ideaValues(form,false);changedSubject=current.title!==job.capture.title||current.location!==job.capture.location||current.url!==job.capture.url;}catch{changedSubject=true;}}
 function clear(){if(draftKey)for(const suffix of ['',':form',':base',':category'])clearDraft(draftKey+suffix);}
 function detail(key:string,value:string){setForm(f=>({...f,details:{...f.details,[key]:value}}));}
 async function scout(){
  const request=++requestId.current;setScoutError('');setScoutBusy(true);
  try{const capture=ideaValues(form,false);const r=await act('createJob',{trip_id:tripId,kind:'research',brief:`Fill in the useful details for ${capture.title}.`,capture});if(request===requestId.current)setForm(f=>({...f,jobId:String(r.jobId)}));}
  catch(e){if(request===requestId.current)setScoutError((e as Error).message);}
  finally{if(request===requestId.current)setScoutBusy(false);}
 }
 function useDetails(c:Candidate){
  setDetailsOpen(true);
  setForm(f=>({...f,title:!f.title.trim()||/^https?:\/\//i.test(f.title)?c.title:f.title,category:f.category==='other'?c.category:f.category,url:f.url||c.url,location:f.location||c.location,note:f.note||c.reason,details:{...c.details,...Object.fromEntries(Object.entries(f.details).filter(([,v])=>v!==''&&v!==null))},candidateId:c.id}));
  requestAnimationFrame(()=>{titleInput.current?.scrollIntoView({block:'center'});titleInput.current?.focus({preventScroll:true});});
 }
 const structuredFlight=form.category==='flight'&&details._flight==='1';
 const syncFlight=Boolean(structuredFlight&&flightSchedule&&details.departure!==idea?.details.departure);
 const namedFields=structuredFlight?[]:detailFields[form.category].filter(([k])=>k!=='dates'||Boolean(details.dates&&!details.checkInDate&&!details.checkOutDate)),extraFields=Object.keys(details).filter(k=>!k.startsWith('_')&&!namedFields.some(([name])=>name===k)&&!(structuredFlight&&k in flightDetails(details))&&!['checkInDate','checkOutDate','price','currency','priceBasis','checkedAt','partySize','amount_minor','currency_digits','evidenceDate','evidenceNotes','photoCredit'].includes(k));
 const previewUrl=form.url.trim()||(/^https?:\/\//i.test(form.title.trim())?form.title.trim():'');
 const linkFields=<>
  <label>Original link <span>(optional)</span><input name="url" type="url" value={form.url} onChange={e=>setForm(f=>({...f,url:e.target.value}))} placeholder="https://…" maxLength={3000}/></label>
  {active&&previewUrl&&(!idea||previewUrl!==idea.url.trim())?<LinkPreview tripId={tripId} url={previewUrl} canUse={preview=>linkImport(form,preview,Boolean(photo||idea?.media.length)).changed} onUse={preview=>{
   const imported=linkImport(form,preview,Boolean(photo||idea?.media.length));if(!imported.changed)return false;
   setForm(f=>({...f,...imported.fields}));if(imported.photo){setPhoto({found:imported.photo});setPhotosOpen(true);}return true;
  }}/>:null}
 </>;
 return <div className="idea-capture-form"><ActionForm retrySafe submissionKey={draftKey} disabled={photoBusy||scoutBusy} label={idea?'Save changes':'Save idea'} onSubmit={async submission=>{
  const values=ideaValues(form,Boolean(photo)),current=form.saved||(idea?{id:idea.id,revision:idea.revision}:null);
  const result=current?await act('editIdea',{...values,id:current.id,revision:current.revision,booked:form.booked,...(syncFlight?{flight_schedule:{day_id:flightSchedule!.day_id,timing:flightSchedule!.timing}}:{})}):form.candidateId?await act('acceptCandidate',{id:form.candidateId,...values,booked:form.booked,...(needsSubjectChoice?{same_subject:subjectChoice==='same'}:{})}):await act('createIdea',{...values,trip_id:tripId,booked:form.booked,entry_id:String(submission.get('entry_id'))});
  const ideaId=current?.id||String(result.ideaId);setForm(f=>({...f,saved:{id:ideaId,revision:current?current.revision+1:1}}));
  if(photo){await uploadPhoto(photo,tripId,ideaId);await refresh();}
  if(pending)void act('cancelJob',{id:job!.id}).catch(()=>{});
  completed.current=true;clear();onSaved(ideaId);
 }}>
  <label>{idea?'Name':'Name or link'}<input ref={titleInput} name="title" value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} placeholder={idea?'Name of this idea':state?.trip?.destination?`A place in ${state.trip.destination.split(/[·;\n]/)[0].trim()}, or a link`:'A place, an outing, or a link'} maxLength={3000} autoFocus={active} data-autofocus={active||undefined}/></label>
  <div className="form-row"><label>Location <span>(optional)</span><input name="location" value={form.location} onChange={e=>setForm(f=>({...f,location:e.target.value}))} placeholder="Town, neighbourhood, or trail" maxLength={200}/></label><label>Kind of idea<select name="category" value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value as Idea['category']}))}>{categories.filter(c=>!isTransportCategory(c)||c===idea?.category).map(c=><option key={c} value={c}>{categoryLabels[c]}</option>)}</select></label></div>
  {needsSubjectChoice?<SuggestionSubject value={subjectChoice} onChange={setSubjectChoice}/>:null}
  {!idea?linkFields:null}
  {structuredFlight?<FlightFields value={flightDetails(details)} onChange={flight=>setForm(f=>{const prior=flightDetails(f.details);return {...f,title:f.title===flightTitle(prior)?flightTitle(flight):f.title,location:f.location===`${prior.origin} → ${prior.destination}`?`${flight.origin} → ${flight.destination}`:f.location,details:{...f.details,...flight}};})}/>:null}
  <label>Description <span>(optional)</span><textarea name="note" value={form.note} onChange={e=>setForm(f=>({...f,note:e.target.value}))} placeholder="What appeals, or what you’d like to know." rows={3} maxLength={8000}/></label>
  {syncFlight?<p className="capture-status">Saving updates this flight’s date and time in Plan.</p>:null}
  {!idea&&state?<section className="capture-scout" aria-label="Scout’s help">
   {pending||scoutBusy?<div className="capture-scout-wait" role="status"><ScoutWait kind="research"/><span>Scout is filling in the details…</span>{pending?<button type="button" className="text-button" onClick={()=>void act('cancelJob',{id:job!.id}).catch(e=>setScoutError(e.message))}>Stop search</button>:null}</div>:<button type="button" className="secondary scout-button" disabled={!state.aiReady||(!form.title.trim()&&!form.url.trim())} onClick={()=>void scout()}><Sparkles size={19}/>{job?'Ask Scout again':'Let Scout fill in the details'}</button>}
   {scoutError||job?.error?<p className="form-error" role="alert">{scoutError||job?.error}</p>:null}
   {job?.status==='cancelled'?<p className="capture-status" role="status">Stopped. Your idea is still here.</p>:null}
   {job?.status==='ready'&&!candidate?<p className="capture-status" role="status">{job.summary||'Add a more specific name, location, or link for Scout to work with.'}</p>:null}
   {job?.status==='ready'&&candidate?(used?<p className="capture-status kept" role="status"><Check size={18}/>Details added. Edit anything you like.</p>:changedSubject?<p className="capture-status" role="status">The idea changed. Ask Scout again for matching details.</p>:<div className="capture-proposal">
    <div className="inline-editor-heading"><h3>{candidate.title}</h3><button type="button" className="icon-button" aria-label="Dismiss Scout’s suggested details" onClick={()=>setForm(f=>({...f,jobId:''}))}><X size={20}/></button></div>{candidate.location?<p className="location">{candidate.location}</p>:null}<p>{candidate.reason}</p>
    <details><summary>Practical details</summary>{Object.entries(candidate.details).filter(([k])=>!k.startsWith('_')).map(([k,v])=><div className="fact" key={k}><span>{fieldName(k)}</span><strong>{String(v)}</strong></div>)}{candidate.gaps?<p className="evidence-gap">{candidate.gaps}</p>:null}</details>
    <div className="capture-proposal-actions"><button type="button" className="secondary" onClick={()=>useDetails(candidate)}>Use these details</button></div>
   </div>):null}
  </section>:null}
  <section ref={photoSection} className="capture-photo" aria-label="Idea photo">
   <div className="capture-photo-heading"><h3>Photo <span>(optional)</span></h3>{!photosOpen&&!photo?<button type="button" className="text-button" onClick={()=>{setPhotosOpen(true);requestAnimationFrame(()=>photoSection.current?.querySelector<HTMLButtonElement>('.photo-picker button:not(:disabled)')?.focus({preventScroll:true}));}} aria-expanded={false}><ImagePlus size={18}/>Change photo</button>:null}</div>
   {idea?.media.length&&!photo?<div className="capture-current-photo"><IdeaPhoto idea={{...idea,media:idea.media.slice(0,1)}} full/></div>:null}
   {photosOpen||photo?<PhotoPicker compact context={{kind:'idea',tripId,ideaId:idea?.id,title:form.title,category:form.category}} fromForm searchDisabled={!hasPhotoSubject({title:form.title,url:form.url})} value={photo} onChange={setPhoto} onBusy={setPhotoBusy}/>:null}
  </section>
  {namedFields.length||extraFields.length?<details className="capture-extras" open={detailsOpen} onToggle={e=>setDetailsOpen(e.currentTarget.open)}><summary>Practical details</summary><div className="practical-fields"><div className="form-row">{[...namedFields,...extraFields.map(k=>[k,fieldName(k)])].map(([key,label])=>{
   const multiline=!['duration','startTime','nights','distance','elevation','difficulty','departure','arrival','departureZone','arrivalZone','stops'].includes(key)||String(idea?.details[key]??'').length>40;
   return <label key={key} className={multiline?'practical-field-wide':undefined}>{label}{multiline?<textarea name={`detail.${key}`} value={String(details[key]??'')} rows={3} onChange={e=>detail(key,e.target.value)}/>:<input name={`detail.${key}`} value={String(details[key]??'')} onChange={e=>detail(key,e.target.value)}/>}</label>;
  })}</div></div></details>:null}
  <details className="capture-cost" open={costOpen} onToggle={e=>setCostOpen(e.currentTarget.open)}><summary>Cost <span>(optional)</span></summary><div className="form-row three"><label>Price<input name="detail.price" inputMode="decimal" value={String(details.price??'')} onChange={e=>detail('price',e.target.value)} placeholder="Unknown"/></label><label>Currency<input name="detail.currency" value={String(details.currency??'')} onChange={e=>detail('currency',e.target.value)} placeholder="EUR" maxLength={3}/></label><label>Price is for<input name="detail.priceBasis" value={String(details.priceBasis??'')} onChange={e=>detail('priceBasis',e.target.value)} placeholder="Total / per person / per night"/></label></div><div className="form-row"><label>Price checked on<input name="detail.checkedAt" type="date" value={String(details.checkedAt??'')} onChange={e=>detail('checkedAt',e.target.value)}/></label><label>People included<input name="detail.partySize" value={String(details.partySize??'')} onChange={e=>detail('partySize',e.target.value)}/></label></div></details>
  <section className="capture-source-booking" aria-label="Source and booking information">{idea?linkFields:null}
  <div className={`capture-booking${form.booked?' is-booked':''}`}><label className="check-label"><input name="booked" type="checkbox" checked={form.booked} onChange={e=>setForm(f=>({...f,booked:e.target.checked}))}/>Already booked</label>
  {form.category==='stay'?<div className="form-row"><label>Check-in <span>(optional)</span><input name="detail.checkInDate" type="date" value={String(details.checkInDate||'')} onInput={e=>detail('checkInDate',e.currentTarget.value)}/></label><label>Check-out <span>(optional)</span><input name="detail.checkOutDate" type="date" value={String(details.checkOutDate||'')} onInput={e=>detail('checkOutDate',e.currentTarget.value)}/></label></div>:null}</div>
  </section>
 </ActionForm></div>;
}
