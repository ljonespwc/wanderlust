'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Check,Compass,Hotel,Utensils,Footprints,Plane,Pencil,Sparkles,Wallet,Heart} from 'lucide-react';
import {ActionForm,Dialog,Avatar,type Act} from './shared';
import {styleQuestions,styleGroups,practicalFields,styleValues,choiceText,type TravelStyle,type StyleChoice} from '@/lib/travel-style';
import type {AppState} from '@/lib/types';
const groupIcons={stays:Hotel,food:Utensils,days:Footprints,travel:Plane};
type Stage='home'|'choices'|'more'|'practical'|'review';
export function TravelStylePanel({state,act,onClose,onBack}:{state:AppState;act:Act;onClose:()=>void;onBack?:()=>void}){
 const [stage,setStage]=useState<Stage>('home'),[draft,setDraft]=useState<TravelStyle>(state.travelStyle),[index,setIndex]=useState(0),[single,setSingle]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmClose,setConfirmClose]=useState(false),[notice,setNotice]=useState('');
 const closeAction=useRef(onClose),baseline=useRef(JSON.stringify(styleValues(state.travelStyle))),panelBody=useRef<HTMLDivElement>(null);
 const dirty=JSON.stringify(styleValues(draft))!==baseline.current;
 const current=stage==='home'?state.travelStyle:draft;
 const q=styleQuestions[index],Icon=groupIcons[q.group];
 const stale=stage!=='home'&&draft.version!==state.travelStyle.version;
 useEffect(()=>{const parent=panelBody.current?.closest('dialog');if(parent)parent.scrollTop=0;panelBody.current?.querySelector<HTMLElement>('[data-step-focus]')?.focus({preventScroll:true});},[stage,index,confirmClose]);
 useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 function start(next:Stage,question=0,one=false){const copy=structuredClone(state.travelStyle);setDraft(copy);baseline.current=JSON.stringify(styleValues(copy));setIndex(question);setSingle(one);setError('');setNotice('');setStage(next);}
 function leave(action=onClose){if(busy)return;if(stage!=='home'&&dirty){closeAction.current=action;setConfirmClose(true);}else action();}
 function back(){if(busy)return;if(confirmClose){setConfirmClose(false);return;}if(stage==='home'){leave(onBack||onClose);return;}if(stage==='choices'&&!single&&index>0){setIndex(i=>i-1);return;}if(stage==='more'){setIndex(7);setStage('choices');return;}if(stage==='review'){leave(()=>setStage('home'));return;}setStage('review');}
 function answer(value?:StyleChoice){setDraft(d=>{const choices={...d.choices};if(value)choices[q.id]=value;else delete choices[q.id];return {...d,choices};});}
 function next(){if(single){setStage('review');return;}if(index===styleQuestions.length-1){setStage('practical');return;}if(index===7){setStage('more');return;}setIndex(i=>i+1);}
 async function save(){setBusy(true);setError('');try{const r=await act('saveTravelStyle',{version:draft.version,...styleValues(draft),trip_id:state.trip?.id});const saved=r.travelStyle as TravelStyle;setDraft(saved);baseline.current=JSON.stringify(styleValues(saved));setStage('home');setNotice('Saved for both of us.');}catch(e){setError(e instanceof Error?e.message:'Your choices haven’t saved. Try again.');}finally{setBusy(false);}}
 const title=confirmClose?'Keep these changes?':stage==='choices'?q.question:stage==='more'?'That’s a good start.':stage==='practical'?'A few practical things.':stage==='review'?'Sound like us?':'Our travel style';
 return <Dialog title={title} wide onClose={()=>leave()} onBack={stage!=='home'||onBack?back:undefined} backLabel={stage==='home'?'Back to settings':'Back'}><div className="travel-style" ref={panelBody}>
 {confirmClose?<div className="style-leave"><p>Your saved preferences haven’t changed yet.</p><button className="primary" onClick={()=>setConfirmClose(false)}>Keep editing<ArrowRight size={18}/></button><button className="text-button" onClick={()=>{setConfirmClose(false);setDraft(state.travelStyle);baseline.current=JSON.stringify(styleValues(state.travelStyle));closeAction.current();}}>Discard these changes</button></div>:<>
 {stage==='home'&&!current.updatedAt?<div className="style-intro">
  <div className="style-intro-art" aria-hidden="true"><span><Hotel size={39}/></span><span><Utensils size={36}/></span><span><Compass size={42}/></span></div>
  <h3>What sounds like us?</h3><p>A few choices to help Scout find the places we’ll love. One travel style, shared by both of us.</p>
  <button className="primary" onClick={()=>start('choices')}>Let’s find our style<ArrowRight size={19}/></button><button className="text-button" onClick={()=>start('review')}>Set preferences myself</button>
 </div>:null}
 {stage==='choices'?<>
  {!single?<div className="style-progress"><span>{index+1} of {styleQuestions.length}</span><progress value={index+1} max={styleQuestions.length} aria-label="Travel choices"/></div>:null}
  <div key={q.id} className="style-options" role="group" aria-label={q.question}>{(['left','right'] as const).map(side=><button key={side} data-step-focus={side==='left'?true:undefined} className={`style-option ${q.group} ${side}`} aria-pressed={draft.choices[q.id]===side} onClick={()=>answer(side)}><span className="style-option-art" aria-hidden="true"><Icon size={42}/></span><strong>{q[side].title}</strong><span>{q[side].description}</span>{draft.choices[q.id]===side?<Check className="style-option-check save-check" size={24}/>:null}</button>)}</div>
  <div className="style-choice-actions"><button className="text-button style-either" aria-pressed={draft.choices[q.id]==='either'} onClick={()=>answer('either')}>{draft.choices[q.id]==='either'?<Check size={19}/>:null}Either works</button><button className="primary" onClick={next}>{single?'Review our style':draft.choices[q.id]?'Next':'Skip for now'}<ArrowRight size={18}/></button></div>
  {draft.choices[q.id]?<button className="text-button style-clear" onClick={()=>answer()}>Leave this open</button>:null}
 </>:null}
 {stage==='more'?<div className="style-checkpoint"><span className="style-big-symbol"><Sparkles size={42}/></span><p>We’ve covered stays, food, and the shape of a day.</p><button className="primary" onClick={()=>setStage('practical')}>Finish with budgets & must-haves<ArrowRight size={18}/></button><button className="text-button" onClick={()=>{setIndex(8);setStage('choices');}}>Four more choices</button></div>:null}
 {stage==='practical'?<div className="style-practical"><p className="style-introduction">All optional. Add what matters to either of us.</p><ActionForm label="Review our style" onSubmit={async()=>{setStage('review');}}>
  <div><label>Budget currency<select name="currency" value={draft.currency} onChange={e=>setDraft(d=>({...d,currency:e.target.value}))} data-step-focus>{['CAD','EUR','USD','GBP','AUD','NZD','JPY','CHF'].map(c=><option key={c} value={c}>{c}</option>)}</select></label><div className="style-budget-fields">{practicalFields.filter(f=>'unit' in f).map(f=><label key={f.id}>{f.label}<input name={f.id} type="number" min="0.01" max={f.id==='hotelBudget'?100000:10000} step="any" value={draft[f.id as 'hotelBudget'|'mealBudget']??''} onChange={e=>{const value=e.target.value;setDraft(d=>({...d,[f.id]:value?Number(value):null}));}} placeholder="No amount set"/><span>{'unit' in f?f.unit:''}</span></label>)}</div>
  <p className="style-budget-note">Usual budgets. You can ask Scout for a splurge any time.</p>
  {practicalFields.filter(f=>'hint' in f).map(f=><label key={f.id}>{f.label}<textarea name={f.id} rows={2} maxLength={600} value={String(draft[f.id as 'dietary'|'access'|'essentials'])} onChange={e=>setDraft(d=>({...d,[f.id]:e.target.value}))} placeholder={'hint' in f?f.hint:''}/></label>)}</div>
 </ActionForm></div>:null}
 {(stage==='home'&&Boolean(current.updatedAt))||stage==='review'?<>
  <p className="style-introduction">{stage==='review'?'These preferences will guide Scout for both of us.':'Shared by both of us. Used whenever Scout makes recommendations.'}</p>
  <div className="style-summary">{styleGroups.map(group=>{const GIcon=groupIcons[group.id];return <section className={`style-summary-group ${group.id}`} key={group.id}><h3><GIcon size={24}/>{group.title}</h3>{styleQuestions.filter(q=>q.group===group.id).map(question=><button key={question.id} className="style-summary-row" disabled={busy} onClick={()=>{if(stage==='home')start('choices',styleQuestions.indexOf(question),true);else{setIndex(styleQuestions.indexOf(question));setSingle(true);setStage('choices');}}}><span><strong>{question.label}</strong><span>{choiceText(question,current.choices[question.id])}</span></span><Pencil size={17}/><span className="sr-only">Edit {question.label}</span></button>)}</section>;})}</div>
  <section className="style-requirements"><h3><Wallet size={24}/>Budgets & must-haves</h3><dl>{practicalFields.map(f=>{const value=current[f.id];return value?<div key={f.id}><dt>{f.label}</dt><dd>{typeof value==='number'?`${new Intl.NumberFormat(undefined,{style:'currency',currency:current.currency,maximumFractionDigits:2}).format(value)} ${'unit' in f?f.unit:''}`:value}</dd></div>:null;})}</dl>{!current.hotelBudget&&!current.mealBudget&&!current.dietary&&!current.access&&!current.essentials?<p>Nothing set here yet.</p>:null}<button className="text-button" disabled={busy} onClick={()=>stage==='home'?start('practical'):setStage('practical')}><Pencil size={17}/>Edit budgets & must-haves</button></section>
  {stage==='review'?<div className="style-save"><button className="primary" disabled={busy||stale} onClick={()=>void save()}><Check size={19}/>{busy?'Saving…':'Save our style'}</button><button className="text-button" disabled={busy} onClick={()=>{setSingle(false);setIndex(0);setStage('choices');}}>Go through the choices</button></div>:<><button className="text-button" onClick={()=>start('choices')}><Compass size={19}/>Go through the choices again</button>{current.updatedAt?<p className="style-updated">Updated by {state.people.find(p=>p.id===current.updatedBy)?.name||'us'} · {new Date(current.updatedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</p>:null}</>}
 </>:null}
 {stale?<div className="style-conflict" role="alert"><p>Your shared preferences changed while you were editing.</p><button className="text-button" onClick={()=>start('review')}>Discard my edits & load the latest</button></div>:null}
 {error?<p className="form-error" role="alert">{error}</p>:null}{notice?<p className="style-notice" role="status"><span className="together-avatars" aria-hidden="true">{state.people.map(person=><Avatar key={person.id} person={person}/>)}</span><Heart className="save-check" size={18}/>{notice}</p>:null}
 </>}
 </div></Dialog>;
}
