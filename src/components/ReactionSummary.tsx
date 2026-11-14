'use client';
import {Heart,ThumbsUp,X} from 'lucide-react';
import type {Idea,Person} from '@/lib/types';
import {Avatar} from './shared';
import styles from './ReactionSummary.module.css';
const responses={love:{label:'Love',Icon:Heart},interested:{label:'Interested',Icon:ThumbsUp},pass:{label:'Pass',Icon:X}};
export function ReactionSummary({idea,people}:{idea:Idea;people:Person[]}){
 const members=people.flatMap(person=>{
  const response=idea.reactions.find(r=>r.user_id===person.id)?.response;
  return response?[{person,response}]:[];
 });
 if(!members.length)return null;
 return <div className={styles.responses} role="group" aria-label={`Responses to ${idea.title}`}>
  {members.map(({person,response})=>{const {Icon,label}=responses[response];const description=`${person.name}: ${label}`;return <span className={styles.person} key={person.id} role="img" aria-label={description} title={description}><Avatar person={person}/><span className={`${styles.badge} ${styles[response]}`} aria-hidden="true"><Icon size={11} fill={response==='love'?'currentColor':'none'}/></span></span>;})}
 </div>;
}
