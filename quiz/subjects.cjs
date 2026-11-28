const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const banks={databases:JSON.parse(fs.readFileSync('questions.json')),analysis:JSON.parse(fs.readFileSync('questions-data-analysis.json'))};
for(const [subject,bank] of Object.entries(banks)){
 assert.equal(bank.questions.length,subject==='analysis'?450:500);
 for(const q of bank.questions){assert.equal(q.options.length,5);assert.ok(q.text.trim());assert.ok(q.options[q.correct]);}
 for(const q of require('../core.js').prepare(bank.questions,bank.questions.length)){assert.equal(q.options[q.correct],bank.questions.find(x=>x.id===q.id).options[bank.questions.find(x=>x.id===q.id).correct]);}
}
const elements=new Map(),storage=new Map(),requests=[];
function element(selector){if(!elements.has(selector))elements.set(selector,{dataset:{},innerHTML:'',value:'',focus(){},close(){},setAttribute(){}});return elements.get(selector)}
const context=vm.createContext({QuizCore:require('../core.js'),document:{querySelector:element,querySelectorAll:()=>[],baseURI:'http://localhost/',body:{dataset:{}},documentElement:{dataset:{}}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},fetch:url=>new Promise(resolve=>requests.push({url,resolve})),URL,console,confirm:()=>true,window:{scrollTo(){},history:{replaceState(){}}}});
const run=code=>vm.runInContext(code,context);run(fs.readFileSync('app.js','utf8'));
const settle=async(index,bank)=>{requests[index].resolve({ok:true,json:async()=>bank});await new Promise(r=>setImmediate(r));};
(async()=>{
 await settle(0,banks.databases);assert.match(element('#main').innerHTML,/500/);
 run('start(bank.questions,30)');run('session.answers[0]=2;save()');const first=storage.get('practice-session');
 element('#subject').value='analysis';element('#subject').onchange();await settle(1,banks.analysis);
 assert.equal(context.document.documentElement.dataset.subject,'analysis');assert.match(element('#main').innerHTML,/data-mode="450"/);
 run('start(bank.questions,450)');assert.equal(run('session.questions.length'),450);run('session.answers[0]=3;save()');
 assert.equal(storage.get('practice-session'),first);assert.ok(storage.get('practice-session-analysis'));
 element('#subject').value='databases';element('#subject').onchange();await settle(2,banks.databases);assert.equal(run('session.answers[0]'),2);
 element('#subject').value='analysis';element('#subject').onchange();element('#subject').value='databases';element('#subject').onchange();await settle(4,banks.databases);await settle(3,banks.analysis);
 assert.equal(run('bank.name'),'Базы данных');assert.equal(context.document.documentElement.dataset.subject,'databases');
 console.log('PASS: both banks, shuffled answer keys, 450-question session, independent saves, legacy database progress, rapid-switch request race.');
})().catch(e=>{console.error(e);process.exitCode=1});
