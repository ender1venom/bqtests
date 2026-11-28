const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const banks={databases:JSON.parse(fs.readFileSync('questions.json')),analysis:JSON.parse(fs.readFileSync('questions-data-analysis.json'))};
for(const [subject,bank] of Object.entries(banks)){
 assert.equal(bank.questions.length,subject==='analysis'?450:500);
 for(const q of bank.questions){assert.equal(q.options.length,5);assert.ok(q.text.trim());assert.ok(q.options[q.correct]);}
 for(const q of require('../core.js').prepare(bank.questions,bank.questions.length)){assert.equal(q.options[q.correct],bank.questions.find(x=>x.id===q.id).options[bank.questions.find(x=>x.id===q.id).correct]);}
}
const elements=new Map(),storage=new Map(),requests=[];
function element(selector){if(!elements.has(selector))elements.set(selector,{dataset:{},innerHTML:'',value:'',focus(){},close(){},setAttribute(k,v){this[k]=v}});return elements.get(selector)}
const subjectButtons=['databases','analysis'].map(id=>{const button=element('[data-subject-choice="'+id+'"]');button.dataset.subjectChoice=id;return button});
const context=vm.createContext({QuizCore:require('../core.js'),document:{querySelector:element,querySelectorAll:selector=>selector==='[data-subject-choice]'?subjectButtons:[],baseURI:'http://localhost/',body:{dataset:{}},documentElement:{dataset:{}}},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},fetch:url=>new Promise(resolve=>requests.push({url,resolve})),URL,console,confirm:()=>true,window:{scrollTo(){},history:{replaceState(){}}}});
const run=code=>vm.runInContext(code,context);run(fs.readFileSync('app.js','utf8'));
const settle=async(index,bank)=>{requests[index].resolve({ok:true,json:async()=>bank});await new Promise(r=>setImmediate(r));};
(async()=>{
 await settle(0,banks.databases);assert.match(element('#main').innerHTML,/500/);
 run('start(bank.questions,30)');assert.equal(element('.subject-switch').hidden,true);assert.ok(subjectButtons.every(button=>button.disabled));run('session.answers[0]=2;save()');const first=storage.get('practice-session');
 subjectButtons[1].onclick();assert.equal(run('subject'),'databases');assert.equal(requests.length,1);run('home()');assert.equal(element('.subject-switch').hidden,false);assert.ok(subjectButtons.every(button=>!button.disabled));
 subjectButtons[1].onclick();await settle(1,banks.analysis);
 assert.equal(context.document.documentElement.dataset.subject,'analysis');assert.equal(subjectButtons[1]['aria-pressed'],'true');assert.equal(subjectButtons[0]['aria-pressed'],'false');assert.match(element('#main').innerHTML,/data-mode="450"/);
 run('start(bank.questions,450)');assert.equal(run('session.questions.length'),450);run('session.answers[0]=3;save()');
 assert.equal(storage.get('practice-session'),first);assert.ok(storage.get('practice-session-analysis'));run('home()');
 subjectButtons[0].onclick();await settle(2,banks.databases);assert.equal(run('session.answers[0]'),2);
 subjectButtons[1].onclick();subjectButtons[0].onclick();await settle(4,banks.databases);await settle(3,banks.analysis);
 assert.equal(run('bank.name'),'Базы данных');assert.equal(context.document.documentElement.dataset.subject,'databases');
 console.log('PASS: both banks, shuffled answer keys, 450-question session, subject buttons and accessible selection state, switch blocked during quiz, independent saves, legacy database progress, rapid-switch request race.');
})().catch(e=>{console.error(e);process.exitCode=1});
