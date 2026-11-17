import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {GoogleGenAI} from '@google/genai';
import {researchStays} from '../src/lib/stay-research';

const names=['Cedar Hotel Tokyo','Maple Hotel Tokyo','Pine Hotel Tokyo','Birch Hotel Tokyo','Elm Hotel Tokyo','Ash Hotel Tokyo','Oak Hotel Tokyo','Willow Hotel Tokyo'];
function harness({first=8,blocked=false,excluded=false,replacementFails=false}:{first?:number;blocked?:boolean;excluded?:boolean;replacementFails?:boolean}={}){
 const calls:string[]=[],fetched:string[]=[];let round=0;
 const properties=names.map((title,i)=>({title,location:'Tokyo',sourceIndices:[i*3,i*3+1,i*3+2]}));
 const sources=names.flatMap((title,i)=>['primary','alternate','extra'].map(kind=>({web:{title,uri:`https://example.com/${i}/${kind}`}})));
 const client={models:{generateContent:async(input:{contents:string;config:{responseSchema?:{required?:string[]}}})=>{
  calls.push(input.contents);
  if(input.contents.includes('VERIFIED PROPERTIES:'))return {text:JSON.stringify(Object.fromEntries(input.config.responseSchema!.required!.map(key=>[key,{reason:'A garden and pool. Available for $200 per night.',gaps:''}]))),usageMetadata:{}};
  if(input.contents.includes('PROPERTY SOURCE ASSIGNMENT:'))return {text:JSON.stringify({properties:round===1?properties.slice(0,first):properties.slice(first)}),usageMetadata:{}};
  round++;if(round>1&&replacementFails)throw new Error('Provider unavailable');
  return {text:'Eight distinct hotels near transit, backed by individual sources.',candidates:[{groundingMetadata:{groundingChunks:sources}}],usageMetadata:{}};
 }}} as unknown as GoogleGenAI;
 const run=()=>researchStays({client,model:'synthetic',prompt:'Find stays in Tokyo. Confirmed preferences: pool and walking.',system:'Use at most five candidates;',excluded:excluded?[{title:names[0],url:'https://example.com/0/alternate'}]:[],signal:new AbortController().signal,fetchPage:async url=>{
  fetched.push(url);if(blocked&&url.endsWith('primary'))throw new Error('HTTP403');
  const i=Number(new URL(url).pathname.split('/')[1]);
  return {url,type:'text/html',bytes:Buffer.from(`<title>${names[i]} - Official Website</title><main>${'A garden and pool beside a Tokyo station. '.repeat(4)}</main>`)};
 }});
 return {run,calls,fetched};
}

test('hotel shortlist checks distinct properties before alternatives and returns five verified options',async()=>{
 const h=harness({blocked:true}),result=await h.run();
 assert.equal(h.calls.length,3);assert.equal(result.candidates.length,5);
 assert.deepEqual(h.fetched.slice(0,8),names.map((_,i)=>`https://example.com/${i}/primary`));
 assert.ok(h.fetched.slice(8).every(url=>url.endsWith('alternate')));assert.equal(h.fetched.length,16);
 for(const c of result.candidates){assert.ok(c.url.endsWith('alternate'));assert.equal(c.reason,'A garden and pool.');assert.deepEqual(c.details,{});assert.match(c.gaps,/availability.*checking/);}
 assert.ok(h.calls.every(prompt=>prompt.includes('Confirmed preferences: pool and walking.')));
});

test('a sparse initial pool gets one replacement search and keeps its verified originals',async()=>{
 const h=harness({first:2}),result=await h.run();
 assert.equal(h.calls.length,5);assert.equal(result.candidates.length,5);
 assert.deepEqual(result.candidates.map(c=>c.title),names.slice(0,5));assert.match(h.calls[2],/REPLACEMENT SEARCH/);
 assert.equal(new Set(h.fetched).size,h.fetched.length);
});

test('More like this exclusions cannot reappear under another source URL',async()=>{
 const h=harness({excluded:true}),result=await h.run();
 assert.equal(result.candidates.length,5);assert.ok(result.candidates.every(c=>c.title!==names[0]));
 assert.ok(!h.fetched.some(url=>url.includes('/0/')));
});

test('replacement failure preserves verified options without an unbounded retry',async()=>{
 const h=harness({first:2,replacementFails:true}),result=await h.run();
 assert.equal(h.calls.length,4);assert.equal(result.candidates.length,2);assert.equal(result.usage.replacementUnavailable,true);
});

test('unrelated or blocked pages cannot fill the shortlist and fetches stay bounded',async()=>{
 let calls=0,fetches=0;
 const client={models:{generateContent:async({contents}:{contents:string})=>{
  calls++;
  if(contents.includes('PROPERTY SOURCE ASSIGNMENT:'))return {text:JSON.stringify({properties:names.map((title,i)=>({title,location:'Tokyo',sourceIndices:[i*3,i*3+1,i*3+2].map(n=>n+(calls>2?24:0))}))})};
  return {text:'Hotel discoveries',candidates:[{groundingMetadata:{groundingChunks:Array.from({length:24},(_,i)=>({web:{title:'Source',uri:`https://example.com/${calls}/${i}`}}))}}]};
 }}} as unknown as GoogleGenAI;
 const result=await researchStays({client,model:'synthetic',prompt:'Tokyo',system:'',excluded:[],signal:new AbortController().signal,fetchPage:async url=>{
  fetches++;return {url,type:'text/html',bytes:Buffer.from(`<title>Wrong Hotel Kyoto</title><main>${'An unrelated hotel in Kyoto. '.repeat(8)}</main>`)};
 }});
 assert.equal(result.candidates.length,0);assert.equal(calls,4);assert.equal(fetches,32);
});

test('cancellation stops lodging research rather than becoming a sparse success',async()=>{
 const controller=new AbortController();controller.abort();let fetches=0;
 const client={models:{generateContent:async()=>{controller.signal.throwIfAborted();throw new Error('Must not reach provider');}}} as unknown as GoogleGenAI;
 await assert.rejects(researchStays({client,model:'synthetic',prompt:'Tokyo',system:'',excluded:[],signal:controller.signal,fetchPage:async()=>{fetches++;throw new Error('Must not fetch');}}),{name:'AbortError'});
 assert.equal(fetches,0);
});

test('hotel source assignment retains cited passages with deduplicated global source indices',async()=>{
 const client={models:{generateContent:async(input:{contents:string;config:{responseSchema?:{required?:string[]}}})=>{
  if(input.contents.includes('VERIFIED PROPERTIES:'))return {text:JSON.stringify(Object.fromEntries(input.config.responseSchema!.required!.map(key=>[key,{reason:'A hotel near transit.',gaps:''}])))};
  if(input.contents.includes('PROPERTY SOURCE ASSIGNMENT:')){
   const passages=JSON.parse(input.contents.split('CITED PASSAGES:\n')[1]);
   assert.deepEqual(passages,[{text:'Cedar Hotel Tokyo has a garden.',sourceIndices:[0]},{text:'Maple Hotel Tokyo has a pool.',sourceIndices:[1]}]);
   return {text:JSON.stringify({properties:names.slice(0,5).map((title,i)=>({title,location:'Tokyo',sourceIndices:[i]}))})};
  }
  const chunks=names.slice(0,5).map((_,i)=>({web:{title:'example.com',uri:`https://example.com/${i}`}}));
  return {text:'Five named hotels',candidates:[
   {groundingMetadata:{groundingChunks:[chunks[0]],groundingSupports:[{segment:{text:'Cedar Hotel Tokyo has a garden.'},groundingChunkIndices:[0]}]}},
   {groundingMetadata:{groundingChunks:[chunks[0],{web:{uri:'http://127.0.0.1/private'}},...chunks.slice(1)],groundingSupports:[{segment:{text:'Maple Hotel Tokyo has a pool.'},groundingChunkIndices:[2,2,1,99]}]}}
  ]};
 }}} as unknown as GoogleGenAI;
 const result=await researchStays({client,model:'synthetic',prompt:'Tokyo',system:'',excluded:[],signal:new AbortController().signal,fetchPage:async url=>({url,type:'text/html',bytes:Buffer.from(`<title>${names[Number(new URL(url).pathname.slice(1))]}</title><main>${'A garden and pool beside a Tokyo station. '.repeat(4)}</main>`)})});
 assert.equal(result.candidates.length,5);assert.equal(result.sources.length,5);
});

test('a targeted property search recovers a blocked fourth option without weakening identity checks',async()=>{
 let calls=0,discovery=0;
 const client={models:{generateContent:async(input:{contents:string;config:{responseSchema?:{required?:string[]}}})=>{
  calls++;
  if(input.contents.includes('VERIFIED PROPERTIES:'))return {text:JSON.stringify(Object.fromEntries(input.config.responseSchema!.required!.map(key=>[key,{reason:'A hotel near transit.',gaps:''}])))};
  if(input.contents.startsWith('Find individual property pages'))return {candidates:[{groundingMetadata:{groundingChunks:[{web:{uri:'https://tourism.example.com/cedar',title:'Cedar Hotel Tokyo'}}]}}]};
  if(input.contents.includes('PROPERTY SOURCE ASSIGNMENT:'))return {text:JSON.stringify({properties:names.slice(0,4).map((title,i)=>({title,location:'Tokyo',sourceIndices:[i]}))})};
  discovery++;
  return {text:'Four hotels',candidates:[{groundingMetadata:{groundingChunks:discovery===1?names.slice(0,4).map((title,i)=>({web:{title,uri:`https://example.com/${i}`}})):[]}}]};
 }}} as unknown as GoogleGenAI;
 const result=await researchStays({client,model:'synthetic',prompt:'Tokyo',system:'',excluded:[],signal:new AbortController().signal,fetchPage:async url=>{
  if(url==='https://example.com/0')throw new Error('HTTP403');
  const title=url.includes('tourism.example.com')?names[0]:names[Number(new URL(url).pathname.slice(1))];
  return {url,type:'text/html',bytes:Buffer.from(`<title>${title}</title><main>${'A hotel near a Tokyo station. '.repeat(5)}</main>`)};
 }});
 assert.equal(calls,5);assert.equal(result.candidates.length,4);
 assert.equal(result.candidates[3].url,'https://tourism.example.com/cedar');assert.ok('propertyRecovery0' in result.usage);
});
