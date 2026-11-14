import test from 'node:test';
import assert from 'node:assert/strict';
import {linkImport} from '../src/lib/link-import';
import type {IdeaDraft} from '../src/lib/types';
import type {LinkPreview} from '../src/lib/link-preview';

const existing:IdeaDraft={title:'Our museum visit',category:'activity',url:'https://example.org/museum',location:'Downtown',note:'Our own description',details:{duration:'2 hours'}};
const preview:LinkPreview={url:'https://example.org/museum',title:'Website museum title',description:'Website description',category:'stay',photo:{token:'test',preview:'data:image/webp;base64,test',source:'https://example.org/museum',title:'Museum'}};

test('link import cannot overwrite an existing idea or offer a no-op import',()=>{
 const result=linkImport(existing,preview,true);
 assert.deepEqual(result,{fields:{},photo:undefined,changed:false});
 assert.equal(existing.note,'Our own description');
});
test('a new URL idea can import basics and a photo without practical or booking claims',()=>{
 const draft={...existing,title:preview.url,url:'',note:'',category:'other' as const};
 const result=linkImport(draft,preview,false);
 assert.deepEqual(result.fields,{title:preview.title,url:preview.url,note:preview.description,category:'stay'});
 assert.equal(result.photo,preview.photo);
 assert.equal(result.changed,true);
 assert.equal('details' in result.fields,false);
 assert.equal('booked' in result.fields,false);
});
test('partially completed ideas only receive missing values and keep their selected photo',()=>{
 const result=linkImport({...existing,note:'  '},preview,true);
 assert.deepEqual(result.fields,{note:preview.description});
 assert.equal(result.photo,undefined);
 assert.equal(result.changed,true);
});
test('a new source does not replace a filled title and failed metadata has no false success',()=>{
 const result=linkImport({...existing,url:'https://example.org/new'},preview,true);
 assert.equal(result.changed,false);
 assert.equal(linkImport(existing,{url:existing.url,title:'',description:'',message:'Unavailable'},true).changed,false);
});
