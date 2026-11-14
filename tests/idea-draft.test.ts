import test from 'node:test';
import assert from 'node:assert/strict';
import {ideaFormDraft,recoverIdeaDraft,unchangedIdeaDraft,type FormDraft} from '../src/lib/idea-draft';
import type {Idea} from '../src/lib/types';

const original:Idea={id:'museum',trip_id:'trip',title:'Museum',category:'activity',url:'',location:'Downtown',note:'An afternoon visit',details:{duration:'2 hours',amount_minor:1250,currency_digits:2},sources:[],contributor_id:'person',origin:'human',enriched:0,booked:0,revision:1,media:[],reactions:[]};
const latest:Idea={...original,revision:2,enriched:1,details:{...original.details,duration:'3 hours',access:'Step-free entrance'}};

test('opening an unchanged old draft uses the latest saved Scout details',()=>{
 const recovered=recoverIdeaDraft(latest,original,ideaFormDraft(original));
 assert.equal(recovered.idea,latest);
 assert.equal(recovered.form.details.duration,'3 hours');
 assert.equal(recovered.form.details.access,'Step-free entrance');
 assert.equal(recovered.form.details.price,'12.5');
 assert.equal(original.details.price,undefined);
});

test('real unsaved edits keep their original revision for the server conflict check',()=>{
 const draft={...ideaFormDraft(original),note:'Our unfinished note'};
 const recovered=recoverIdeaDraft(latest,original,draft);
 assert.equal(recovered.idea?.revision,1);
 assert.equal(recovered.form,draft);
 assert.equal(recovered.form.note,'Our unfinished note');
 assert.equal(recovered.form.details.duration,'2 hours');
});

test('cost, booking, and practical edits remain recoverable, including a removed field',()=>{
 const changes:Partial<FormDraft>[]=[{booked:true},{details:{duration:'2 hours'}},{details:{...ideaFormDraft(original).details,price:'0'}},{details:{...ideaFormDraft(original).details,duration:''}}];
 for(const change of changes){
  assert.equal(unchangedIdeaDraft({...ideaFormDraft(original),...change},original),false);
 }
 assert.equal(unchangedIdeaDraft({...ideaFormDraft(original),details:{currency_digits:2,price:'12.5',duration:'2 hours',amount_minor:1250}},original),true);
});

test('an unfinished photo save or Scout capture cannot be mistaken for an untouched form',()=>{
 for(const change of [{saved:{id:original.id,revision:2}},{jobId:'job'},{candidateId:'candidate'}]){
  const draft={...ideaFormDraft(original),...change};
  assert.equal(recoverIdeaDraft(latest,original,draft).form,draft);
 }
 const capture={...ideaFormDraft(),title:'New place',jobId:'job'};
 assert.equal(recoverIdeaDraft(undefined,undefined,capture).form,capture);
 assert.equal(unchangedIdeaDraft(capture),false);
});

test('a draft from another idea cannot replace the current idea',()=>{
 const other={...original,id:'another',title:'Another place'};
 assert.deepEqual(recoverIdeaDraft(other,original,{...ideaFormDraft(original),note:'Unfinished'}),{idea:other,form:ideaFormDraft(other)});
});
