import {BedDouble,Plane,MapPin,ArrowRight,ChevronDown,HeartHandshake,Gift,Users} from 'lucide-react';
import {pagePhotos,featuredDayStop,type PublicTripPage as Page,type PageIdea} from '@/lib/trip-page-view';
import {TripPagePhoto} from './TripPagePhoto';
import {categoryStyle} from './category-style';
import {DayCategorySummary} from './DayCategorySummary';
import {daySummary} from '@/lib/day-summary';
import styles from './TripPage.module.css';

function date(value:string){
 return new Intl.DateTimeFormat('en-CA',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
}
function flightTime(value:string){return value?`${date(value.slice(0,10))} · ${value.slice(11,16)}`:'';}
function dayDate(value:string,weekday=false){
 return new Intl.DateTimeFormat('en-US',{...(weekday?{weekday:'long' as const}:{month:'long' as const,day:'numeric' as const}),timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
}

export function PublicTripPage({page,mediaBase='/api/media',preview=false,signupEnabled=false}:{page:Page;mediaBase?:string;preview?:boolean;signupEnabled?:boolean}){
 const Root=preview?'div':'main';
 const image=(id:string,full=false)=>`${mediaBase}/${id}${full?'?full=1':''}`;
 const credits=[...new Map(pagePhotos(page).filter(p=>p.credit||p.source||p.license).map(p=>[p.id,p])).values()];
 const flights=page.days.flatMap(d=>d.ideas.filter(i=>i.flight));
 // Summaries use the already-filtered share data, including visible travel.
 const days=page.days.map(d=>({...d,summary:daySummary(d.ideas),ideas:d.ideas.filter(i=>!i.flight)}));
 function stop(idea:PageIdea){
  const {label,Icon}=categoryStyle[idea.category];
  return <article key={idea.id} className={styles.stop} data-category={idea.category}>
   {idea.photo?<div className={styles.photo}><TripPagePhoto src={image(idea.photo.id)} fallback={`/art/categories/${idea.category}.webp`} alt={idea.title}/></div>:null}
   <div className={styles.stopCopy}>
    <span className={styles.category}><Icon size={16}/>{label}</span>
    <h3>{idea.title}</h3>
    {idea.train?<><span className={styles.flightNumber}>{idea.train.number}</span><dl className={styles.flightTimes}><div><dt>Departs</dt><dd>{flightTime(idea.train.departure)||'Time to come'}</dd></div><div><dt>Arrives</dt><dd>{flightTime(idea.train.arrival)||'Time to come'}</dd></div></dl></>:null}
    {idea.caption?<p className={styles.caption}>{idea.caption}</p>:null}
    {idea.location?<p className={styles.location}><MapPin size={15}/>{idea.location}</p>:null}
    {idea.dates?<p className={styles.location}>{idea.dates}</p>:null}
    {idea.facts.length?<p className={styles.location}>{idea.facts.join(' · ')}</p>:null}
   </div>
  </article>;
 }
 return <Root className={`${styles.page}${preview?' '+styles.preview:''}`}><div className={styles.content}>
  <header className={styles.brand}><a href="/?home=1" aria-label="About Wanderlust"><img src="/brand/ribbon-w-logo.webp" width={960} height={148} alt="Wanderlust"/></a></header>
  <section className={styles.hero}>
   {page.cover?<div className={styles.heroPhoto}><TripPagePhoto src={image(page.cover.id,true)} fallback="/art/travel-cluster.png" alt={page.destination||page.title} eager/></div>:null}
   <div className={styles.heroHeading}><h1>{page.title}</h1></div>
   <div className={styles.tripFacts}>{page.dates?<p>{page.dates}</p>:null}{page.destination?<p>{page.destination}</p>:null}{page.sharedBy?<p className={styles.sharedBy}>Shared by {page.sharedBy}</p>:null}</div>
   {page.intro?<p className={styles.intro}>{page.intro}</p>:null}
  </section>
  {flights.length?<details className={`${styles.stays} ${styles.logistics}`} aria-label="Flights"><summary><Plane size={20}/><span>Getting there & back</span><ChevronDown size={18}/></summary><div>{flights.map(idea=><article className={styles.flight} key={idea.id}>
   <div><span className={styles.route}>{idea.flight!.origin||'Departure'}<ArrowRight size={19}/>{idea.flight!.destination||'Arrival'}</span><span className={styles.flightNumber}>{idea.flight!.number||idea.title}</span></div>
   {idea.flight!.departure||idea.flight!.arrival?<dl className={styles.flightTimes}><div><dt>Departs</dt><dd>{flightTime(idea.flight!.departure)||'Time to come'}</dd></div><div><dt>Arrives</dt><dd>{flightTime(idea.flight!.arrival)||'Time to come'}</dd></div></dl>:null}
   {idea.caption?<p className={styles.caption}>{idea.caption}</p>:null}
  </article>)}</div></details>:null}
  {page.stays.length?<details className={styles.stays}><summary><BedDouble size={20}/><span>Places to stay</span><ChevronDown size={18}/></summary><div>{page.stays.map(stop)}</div></details>:null}
  <div className={styles.days}>{days.map(day=>{
   const {featured,moreStops}=featuredDayStop(day.ideas);
   const travelLabel=(['flight','train'] as const).flatMap(category=>{const count=day.summary.counts[category];return count?[`${count} ${category}${count===1?'':'s'}`]:[];}).join(' · ');
   const title=day.title||featured?.title|| (day.summary.travel?'Travel day':'');
   const Container=day.ideas.length?'details':'section',Heading=day.ideas.length?'summary':'header';
   return <Container key={day.number} className={styles.day}>
   <Heading className={styles.dayHeading}>
    {day.date?<time className={styles.dayDate} dateTime={day.date}><span>{dayDate(day.date,true)}</span><strong>{dayDate(day.date)}</strong></time>:null}
    {featured?.photo?<TripPagePhoto className={styles.featuredPhoto} src={image(featured.photo.id)} alt=""/>:null}
    <div className={styles.dayCopy}>
     {title?<h2 title={title}>{title}</h2>:null}
     {day.title&&featured&&day.title!==featured.title?<p className={styles.featuredName} title={featured.title}>{featured.title}</p>:null}
     {moreStops?<p className={styles.moreStops}>+{moreStops} more {moreStops===1?'stop':'stops'}</p>:null}
     {!featured&&travelLabel?<p className={styles.travelLabel}>{travelLabel}</p>:null}
     {!featured&&!travelLabel?<p className={styles.noPlans}>No plans shared</p>:null}
     <DayCategorySummary summary={day.summary}/>
    </div>
    {day.ideas.length?<ChevronDown size={19} className={styles.chevron}/>:null}
   </Heading>
   {day.ideas.length?<div className={styles.stops}>{day.ideas.map(stop)}</div>:null}
  </Container>;})}</div>
  {!days.length&&!page.stays.length&&!flights.length?<p className={styles.empty}>A little room for plans.</p>:null}
  <footer className={styles.footer}>
   <div className={styles.footerBrand}><img src="/brand/ribbon-w-logo.webp" width={960} height={148} alt="Wanderlust"/></div>
   <h2>Something to look forward to.<span>Together.</span></h2>
   <p className={styles.footerIntro}>Bring your people and your ideas into one plan.</p>
   <ul className={styles.planningExamples}>
    <li><HeartHandshake size={36} strokeWidth={1.6} aria-hidden="true"/><h3>With your partner</h3><p>A getaway that feels like both of you.</p></li>
    <li><Gift size={36} strokeWidth={1.6} aria-hidden="true"/><h3>For your parents</h3><p>Build a trip around what they love.</p></li>
    <li><Users size={36} strokeWidth={1.6} aria-hidden="true"/><h3>With friends</h3><p>Give the group chat a plan.</p></li>
   </ul>
   <p className={styles.footerPossibilities}>A family reunion. A birthday weekend away. Your people, your kind of trip.</p>
   <div className={styles.footerAction}>
    {signupEnabled?<a href="/app?new=trip" className={styles.signup} target={preview?'_blank':undefined} rel={preview?'noopener noreferrer':undefined}>Start your own trip<ArrowRight size={20} aria-hidden="true"/></a>:<button type="button" className={styles.signup} disabled title="Public signup is coming soon.">Start your own trip<ArrowRight size={20} aria-hidden="true"/></button>}
    <p>Invite people when you’re ready.</p>
   </div>
  </footer>
  {credits.length?<details className={styles.credits}><summary>Photo credits</summary><ul>{credits.map(p=><li key={p.id}>{p.credit||'Photo'}{p.source?<a href={p.source} target="_blank" rel="noreferrer noopener">{new URL(p.source).hostname.replace(/^www\./,'')}</a>:null}{p.license?<a href={p.license} target="_blank" rel="noreferrer noopener">License</a>:null}</li>)}</ul></details>:null}
 </div></Root>;
}
