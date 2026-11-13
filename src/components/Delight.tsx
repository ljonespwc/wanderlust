'use client';
import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {CalendarDays,Compass,Heart,Image as Photo,Plane,Sparkles,Star} from 'lucide-react';

export function motionAllowed(){return typeof window!=='undefined'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;}
export function scrollToDay(id:string){document.getElementById(`day-${id}`)?.scrollIntoView({behavior:motionAllowed()?'smooth':'instant',block:'center'});}
export function retainMoveFocus(button:HTMLButtonElement){requestAnimationFrame(()=>{if(button.isConnected&&button.disabled)button.parentElement?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});});}

// Only changes observed while mounted trigger a moment. Old saved states and polling don't replay it.
export function useChangePulse(value:string|number|boolean,duration=1250,risingOnly=false){
 const previous=useRef(value),[active,setActive]=useState(false);
 useEffect(()=>{const changed=previous.current!==value&&(!risingOnly||Number(value)>Number(previous.current));previous.current=value;if(!changed||!value){setActive(false);return;}setActive(true);const timer=setTimeout(()=>setActive(false),duration);return()=>clearTimeout(timer);},[value,duration,risingOnly]);
 return active;
}

export function ScoutWait({kind='research'}:{kind?:'photos'|'day'|'research'}){
 const ref=useRef<HTMLSpanElement>(null),[playing,setPlaying]=useState(false);
 useEffect(()=>{const element=ref.current;if(!element)return;let visible=false;const update=()=>setPlaying(visible&&document.visibilityState==='visible');const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;update();});observer.observe(element);document.addEventListener('visibilitychange',update);return()=>{observer.disconnect();document.removeEventListener('visibilitychange',update);};},[]);
 const Icon=kind==='photos'?Photo:kind==='day'?CalendarDays:Compass;
 return <span ref={ref} className={`scout-wait scout-wait-${kind}${playing?' playing':''}`} aria-hidden="true"><span className="scout-wait-trail"/><span className="scout-wait-paper scout-wait-paper-back"/><span className="scout-wait-paper"/><span className="scout-wait-face"><span className="scout-wait-symbol"><Icon size={29}/></span></span><span className="scout-wait-orbit"><span className="scout-wait-plane"><Plane size={19} fill="currentColor"/></span></span><span className="scout-wait-spark"><Sparkles size={19}/></span><span className="scout-wait-dot"/></span>;
}

// Finite CSS particles: no animation loop, canvas, or provider requests.
const burstParticles=Array.from({length:10},(_,i)=>{
 const angle=(i*36-90)*Math.PI/180,radius=i%2?49:39;
 return {'--burst-x':`${Math.cos(angle)*radius}px`,'--burst-y':`${Math.sin(angle)*radius}px`,'--burst-turn':`${i%2?150:-130}deg`,'--burst-delay':`${i%3*30}ms`,color:['#ff438d','#7560ff','#f6b91c','#13b9a0'][i%4]} as CSSProperties;
});
export function MomentBurst({kind='confetti'}:{kind?:'confetti'|'love'|'star'}){
 return <span className={`moment-burst moment-burst-${kind}`} aria-hidden="true">{burstParticles.map((style,i)=><span className="moment-particle" key={i} style={style}>{kind==='love'&&i%2===0?<Heart size={12} fill="currentColor"/>:kind==='star'?<Star size={12} fill="currentColor"/>:<i/>}</span>)}</span>;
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
    if(from){const x=from.left-to.left,y=from.top-to.top;if(Math.abs(x)+Math.abs(y)>1)running.current.push(el.animate([{transform:`translate(${x}px,${y}px)`},{transform:'translate(0,0)'}],{duration:430,easing:'cubic-bezier(.18,.85,.3,1)'}));}
    else running.current.push(el.animate([{opacity:.2,transform:'translateY(18px) scale(.94)'},{opacity:1,transform:'translateY(-3px) scale(1.015)',offset:.7},{opacity:1,transform:'translateY(0) scale(1)'}],{duration:520,easing:'cubic-bezier(.2,.75,.25,1)'}));
   }
  }
  signature.current=nextSignature;previous.current=next;
 });
 useEffect(()=>()=>running.current.forEach(animation=>animation.cancel()),[]);
 return <div ref={ref} className={className} id={id}>{children}</div>;
}
