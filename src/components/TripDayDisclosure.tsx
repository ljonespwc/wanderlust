'use client';
import {useEffect,useRef,type MouseEvent,type ReactNode} from 'react';
import styles from './TripPage.module.css';

// Keep native details semantics and a no-JavaScript fallback. Only the height
// transition is enhanced, shared by the recipient page and owner's preview.
export function TripDayDisclosure({heading,children}:{heading:ReactNode;children?:ReactNode}){
 const animation=useRef<Animation|null>(null),targetOpen=useRef(false);
 useEffect(()=>()=>{animation.current?.cancel();},[]);
 function toggle(event:MouseEvent<HTMLElement>){
  event.preventDefault();
  const summary=event.currentTarget,row=summary.parentElement as HTMLDetailsElement,body=row.lastElementChild as HTMLElement;
  const open=animation.current?!targetOpen.current:!row.open;
  const from=row.getBoundingClientRect().height;
  animation.current?.cancel();animation.current=null;targetOpen.current=open;
  row.open=true;row.style.height='';
  const to=open?row.getBoundingClientRect().height:summary.getBoundingClientRect().height;
  summary.setAttribute('aria-expanded',String(open));body.inert=!open;
  row.toggleAttribute('data-collapsing',!open);
  function finish(){
   row.open=open;row.style.height='';body.inert=false;
   summary.removeAttribute('aria-expanded');row.removeAttribute('data-collapsing');
  }
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||!row.animate){finish();return;}
  const motion=row.animate([{height:`${from}px`},{height:`${to}px`}],{duration:340,easing:'cubic-bezier(.25,.8,.25,1)'});
  animation.current=motion;
  motion.onfinish=()=>{if(animation.current===motion){animation.current=null;finish();}};
 }
 if(!children)return <section className={styles.day}><header className={styles.dayHeading}>{heading}</header></section>;
 return <details className={styles.day} onToggle={event=>{if(!animation.current)targetOpen.current=event.currentTarget.open;}}>
  <summary className={styles.dayHeading} onClick={toggle}>{heading}</summary>
  <div className={styles.stops}>{children}</div>
 </details>;
}
