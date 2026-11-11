'use client';
import {PhotoPicker,uploadPhoto,type PhotoSelection} from './PhotoPicker';
import { useState,useEffect } from 'react';
import { ActionForm,Dialog,field,type Act } from './shared';
import {readDraft,writeDraft,clearDraft} from './Workspace';
import { categories,categoryLabels,detailFields,type Idea,type Category,type Details } from '@/lib/types';
export function IdeaCapture({open,userId,tripId,act,onClose,onSaved}:{open:boolean;userId:string;tripId:string;act:Act;onClose:()=>void;onSaved:(id:string)=>void}){
 const [started,setStarted]=useState(open);
 useEffect(()=>{if(open)setStarted(true);},[open]);
 // Keep the native file input and unfinished upload state while the dialog is closed.
 // Text recovery also survives a reload, scoped to this account and trip.
 return open||started?<Dialog title="What caught your eye?" open={open} onClose={onClose} wide><IdeaForm draftKey={`${userId}:idea-capture:${tripId}`} tripId={tripId} act={act} onCancel={()=>{setStarted(false);onClose();}} onSaved={id=>{setStarted(false);onSaved(id);}}/></Dialog>:null;
}
export function IdeaForm({idea:currentIdea,tripId,act,onSaved,onCancel,draftKey}:{idea?:Idea;tripId:string;act:Act;onSaved:(id:string)=>void;onCancel?:()=>void;draftKey?:string}){
 const [idea]=useState(()=>draftKey?readDraft<Idea|undefined>(draftKey+':base',currentIdea):currentIdea);
 const [category,setCategory]=useState<Category>(()=>draftKey?readDraft<Category>(draftKey+':category',idea?.category||'other'):idea?.category||'other');
 useEffect(()=>{if(draftKey&&idea)writeDraft(draftKey+':base',idea);},[draftKey,idea]);
 useEffect(()=>{if(draftKey)writeDraft(draftKey+':category',category);},[draftKey,category]);
 const [photo,setPhoto]=useState<PhotoSelection|null>(null),[photoBusy,setPhotoBusy]=useState(false),[saved,setSaved]=useState<{id:string;revision:number}|null>(null);
 const d=idea?.details||{};
 return <ActionForm disabled={photoBusy} draftKey={draftKey} label={idea?'Save changes':'Save this idea'} secondary={onCancel?<button className="secondary" type="button" onClick={()=>{if(draftKey){clearDraft(draftKey);clearDraft(draftKey+':base');clearDraft(draftKey+':category');}onCancel();}}>Discard changes</button>:undefined} onSubmit={async f=>{
  const values:Details={...d};for(const [key,value] of f.entries())if(key.startsWith('detail.'))values[key.slice(7)]=String(value).trim();
  let title=field(f,'title'),url=field(f,'url');
  if(/^https?:\/\//i.test(title)){url=url||title;title=new URL(title).hostname.replace(/^www\./,'');}
  if(!title&&url)title=new URL(url).hostname.replace(/^www\./,'');
  if(!title&&photo)title='A photo worth keeping';
  if(!title)throw new Error('Add an idea, a link, or a photo.');
  const p={title,category,url,location:field(f,'location'),note:field(f,'note'),details:values};
  const current=saved||(idea?{id:idea.id,revision:idea.revision}:null);
  const result=await act(current?'editIdea':'createIdea',current?{...p,id:current.id,revision:current.revision,booked:f.get('booked')==='on'}:{...p,trip_id:tripId});
  const ideaId=current?.id||String(result.ideaId);setSaved({id:ideaId,revision:current?current.revision+1:1});if(photo)await uploadPhoto(photo,tripId,ideaId);if(draftKey){clearDraft(draftKey+':base');clearDraft(draftKey+':category');}onSaved(ideaId);
 }}>
 <div className="form-row"><label>What caught your eye?<input name="title" defaultValue={idea?.title} placeholder="An idea or a link…" maxLength={3000} autoFocus data-autofocus/></label><label>Kind of idea<select name="category" value={category} onChange={e=>setCategory(e.target.value as Category)}>{categories.map(c=><option key={c} value={c}>{categoryLabels[c]}</option>)}</select></label></div>
 <PhotoPicker context={{kind:"idea",tripId,title:idea?.title||"",category}} fromForm value={photo} onChange={setPhoto} onBusy={setPhotoBusy}/>
 <details className="capture-extras"><summary>More about this idea</summary>
 <label>Original link <span>optional</span><input name="url" type="url" defaultValue={idea?.url} placeholder="https://…"/></label>
 <label>Why you like it <span>optional</span><textarea name="note" defaultValue={idea?.note} placeholder="Imagine breakfast here." rows={3} maxLength={8000}/></label>
 <label>Area or location <span>optional</span><input name="location" defaultValue={idea?.location} placeholder="A town, trail, or neighbourhood" maxLength={200}/></label>
 </details>
 <details className="capture-extras"><summary>Practical details</summary><div className="practical-fields"><div className="form-row">{detailFields[category].map(([key,label])=><label key={key}>{label}<input name={`detail.${key}`} defaultValue={String(d[key]||'')}/></label>)}</div><div className="form-row three"><label>Price<input name="detail.price" inputMode="decimal" defaultValue={typeof d.amount_minor==='number'?String(d.amount_minor/10**Number(d.currency_digits??2)):''} placeholder="Unknown"/></label><label>Currency<input name="detail.currency" defaultValue={String(d.currency||'')} placeholder="EUR" maxLength={3}/></label><label>Price is for<input name="detail.priceBasis" defaultValue={String(d.priceBasis||'')} placeholder="Total / per person / per night"/></label></div><div className="form-row"><label>Price checked on<input name="detail.checkedAt" type="date" defaultValue={String(d.checkedAt||'')}/></label><label>People included<input name="detail.partySize" defaultValue={String(d.partySize||'')}/></label></div></div></details>
 {idea?<label className="check-label"><input name="booked" type="checkbox" defaultChecked={Boolean(idea.booked)}/>We have booked this </label>:null}
 </ActionForm>;
}
