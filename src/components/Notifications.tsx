'use client';
import { useEffect,useState } from 'react';
import { Bell,BellOff,Check } from 'lucide-react';
import { ActionForm,field,request,type Act } from './shared';
import type { AppState } from '@/lib/types';
export function messageWorker(worker:ServiceWorker|null,message:unknown){
 return new Promise<void>((resolve,reject)=>{
  if(!worker){resolve();return;}
  const channel=new MessageChannel();
  const clean=()=>{clearTimeout(timer);channel.port1.onmessage=null;channel.port1.close();channel.port2.close();};
  const finish=()=>{clean();resolve();};
  const timer=setTimeout(finish,2000);
  channel.port1.onmessage=finish;
  try{worker.postMessage(message,[channel.port2]);}catch(error){clean();reject(error);}
 });
}
export async function clearDeviceOwner(){if(!('serviceWorker' in navigator))return;const r=await navigator.serviceWorker.getRegistration();if(r)await messageWorker(r.active,{type:'clear-owner'});}
export function NotificationSettings({state,act}:{state:AppState;act:Act}){
 const [status,setStatus]=useState('Checking this device…'),[ready,setReady]=useState(false),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[key,setKey]=useState<string|null>(null);
 const [registration,setRegistration]=useState<ServiceWorkerRegistration|null>(null),[sub,setSub]=useState<PushSubscription|null>(null);
 const p=state.companion.preferences;
 const [categories,setCategories]=useState(p.categories);
 useEffect(()=>{
  let current=true;
  async function inspect(){
   const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
   const standalone=window.matchMedia('(display-mode: standalone)').matches||Boolean((navigator as Navigator&{standalone?:boolean}).standalone);
   if(ios&&!standalone){setStatus('Add Wanderlust to your Home Screen, then open it there.');return}
   if(!window.isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){setStatus('Notifications aren’t available in this browser. What’s new still works here.');return}
   const config=await request('/api/notifications');if(!config.publicKey){setStatus('Device notifications aren’t configured yet.');return}
   const r=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});await navigator.serviceWorker.ready;
   const subscription=await r.pushManager.getSubscription();const server=subscription?await request('/api/notifications',{action:'status',endpoint:subscription.endpoint}):null;
   if(!current)return;
   setKey(config.publicKey);setRegistration(r);setSub(subscription);setEnabled(Boolean(server?.enabled));setReady(true);
   setStatus(Notification.permission==='denied'?'Blocked in browser settings':server?.enabled?'On for this device':'Off for this device');
   if(server?.enabled)await messageWorker(r.active,{type:'owner',id:state.user.id});
  }
  void inspect().catch(e=>{if(current){setStatus('Couldn’t check this device.');setError(e.message)}});return()=>{current=false};
 },[state.user.id]);
 async function toggle(){
  setBusy(true);setError('');setNotice('');
  try{
   if(enabled&&sub){await request('/api/notifications',{action:'unsubscribe',endpoint:sub.endpoint});setEnabled(false);setStatus('Off for this device');await messageWorker(registration?.active||null,{type:'clear-owner'});await sub.unsubscribe();setSub(null);return}
   // This is the direct click handler, before any network work or subscription request.
   const permission=await Notification.requestPermission();
   if(permission!=='granted'){setStatus(permission==='denied'?'Blocked in browser settings':'Off for this device');await act('guide',{notificationsAsked:true});return}
   if(!registration||!key)throw new Error('Try opening notification settings again.');
   const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/'));const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
   const subscription=sub||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
   await messageWorker(registration.active,{type:'owner',id:state.user.id});
   await request('/api/notifications',{action:'subscribe',subscription:subscription.toJSON()});setSub(subscription);setEnabled(true);setStatus('On for this device');await act('guide',{notificationsAsked:true});
  }catch(e){setError(e instanceof Error?e.message:'That didn’t connect. Please try again.')}finally{setBusy(false)}
 }
 async function test(){if(!sub)return;setBusy(true);setError('');try{await request('/api/notifications',{action:'test',endpoint:sub.endpoint});setNotice('Test requested. Watch for a Wanderlust notification.')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const labels:Record<string,string>={ideas:'New ideas',comments:'Thoughts from each other',priorities:'Priorities & shared loves',plan:'Changes to the plan',reactions:'Every reaction',edits:'Idea edits & photos',scout:'My Scout results'};
 return <div className="notification-settings"><div className="device-setting"><span className="setting-art">{enabled?<Bell size={29}/>:<BellOff size={29}/>}</span><div><h3>This device</h3><p role="status">{status}</p></div></div>
 {ready?<div className="device-actions"><button className="primary" disabled={busy||(!enabled&&typeof Notification!=='undefined'&&Notification.permission==='denied')} onClick={()=>void toggle()}>{busy?'One moment…':enabled?'Turn off':'Turn on notifications'}</button>{enabled?<button className="text-button" disabled={busy} onClick={()=>void test()}>Send a test</button>:null}</div>:null}
 {error?<p className="form-error" role="alert">{error}</p>:null}{notice?<p className="setting-confirmation" role="status"><Check size={18}/>{notice}</p>:null}
 <details className="notification-options"><summary>Choose your notifications</summary><ActionForm label="Save preferences" onSubmit={async f=>{await act('preferences',{timezone:field(f,'timezone'),quietStart:field(f,'quietStart'),quietEnd:field(f,'quietEnd'),categories,mutedTrips:state.trip?(f.get('mute')?[...new Set([...p.mutedTrips,state.trip.id])]:p.mutedTrips.filter(id=>id!==state.trip!.id)):p.mutedTrips});setNotice('Preferences saved.');}}>
 <fieldset><legend>Notify me about</legend>{Object.entries(labels).map(([value,label])=><label className="check-label" key={value}><input type="checkbox" checked={categories.includes(value)} onChange={e=>setCategories(values=>e.target.checked?[...values,value]:values.filter(v=>v!==value))}/>{label}</label>)}</fieldset>
 <fieldset><legend>Quiet hours</legend><div className="form-row"><label>From<input type="time" name="quietStart" defaultValue={p.quietStart} required/></label><label>Until<input type="time" name="quietEnd" defaultValue={p.quietEnd} required/></label></div><label>Time zone<input name="timezone" defaultValue={p.timezone} list="notification-timezones" required/></label><datalist id="notification-timezones">{['America/Vancouver','America/Toronto','Europe/Lisbon','Europe/London','UTC'].map(t=><option key={t} value={t}/>)}</datalist><p className="field-help">Use the same start and end time for no quiet hours.</p></fieldset>
 {state.trip?<label className="check-label"><input name="mute" type="checkbox" defaultChecked={p.mutedTrips.includes(state.trip.id)}/>Mute this trip’s device alerts</label>:null}
 </ActionForm></details></div>;
}
