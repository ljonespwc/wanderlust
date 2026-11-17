import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkedTrains,trainImportRequest} from '../src/lib/train-import';
import {emptyTrain} from '../src/lib/bookings';

const outward={...emptyTrain(),operator:'JR Central',trainNumber:'Nozomi 225',origin:'Tokyo',destination:'Kyoto',departure:'2027-09-06T09:12',arrival:'2027-09-06T11:25',carriage:'6',seat:'8A',confirmation:'TEST123'};
test('train import keeps outward, return and overnight journeys separate',()=>{
 const returning={...outward,origin:'Kyoto',destination:'Tokyo',departure:'2027-09-09T23:10',arrival:'2027-09-10T06:30'};
 const result=checkedTrains({trains:[outward,returning]});
 assert.deepEqual(result,{trains:[outward,returning],message:''});
});
test('train import strips unrelated model fields and duplicate passenger journeys',()=>{
 const result=checkedTrains({trains:[{...outward,passenger:'Private name',email:'private@example.test',payment:'do not retain'},outward],message:'Do not pass through arbitrary model prose'});
 assert.deepEqual(result,{trains:[outward],message:''});
});
test('train import leaves missing or invalid dates editable and does not require a train number',()=>{
 const result=checkedTrains({trains:[{...outward,trainNumber:'',departure:'2027-02-30T09:12',arrival:'tomorrow'}]});
 assert.equal(result.trains[0].departure,'');assert.equal(result.trains[0].arrival,'');
 assert.equal(result.trains[0].trainNumber,'');assert.match(result.message,/missing/);
 assert.equal(outward.departure,'2027-09-06T09:12');
});
test('train import flags same-station and backwards-date results for correction',()=>{
 const result=checkedTrains({trains:[{...outward,destination:' tokyo ',arrival:'2027-09-05T12:00'}]});
 assert.equal(result.trains[0].destination,'');assert.equal(result.trains[0].arrival,'');assert.match(result.message,/missing/);
});
test('unrelated confirmations cannot become blank train drafts',()=>{
 const result=checkedTrains({trains:[emptyTrain()]});assert.deepEqual(result.trains,[]);assert.match(result.message,/couldn’t find/);
 assert.throws(()=>checkedTrains({trains:Array(9).fill(outward)}));
 assert.throws(()=>checkedTrains({trains:[{...outward,origin:'x'.repeat(121)}]}));
});
test('train confirmation requests are bounded and normalized',()=>{
 assert.throws(()=>trainImportRequest.parse({text:' '}));assert.throws(()=>trainImportRequest.parse({text:'x'.repeat(14001)}));
 assert.equal(trainImportRequest.parse({text:'  Synthetic train confirmation Tokyo to Kyoto  '}).text,'Synthetic train confirmation Tokyo to Kyoto');
});
