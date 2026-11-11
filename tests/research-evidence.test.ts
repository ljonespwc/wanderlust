import {test} from 'node:test';
import assert from 'node:assert/strict';
import {researchPage} from '../src/lib/research-evidence';
const page=(html:string,type='text/html')=>({bytes:Buffer.from(html),type,url:'https://shop.example/contact'});

test('shop evidence keeps footer hours and contact details but removes form and script noise',()=>{
 const result=researchPage(page('<html><title>A wine shop</title><body><form><main>A traditional shop selling local wines, with a tasting counter.</main><footer>Monday–Friday 10:00–13:00 and 14:00–19:00. Rua do Carmo 17–18. Phone: 222003285.</footer><script>secret code</script><button>Submit password</button><input placeholder="Enter your password"></form></body></html>'));
 assert.ok(result);assert.match(result.text,/Monday–Friday/);assert.match(result.text,/222003285/);assert.doesNotMatch(result.text,/password|secret code/);
 assert.equal(result.source.url,'https://shop.example/contact');
});

test('bot challenges and non-HTML do not become source evidence',()=>{
 for(const title of ["Making sure you're not a bot!",'Just a moment','Access denied'])assert.equal(researchPage(page(`<html><title>${title}</title><body>${'Please complete verification. '.repeat(10)}</body></html>`)),null);
 assert.equal(researchPage(page('binary document','application/pdf')),null);
 assert.equal(researchPage(page('<body>Nothing here.</body>')),null);
});

test('a long catalogue retains contact details at the end within the evidence budget',()=>{
 const result=researchPage(page('<html><title>Wine catalogue</title><body>'+('Our wine selection. '.repeat(1500))+'<footer>Saturday opening hours: 10:00–13:00</footer></body></html>'));
 assert.ok(result);assert.match(result.text,/Saturday opening hours/);assert.ok(result.text.length<=12003);
});
