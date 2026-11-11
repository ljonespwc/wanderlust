'use client';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {CalendarDays,Compass,Image as Photo,Sparkles} from 'lucide-react';

export function motionAllowed(){return typeof window!=='undefined'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;}
export function scrollToDay(id:string){document.getElementById(`day-${id}`)?.scrollIntoView({behavior:motionAllowed()?'smooth':'instant',block:'center'});}
export function retainMoveFocus(button:HTMLButtonElement){requestAnimationFrame(()=>{if(button.isConnected&&button.disabled)button.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});});}

// Only changes observed while mounted trigger a moment. Old saved states and polling don't replay it.
export function useChangePulse(value:string|number|boolean,duration=650,risingOnly=false){
 const previous=useRef(value),[active,setActive]=useState(false);
 useEffect(()=>{const changed=previous.current!==value&&(!risingOnly||Number(value)>Number(previous.current));previous.current=value;if(!changed||!value){setActive(false);return;}setActive(true);const timer=setTimeout(()=>setActive(false),duration);return()=>clearTimeout(timer);},[value,duration,risingOnly]);
 return active;
}

export function ScoutWait({kind='research'}:{kind?:'photos'|'day'|'research'}){
 const ref=useRef<HTMLSpanElement>(null),[playing,setPlaying]=useState(false);
 useEffect(()=>{const element=ref.current;if(!element)return;let visible=false;const update=()=>setPlaying(visible&&document.visibilityState==='visible');const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;update();});observer.observe(element);document.addEventListener('visibilitychange',update);return()=>{observer.disconnect();document.removeEventListener('visibilitychange',update);};},[]);
 const Icon=kind==='photos'?Photo:kind==='day'?CalendarDays:Compass;
 return <span ref={ref} className={`scout-wait scout-wait-${kind}${playing?' playing':''}`} aria-hidden="true"><span className="scout-wait-paper"/><span className="scout-wait-face"><Icon size={25}/></span><Sparkles className="scout-wait-spark" size={13}/></span>;
}

// Keep the same keyed nodes (and keyboard focus) while making a changed order visible.
export function MotionList({children,className='',id}:{children:ReactNode;className?:string;id?:string}){
 const ref=useRef<HTMLDivElement>(null),previous=useRef(new Map<string,{top:number;left:number}>()),signature=useRef<string|null>(null),running=useRef<Animation[]>([]);
 useLayoutEffect(()=>{
  const root=ref.current;if(!root)return;
  const nodes=Array.from(root.children).filter((el):el is HTMLElement=>el instanceof HTMLElement&&Boolean(el.dataset.motionKey));
  const nextSignature=nodes.map(el=>el.dataset.motionKey).join('|'),bounds=root.getBoundingClientRect();
  const next=new Map(nodes.map(el=>{const box=el.getBoundingClientRect();return [el.dataset.motionKey!,{top:box.top-bounds.top,left:box.left-bounds.left}];}));
  if(signature.current!==null&&signature.current!==nextSignature&&motionAllowed()){
   running.current.forEach(animation=>animation.cancel());running.current=[];
   for(const el of nodes){const key=el.dataset.motionKey!,from=previous.current.get(key),to=next.get(key)!;
    if(from){const x=from.left-to.left,y=from.top-to.top;if(Math.abs(x)+Math.abs(y)>1)running.current.push(el.animate([{transform:`translate(${x}px,${y}px)`},{transform:'translate(0,0)'}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'}));}
    else running.current.push(el.animate([{opacity:.3,transform:'translateY(5px)',backgroundColor:'#e6f8f2'},{opacity:1,transform:'translateY(0)',backgroundColor:getComputedStyle(el).backgroundColor}],{duration:300,easing:'ease-out'}));
   }
  }
  signature.current=nextSignature;previous.current=next;
 });
 useEffect(()=>()=>running.current.forEach(animation=>animation.cancel()),[]);
 return <div ref={ref} className={className} id={id}>{children}</div>;
}
