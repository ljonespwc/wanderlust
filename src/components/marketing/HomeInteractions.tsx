'use client';
import {useEffect,useRef,useState} from 'react';
import type {DragEvent} from 'react';
const initialIdeas=[
 {id:'tram',title:'Tram 28 through Alfama',img:'tram',day:''},
 {id:'ribeira',title:'Dinner at Mercado da Ribeira',img:'ribeira',day:''},
 {id:'trail',title:'Seven Hanging Valleys Trail',img:'marinha',day:''},
 {id:'sardines',title:'Grilled sardines by the harbour',img:'sardines',day:''},
 {id:'ria',title:'Boat through the Ria Formosa',img:'ria',day:''},
 {id:'porto',title:'Sunset on the Ribeira in Porto',img:'porto',day:''},
 {id:'lighthouse',title:'Cabo de São Vicente',img:'lighthouse',day:'d14'},
 {id:'olhao',title:'Saturday market in Olhão',img:'olhao',day:'d15'}
];
const days=[{id:'d10',n:'03',name:'Lisbon',booked:'Train from Porto, 11:50'},{id:'d14',n:'07',name:'The Algarve coast'},{id:'d15',n:'08',name:'Olhão and the lagoon'}];
export function PlannerDemo(){
 const [items,setItems]=useState(initialIdeas),[selected,setSelected]=useState(''),[over,setOver]=useState<string|null>(null),[status,setStatus]=useState('');
 const root=useRef<HTMLDivElement>(null);
 function move(id:string,day:string){
  const item=items.find(item=>item.id===id);if(!item)return;
  if(day&&item.day!==day&&items.filter(item=>item.day===day).length>=2){setStatus('That day already has two ideas. Try another day or return an idea to Ideas.');return;}
  setItems(current=>current.map(item=>item.id===id?{...item,day}:item));setSelected('');
  setStatus(`${item.title} moved to ${days.find(d=>d.id===day)?.name||'Ideas'}.`);
  requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>(`[data-idea="${id}"]`)?.focus({preventScroll:true}));
 }
 const drop=(event:DragEvent,day:string)=>{event.preventDefault();setOver(null);move(event.dataTransfer.getData('text/plain'),day);};
 function idea(item:typeof initialIdeas[number]){return <button type="button" className={'hp-pitem'+(selected===item.id?' hp-sel':'')} data-idea={item.id} key={item.id} draggable aria-pressed={selected===item.id} onDragStart={e=>{e.dataTransfer.setData('text/plain',item.id);e.dataTransfer.effectAllowed='move';}} onClick={e=>{e.stopPropagation();setSelected(selected===item.id?'':item.id);setStatus(selected===item.id?'Selection cleared.':`${item.title} selected. Choose an empty slot or return it to Ideas.`);}}><img src={'/homepage/'+item.img+'.webp'} alt=""/><span>{item.title}</span></button>;}
 return <div ref={root}><p className="hp-plan-help" id="plan-help">Drag an idea, or select it and choose an empty slot. This is a sample trip.</p><div className="hp-planner" id="plan" aria-describedby="plan-help">
 <div className={'hp-ui hp-tray hp-zone'+(over===''?' hp-over':'')} onDragOver={e=>{e.preventDefault();setOver('');}} onDragLeave={()=>setOver(null)} onDrop={e=>drop(e,'')}><h3>Ideas</h3><div className="hp-tray-items" id="tray">{items.filter(item=>!item.day).map(idea)}{selected&&items.find(item=>item.id===selected)?.day?<button type="button" className="hp-empty" onClick={()=>move(selected,'')}>Return to Ideas</button>:!items.some(item=>!item.day)?<div className="hp-empty">Everything has a day.</div>:null}</div></div>
 <div className="hp-pdays" id="days">{days.map(day=>{const placed=items.filter(item=>item.day===day.id);return <div key={day.id} className={'hp-pday hp-zone'+(over===day.id?' hp-over':'')} onDragOver={e=>{e.preventDefault();setOver(day.id);}} onDragLeave={()=>setOver(null)} onDrop={e=>drop(e,day.id)}><div className="hp-day"><b>{day.n}</b><span>{day.name}</span>{day.booked?<small className="hp-lockchip"><svg className="hp-icon"><use href="#i-lock"/></svg>{day.booked} <i>Booked</i></small>:null}</div><div className="hp-pstops">{placed.map(idea)}{Array.from({length:2-placed.length},(_,index)=><button type="button" className="hp-empty hp-slim" key={index} aria-label={`Place selected idea in ${day.name}, slot ${placed.length+index+1}`} onClick={()=>selected?move(selected,day.id):setStatus('Select an idea first, then choose a slot.')}>{selected?'Add selected idea here':'Drop an idea here'}</button>)}</div></div>;})}</div>
 </div><p className="sr-only" role="status" aria-live="polite">{status}</p></div>;
}
export function HomeMotion(){
 useEffect(()=>{
  const root=document.querySelector<HTMLElement>('.homepage');if(!root)return;
  const slabs=[...root.querySelectorAll<HTMLElement>('.hp-slab')],bar=root.querySelector<HTMLElement>('.hp-topbar')!;
  const mq=matchMedia('(min-width:1000px) and (min-height:900px)'),calm=matchMedia('(prefers-reduced-motion:reduce)');
  const pin=()=>{const b=bar.offsetHeight;root.style.setProperty('--bar',b+'px');slabs.forEach((el,i)=>{el.style.top=mq.matches?Math.max(b-6,Math.min(b+6+i*12,innerHeight-el.offsetHeight-10))+'px':'';});};
  const rows=[...root.querySelectorAll<HTMLDetailsElement>('.hp-tripday')],animations=new Map<HTMLDetailsElement,Animation>();
  function slide(row:HTMLDetailsElement,open:boolean){
   const body=row.querySelector<HTMLElement>('.hp-tstops')!;
   animations.get(row)?.cancel();animations.delete(row);row.classList.toggle('hp-on',open);
   if(open)row.open=true;
   if(calm.matches||!body.animate){row.open=open;body.style.overflow='';return;}
   const shut={height:'0px',paddingBottom:'0px',opacity:0},full={height:body.offsetHeight+'px',paddingBottom:'6px',opacity:1};
   body.style.overflow='hidden';const animation=body.animate(open?[shut,full]:[full,shut],{duration:340,easing:'cubic-bezier(.3,.7,.2,1)',fill:'forwards'});animations.set(row,animation);
   animation.onfinish=()=>{animations.delete(row);if(!open)row.open=false;animation.cancel();body.style.overflow='';};
  }
  const handlers=rows.map(row=>{row.removeAttribute('name');row.classList.toggle('hp-on',row.open);const summary=row.querySelector('summary')!;const handler=(e:Event)=>{e.preventDefault();const opening=!row.classList.contains('hp-on');rows.forEach(other=>{if(other!==row&&other.classList.contains('hp-on'))slide(other,false);});slide(row,opening);};summary.addEventListener('click',handler);return()=>summary.removeEventListener('click',handler);});
  const observer=new ResizeObserver(pin);[bar,...slabs].forEach(el=>observer.observe(el));window.addEventListener('resize',pin);pin();
  return()=>{observer.disconnect();window.removeEventListener('resize',pin);handlers.forEach(remove=>remove());animations.forEach(animation=>animation.cancel());};
 },[]);
 return null;
}
