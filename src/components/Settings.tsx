'use client';
import { useRef,useState } from 'react';
import { Bell,Compass,Camera,ChevronRight,CircleHelp,LoaderCircle,LogOut } from 'lucide-react';
import { Avatar } from './shared';
import type { Person } from '@/lib/types';

export function Settings({person,onSaved,onOpen,onGuide,onSignOut}:{person:Person;onSaved:()=>Promise<void>;onOpen:(panel:'notifications'|'travel')=>void;onGuide:()=>void;onSignOut:()=>Promise<void>}){
  const input=useRef<HTMLInputElement>(null),dragDepth=useRef(0);
  const [dragging,setDragging]=useState(false),[busy,setBusy]=useState(false),[leaving,setLeaving]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('');
  const disabled=busy||leaving;
  async function changePhoto(file?:File){
    if(disabled)return;
    setError('');setStatus('');
    if(file&&file.size>12_000_000){setError('Choose a photo smaller than 12 MB.');return;}
    setBusy(true);
    try{
      const body=new FormData();if(file)body.append('file',file);
      const response=await fetch('/api/avatar',{method:file?'POST':'DELETE',body:file?body:undefined});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'That photo didn’t save. Try again.');
      await onSaved();setStatus(file?'Photo updated.':'Your initial is back.');
    }catch(e){setError(e instanceof Error?e.message:'That photo didn’t save. Try again.');}
    finally{setBusy(false);if(input.current)input.current.value='';}
  }
  async function leave(){
    setError('');setLeaving(true);
    try{await onSignOut();}catch(e){setError(e instanceof Error?e.message:'Couldn’t sign out. Try again.');}finally{setLeaving(false);}
  }
  return <div className="personal-settings">
    <div className={`profile-upload ${dragging?'dragging':''} ${busy?'busy':''}`} aria-busy={busy}
      onDragEnter={e=>{e.preventDefault();dragDepth.current++;if(!disabled)setDragging(true);}}
      onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect=disabled?'none':'copy';}}
      onDragLeave={e=>{e.preventDefault();if(--dragDepth.current<=0){dragDepth.current=0;setDragging(false);}}}
      onDrop={e=>{e.preventDefault();dragDepth.current=0;setDragging(false);if(disabled)return;const file=e.dataTransfer.files[0];if(file)void changePhoto(file);else setError('Drop an image file from your Mac, or choose a photo.');}}>
      <button className="avatar-picker" type="button" disabled={disabled} onClick={()=>input.current?.click()} aria-label={person.image?'Change your photo':'Choose your photo'}>
        <Avatar person={person}/><span className="avatar-camera">{busy?<LoaderCircle size={20} className="spin"/>:<Camera size={20}/>}</span>
      </button>
      <div className="profile-upload-copy"><h3>{person.name}</h3><button className="text-button" disabled={disabled} onClick={()=>input.current?.click()}>{busy?'Saving photo…':person.image?'Change photo':'Choose a photo'}</button><p>{dragging?'Drop it here.':'Or drop one here.'}</p></div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/gif" className="sr-only" aria-label="Avatar photo" tabIndex={-1} disabled={disabled} onChange={e=>{const file=e.target.files?.[0];if(file)void changePhoto(file);}}/>
    </div>
    {person.image?<button className="text-button remove-avatar" disabled={disabled} onClick={()=>void changePhoto()}>Use my initial instead</button>:null}
    {error?<p className="form-error" role="alert">{error}</p>:null}<span className="sr-only" role="status">{status}</span>
    <div className="settings-links"><button onClick={()=>onOpen('travel')}><span className="settings-link-art travel"><Compass size={24}/></span><span>Travel style</span><ChevronRight size={20}/></button>
      <button onClick={()=>onOpen('notifications')}><span className="settings-link-art"><Bell size={24}/></span><span>Notifications</span><ChevronRight size={20}/></button>
      <button onClick={onGuide}><span className="settings-link-art guide"><CircleHelp size={24}/></span><span>Show me around</span><ChevronRight size={20}/></button>
    </div>
    <button className="text-button settings-signout" disabled={disabled} onClick={()=>void leave()}><LogOut size={19}/>{leaving?'Signing out…':'Sign out'}</button>
  </div>;
}
