import {test} from 'node:test';
import assert from 'node:assert/strict';
import {galleryImages,boundedMap,collectPhotoChoices} from '../src/lib/photo-gallery';

test('photo galleries include lazy, responsive and full-size photos with context, excluding page chrome',()=>{
 const photos=galleryImages(`<meta property="og:image" content="/cover.jpg">
  <header><img src="/header.jpg"></header><nav><img src="/menu.jpg"></nav>
  <main><figure><picture><source srcset="/view-small.jpg 400w, /view-large.jpg 1600w"><img src="/placeholder.gif" alt="Palm Springs mountains"></picture><figcaption>From downtown</figcaption></figure>
  <img data-src="/pool.jpg" src="/blank.gif"><img data-srcset="/room.jpg?w=300 300w, /room.jpg?w=1400 1400w">
  <img src="/room.jpg?w=600"><a href="/gallery/full.jpg"><img src="/thumb.jpg"></a>
  <img src="/logo.png"><img src="/tiny.jpg" width="24" height="24"><img src="http://127.0.0.1/private.jpg"><img src="data:image/jpeg;base64,x"></main>
  <footer><img src="/footer.jpg"></footer>`, 'https://example.com/place');
 assert.deepEqual(photos.map(p=>p.url),['https://example.com/cover.jpg','https://example.com/view-large.jpg','https://example.com/pool.jpg','https://example.com/room.jpg?w=1400','https://example.com/gallery/full.jpg']);
 assert.match(photos[1].evidence,/Palm Springs mountains — From downtown/);
});
test('gallery extraction works without a main element and keeps distinct signed image URLs',()=>{
 const photos=galleryImages('<body><img src="/photo?id=1"><img src="/photo?id=2"><aside><img src="/ad.jpg"></aside></body>','https://example.com');
 assert.equal(photos.length,2);
});
test('photo fetching limits concurrency and tolerates individual source failures',async()=>{
 let active=0,peak=0;
 const values=await boundedMap([1,2,3,4,5],2,async n=>{active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,5));active--;if(n===2)throw new Error('Source unavailable');return n;});
 assert.equal(peak,2);assert.deepEqual(values,[1,3,4,5]);
});
const photo=(digest:string)=>({digest});
test('sparse photo choices trigger one more search, deduplicate, and keep verified choices',async()=>{
 const rounds:number[]=[],pools:string[][]=[];
 const choices=await collectPhotoChoices({signal:new AbortController().signal,gather:async round=>{rounds.push(round);return round?[photo('a'),photo('b'),photo('c')]:[photo('a'),photo('bad')];},rank:async images=>{pools.push(images.map(i=>i.digest));return images.filter(i=>i.digest!=='bad');}});
 assert.deepEqual(rounds,[0,1]);assert.deepEqual(pools,[['a','bad'],['a','b','c']]);assert.deepEqual(choices.map(p=>p.digest),['a','b','c']);
});
test('three good choices finish without an extra search',async()=>{
 let calls=0;const choices=await collectPhotoChoices({signal:new AbortController().signal,gather:async()=>{calls++;return ['a','b','c'].map(photo);},rank:async images=>images});
 assert.equal(calls,1);assert.equal(choices.length,3);
});
test('a failed follow-up preserves usable photos; a first-pass failure remains visible',async()=>{
 const choices=await collectPhotoChoices({signal:new AbortController().signal,gather:async round=>{if(round)throw new Error('Provider timeout');return [photo('a')];},rank:async images=>images});
 assert.deepEqual(choices,[photo('a')]);
 await assert.rejects(()=>collectPhotoChoices({signal:new AbortController().signal,gather:async()=>{throw new Error('Offline');},rank:async images=>images}),/Offline/);
});
test('empty first results can recover and cancellation stops additional searches',async()=>{
 let calls=0;const choices=await collectPhotoChoices({signal:new AbortController().signal,gather:async round=>{calls++;return round?[photo('a')]:[];},rank:async images=>images});assert.equal(calls,2);assert.equal(choices.length,1);
 const controller=new AbortController();calls=0;
 const partial=await collectPhotoChoices({signal:controller.signal,gather:async()=>{calls++;return [photo('a')];},rank:async images=>{controller.abort();return images;}});
 assert.equal(calls,1);assert.equal(partial.length,1);
});
test('ranking has a bounded candidate pool and at most five returned choices',async()=>{
 let count=0;const choices=await collectPhotoChoices({signal:new AbortController().signal,gather:async()=>Array.from({length:40},(_,i)=>photo(String(i))),rank:async images=>{count=images.length;return images;}});
 assert.equal(count,24);assert.equal(choices.length,5);
});
