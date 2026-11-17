import {categories,isTransportCategory} from '@/lib/types';
import type {DaySummary} from '@/lib/day-summary';
import {categoryStyle} from './category-style';
import styles from './DayCategorySummary.module.css';

export function DayCategorySummary({summary}:{summary:DaySummary}){
 if(!summary.stops&&!summary.travel)return null;
 return <span className={styles.list} data-day-categories>{categories.map(category=>{
  const count=summary.counts[category];
  if(!count)return null;
  const {Icon,label}=categoryStyle[category];
  const description=isTransportCategory(category)
   ?`${count} ${label.toLowerCase()}${count===1?'':'s'}`
   :`${count} ${label.toLowerCase()} ${count===1?'stop':'stops'}`;
  return <span key={category} className={`${styles.badge} category-${category}`} role="img" aria-label={description} title={description}>
   <span className={styles.circle}><Icon size={14} aria-hidden="true"/></span>
   {count>1?<span aria-hidden="true">({count})</span>:null}
  </span>;
 })}</span>;
}
