import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authReturn,hasAppDestination,searchString,signInUrl} from '../src/lib/auth-return';
import {tripUrl} from '../src/lib/journeys';
import {pushPayload} from '../src/lib/push-content';

test('new trip and nested bookmark intent survive email return validation',()=>{
 for(const destination of ['/app?new=trip','/app?trip=portugal&view=plan&day=day-1&idea=idea-2#comments','/join#token=one-use'])assert.equal(authReturn(destination),destination);
 assert.equal(authReturn('/?trip=old&view=favourites&show=must#idea'),'/app?trip=old&view=favourites&show=must#idea');
 assert.equal(new URL(signInUrl('/app?new=trip'),'https://test.invalid').searchParams.get('next'),'/app?new=trip');
 assert.equal(tripUrl('trip with spaces','plan',{day:'day/1'}),'/app?trip=trip+with+spaces&view=plan&day=day%2F1');
 assert.equal(JSON.parse(pushPayload([],'','test','owner')).url,'/app?updates=1');
});
test('auth destinations cannot escape the supported entry routes',()=>{
 for(const value of [undefined,'https://evil.test','//evil.test','/\\evil.test','/app\n/evil','/app/../api/data','/api/auth/sign-out','/contact','/%2f%2fevil.test','/app?'+ 'x'.repeat(4000)])assert.equal(authReturn(value),'/app');
 assert.equal(authReturn('/?home=1'),'/app');
});
test('marketing attribution stays on the homepage while old app state moves intact',()=>{
 assert.equal(hasAppDestination(new URLSearchParams('utm_source=mail&campaign=launch')),false);
 assert.equal(hasAppDestination(new URLSearchParams('home=1')),false);
 for(const value of ['trip=t&view=ideas','updates=1','preferences=travel','new=trip'])assert.equal(hasAppDestination(new URLSearchParams(value)),true);
 const query=searchString({trip:'t',view:'plan',tag:['a','b'],empty:undefined});assert.equal(query,'trip=t&view=plan&tag=a&tag=b');
});
