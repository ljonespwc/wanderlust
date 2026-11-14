'use client';
import {useEffect,useState} from 'react';
import {Link as LinkIcon,Check} from 'lucide-react';
import type {LinkPreview as Preview} from '@/lib/link-preview';
export function LinkPreview({url,tripId,canUse,onUse}:{url:string;tripId:string;canUse:(preview:Preview)=>boolean;onUse:(preview:Preview)=>boolean}){
 const [result,setResult]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[used,setUsed]=useState(false);
 useEffect(()=>{
  setResult(null);setUsed(false);setBusy(false);if(!/^https?:\/\//i.test(url))return;
  try{new URL(url);}catch{return;}
  const abort=new AbortController();
  const timer=setTimeout(async()=>{
   setBusy(true);
   try{const r=await fetch('/api/link-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,tripId}),signal:abort.signal});const data=await r.json();if(!r.ok)throw new Error(data.error);if(!abort.signal.aborted)setResult(data);}
   catch(e){if(!abort.signal.aborted)setResult({url,title:'',description:'',message:e instanceof Error?e.message:'No preview here. You can still save the link.'});}
   finally{if(!abort.signal.aborted)setBusy(false);}
  },650);
  return()=>{clearTimeout(timer);abort.abort();};
 },[url,tripId]);
 if(busy)return <p className="link-preview-status" role="status"><LinkIcon size={17}/>Getting a preview…</p>;
 if(!result||result.url!==url)return null;
 if(used)return <p className="link-preview-status link-import-done" role="status"><Check size={17}/>Details filled from link</p>;
 if(result.message&&!result.title&&!result.photo)return <p className="link-preview-status" role="status">{result.message}</p>;
 if(!canUse(result))return null;
 return <section className="link-preview" aria-label="Link preview">
  {result.photo?<img src={result.photo.preview} alt={result.photo.title}/>:<span className="link-preview-icon"><LinkIcon size={27}/></span>}
  <div><strong>{result.title||'Your link'}</strong>{result.description?<p>{result.description}</p>:null}<button type="button" className="text-button" onClick={()=>{if(onUse(result))setUsed(true);}}>Fill from link</button></div>
 </section>;
}
