const {sample,shuffle,prepare,parse,rtfToText}=QuizCore;
const $=s=>document.querySelector(s),main=$('#main');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))||fallback}catch{return fallback}}
let storageOK=true;function write(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{storageOK=false}}
const subjects={
  databases:{name:'Базы данных',file:'questions.json',theme:'#101614',sessionKey:'practice-session'},
  analysis:{name:'Анализ данных',file:'questions-data-analysis.json',theme:'#0a0d14',sessionKey:'practice-session-analysis'},
  variants:{name:'Python',file:'questions-variants.json',theme:'#171020',sessionKey:'practice-session-variants'}
};
let subject=new URL(document.baseURI).searchParams.get('subject')||read('practice-subject','databases');
if(!Object.hasOwn(subjects,subject))subject='databases';
const sessionKey=()=>subjects[subject].sessionKey;
const variantIds=['1','2','3'];
let variantChoice=read('practice-variant','random');
if(!variantIds.includes(variantChoice))variantChoice='random';
let bank=null,session=read(sessionKey(),null),mode=30,page=0,showAll=false,mapOpen=false,loadVersion=0;
$('.brand').onclick=event=>{event.preventDefault();if(bank)home()};
function chooseSubject(next){
  if(document.body.dataset.view==='quiz'||!Object.hasOwn(subjects,next)||next===subject)return;
  if(session)save();
  subject=next;write('practice-subject',subject);
  const url=new URL(document.baseURI);url.searchParams.set('subject',subject);
  window.history.replaceState(null,'',url);
  session=read(sessionKey(),null);
  if(session&&(!Array.isArray(session.questions)||!Array.isArray(session.answers)))session=null;
  bank=null;mode=30;page=0;showAll=false;mapOpen=false;
  $('#finish-dialog').close();window.scrollTo(0,0);init();
};
document.querySelectorAll('[data-subject-choice]').forEach(button=>button.onclick=()=>chooseSubject(button.dataset.subjectChoice));
function updateSubject(){
  document.querySelectorAll('[data-subject-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.subjectChoice===subject)));
  document.documentElement.dataset.subject=subject;
  document.title='Тесты — '+subjects[subject].name;
  $('meta[name="theme-color"]').content=subjects[subject].theme;
  const aiUrl = new URL(document.baseURI);
  aiUrl.searchParams.set('mode', 'ai');
  aiUrl.hash = '';
  $('.ai-link').href = aiUrl.href;
}

if(session&&(!Array.isArray(session.questions)||!Array.isArray(session.answers)))session=null;
function save(){write(sessionKey(),session)}
function setView(view){
  document.body.dataset.view=view;
  $('.subject-switch').hidden=view==='quiz';
  document.querySelectorAll('[data-subject-choice]').forEach(button=>{button.disabled=view==='quiz'});
}
const catNames = [
  'databases', 'analysis', 'flower', 'santa-loaf', 'santa', 'pancake', 'owl',
  'orange-guitar', 'kitten-guitar', 'orbit', 'tiny-knife', 'office', 'gamer',
  'cowboy', 'standing', 'tongue',
];
let featuredCat;

function catPictures() {
  const cats = shuffle(catNames);
  if (cats[0] === featuredCat) [cats[0], cats[1]] = [cats[1], cats[0]];
  featuredCat = cats[0];

  const jitter = (range) => Math.round((Math.random() * 2 - 1) * range);
  return ['main', 'upper', 'lower'].map((slot, index) => {
    const path = `assets/cats/${cats[index]}`;
    const sizes = slot === 'main'
      ? '(max-width: 767px) 49vw, (max-width: 1200px) 26vw, 320px'
      : '(max-width: 767px) 23vw, (max-width: 1200px) 12vw, 146px';
    return `<img class="cat-sticker cat-sticker--${slot}" src="${path}-384.webp"
      srcset="${path}-384.webp 384w, ${path}-768.webp 768w" sizes="${sizes}" alt="" draggable="false"
      style="--cat-dx:${jitter(2)}%;--cat-dy:${jitter(2)}%;--cat-angle:${jitter(8)}deg">`;
  }).join('');
}
function rankingKey() { return 'practice-ranking-' + subject; }
function historyRows() {
  const entries = read(rankingKey(), []);
  return Array.isArray(entries) ? entries : [];
}
function recordResult() {
  const correct = session.questions.filter((q,i) => q.correct === session.answers[i]).length;
  const entries = historyRows();
  entries.push({correct, total:session.questions.length, date:Date.now()});
  write(rankingKey(), entries);
}
function ranking() {
  const top = historyRows().sort((a,b) => b.correct/b.total - a.correct/a.total || b.total-a.total);
  if (!top.length) return '';
  return `<details class="personal-ranking"><summary>Личный рейтинг · ${top.length}</summary><ol>${top.map(e => `<li>${new Date(e.date).toLocaleDateString('ru')} · ${e.correct} из ${e.total} · <b>${Math.round(100*e.correct/e.total)}%</b></li>`).join('')}</ol></details>`;
}
function variantLabel(id){
  return variantIds.includes(id)?`Вариант ${id}`:'';
}

function variantPicker(){
  return `<div class="variant-picker" role="group" aria-label="Выбор варианта">
    <div class="variant-options">${bank.variants.map(({id})=>`
      <button type="button" class="variant-choice" data-variant-choice="${id}" aria-label="${variantLabel(id)}" aria-pressed="${variantChoice===id}">
        <span class="variant-choice-number">${id.padStart(2,'0')}</span>
        <span class="variant-choice-label">Вариант</span>
        <span class="radio" aria-hidden="true"></span>
      </button>`).join('')}</div>
    <button type="button" class="variant-random" data-variant-choice="random" aria-pressed="${variantChoice==='random'}">
      <span class="variant-random-icon" aria-hidden="true">⇄</span>
      <span class="variant-random-copy"><strong>Случайный вариант</strong><small>Выберем один из трёх при старте</small></span>
      <span class="radio" aria-hidden="true"></span>
    </button>
  </div>`;
}

function startChosenQuiz(){
  if(subject!=='variants'){
    if(bank.questions.length>=mode)start(bank.questions,mode);
    return;
  }
  const variants=bank.variants;
  const variant=variantChoice==='random'
    ? variants[Math.floor(Math.random()*variants.length)]
    : variants.find(({id})=>id===variantChoice);
  start(variant.questions,variant.questions.length,false,variant.id);
}

function home(){
  setView('home');
  const isVariants=subject==='variants';
  const count=isVariants?0:bank.questions.length;
  const savedVariant=variantLabel(session?.variant);
  const canResume=session&&!session.finished;
  main.innerHTML=`<section class="hero hero--split session-screen" data-enter><div class="wrap"><div class="hero-text home-layout">
    <button class="cat-stage cat-change" type="button" aria-label="Показать других котов" title="Показать других котов">${catPictures()}</button>
    <div class="setup app-frame${isVariants?' exam-setup':''}" data-visual>
      <div class="setup-intro"><span class="setup-label">${isVariants?'40 вопросов':subjects[subject].name}</span><span class="session-status"><i aria-hidden="true"></i>Без таймера</span></div>
      <h1>${isVariants?'Варианты по Python':'Новая сессия'}</h1>
      ${isVariants?variantPicker():`<div class="mode-grid role="group" aria-label="Количество вопросов"><button class="mode ${mode===30?'selected':''}" data-mode="30" aria-pressed="${mode===30}"><span class="mode-top"><span class="number">30<small>вопросов</small></span><span class="radio" aria-hidden="true"></span></span><span class="title">Короткий тест</span><span class="desc">Случайные вопросы</span></button><button class="mode ${mode===count?'selected':''}" data-mode="${count}" aria-pressed="${mode===count}"><span class="mode-top"><span class="number">${count}<small>вопросов</small></span><span class="radio" aria-hidden="true"></span></span><span class="title">Полный тест</span><span class="desc">Все вопросы</span></button></div>`}
      <button class="primary wide btn btn--primary" id="start" ${!isVariants&&count<mode?'disabled':''}><span>Начать тест</span><span class="start-arrow" aria-hidden="true">↗</span></button>
      <p class="save-note">Прогресс сохраняется</p>
      ${canResume?`<div class="resume"><span>${savedVariant||'Сохранённый тест'} <b>${session.answers.filter(x=>x!==null).length}/${session.questions.length}</b></span><button class="quiet" id="resume">Продолжить</button></div>`:''}
    </div>
  </div></div></section>${!storageOK?'<p class="notice">Не удалось сохранить прогресс. Не закрывайте страницу до завершения теста.</p>':''}`;
  document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{
    mode=+button.dataset.mode;
    home();
    $(`[data-mode="${mode}"]`).focus({preventScroll:true});
  });
  const variantButtons=document.querySelectorAll('[data-variant-choice]');
  variantButtons.forEach(button=>button.onclick=()=>{
    variantChoice=button.dataset.variantChoice;
    write('practice-variant',variantChoice);
    variantButtons.forEach(choice=>choice.setAttribute('aria-pressed',String(choice===button)));
  });
  $('#start').onclick=startChosenQuiz;
  if(canResume)$('#resume').onclick=quiz;
  const catButton=$('.cat-change');
  catButton.onclick=()=>{
    catButton.innerHTML=catPictures();
  };
if ($('#last-result')) $('#last-result').onclick = results;
window.mountHomeMotion?.();
}
function start(source,count,demo=false,variant=null){
  if(session&&!session.finished&&!confirm('Начать новый тест? Сохранённый незавершённый тест будет заменён.'))return;
  session={questions:prepare(source,count),answers:Array(count).fill(null),index:0,finished:false,demo};
  if(variant)session.variant=variant;
  page=0;
  save();
  quiz();
  window.scrollTo(0,0);
}

function questionHeading(text,tag){
  const separator=subject==='variants'?text.indexOf('\n'):-1;
  if(separator<0)return `<${tag} class="question-text">${esc(text)}</${tag}>`;
  return `<${tag} class="question-text">${esc(text.slice(0,separator))}</${tag}>
    <pre class="question-code"><code>${esc(text.slice(separator+1))}</code></pre>`;
}

function quiz(){setView("quiz");const {questions,answers,index}=session,q=questions[index],answered=answers.filter(x=>x!==null).length;page=Math.floor(index/50);main.innerHTML=`<div class="quiz-head"><button class="quiet" id="home">Сохранить и выйти</button><span>${session.demo?'Пробный вопрос':`${variantLabel(session.variant)||'Тест'} · ${questions.length} вопросов`}</span></div><div class="progress" role="progressbar" aria-label="Отвечено" aria-valuenow="${answered}" aria-valuemin="0" aria-valuemax="${questions.length}"><i style="width:${answered/questions.length*100}%"></i></div><div class="quiz-layout"><article class="question-card"><div class="q-meta">Вопрос ${index+1} / ${questions.length}</div>${questionHeading(q.text,'h1')}<div class="options" role="group" aria-label="Варианты ответа">${q.options.map((o,i)=>`<button class="option ${answers[index]===i?'selected':''}" aria-pressed="${answers[index]===i}" ${answers[index]!==null?'disabled':''} data-verdict="${answers[index]===null?'':i===q.correct?'correct':answers[index]===i?'wrong':''}" data-answer="${i}"><span class="letter">${'АБВГД'[i]}</span><span class="answer-content">${esc(o)}</span></button>`).join('')}</div>${answers[index]!==null?`<p class="answer-feedback" role="status"><b>${answers[index]===q.correct?'Верно':'Ошибка'}</b> · Правильный ответ — <span class="answer-feedback-text">${esc(q.options[q.correct])}</span></p>`:''}<div class="q-actions"><button class="secondary" id="prev" ${index===0?'disabled':''}>Назад</button><button class="primary" id="next">${index===questions.length-1?'Завершить тест':answers[index]===null?'Пропустить':'Следующий вопрос'}</button></div></article><aside class="navigator" data-open="${mapOpen}"><h2>Карта вопросов</h2><button class="map-toggle secondary wide" id="map-toggle" aria-expanded="${mapOpen}" aria-controls="question-map">${mapOpen?'Скрыть карту вопросов':'Открыть карту вопросов'}</button><p class="nav-count"><b>${answered}</b><span> / ${questions.length} ответов</span></p><div id="question-map" class="map-body"><div id="nav"></div><p class="legend"><i></i> Вопрос с ответом</p></div><button class="secondary wide" id="finish">Завершить тест</button></aside></div>`;document.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{if(session.answers[index]!==null)return;session.answers[index]=+b.dataset.answer;save();quiz();$('#next').focus({preventScroll:true})});$('#prev').onclick=()=>go(index-1);$('#next').onclick=()=>index===questions.length-1?askFinish():go(index+1);$('#finish').onclick=askFinish;$('#home').onclick=home;$('#map-toggle').onclick=()=>{mapOpen=!mapOpen;const toggle=$('#map-toggle');toggle.setAttribute('aria-expanded',String(mapOpen));toggle.textContent=mapOpen?'Скрыть карту вопросов':'Открыть карту вопросов';$('.navigator').dataset.open=String(mapOpen)};nav()}
function nav(){const total=session.questions.length,pages=Math.ceil(total/50),from=page*50;$('#nav').innerHTML=`${pages>1?`<div class="nav-pages"><button id="nav-prev" class="quiet" ${page===0?'disabled':''} aria-label="Предыдущие 50 вопросов">‹</button><span>${from+1}–${Math.min(from+50,total)}</span><button id="nav-next" class="quiet" ${page===pages-1?'disabled':''} aria-label="Следующие 50 вопросов">›</button></div>`:''}<div class="nav-grid">${session.questions.slice(from,from+50).map((_,i)=>{const n=i+from;return `<button data-q="${n}" class="${session.index===n?'current':session.answers[n]!==null?'answered':''}" aria-label="Вопрос ${n+1}${session.answers[n]!==null?', ответ выбран':''}" ${session.index===n?'aria-current="step"':''}>${n+1}</button>`}).join('')}</div>`;document.querySelectorAll('[data-q]').forEach(b=>b.onclick=()=>go(+b.dataset.q));if(pages>1){$('#nav-prev').onclick=()=>{page--;nav()};$('#nav-next').onclick=()=>{page++;nav()}}}
function go(n){session.index=n;save();quiz();window.scrollTo({top:0,behavior:'instant'});$('.question-card h1').setAttribute('tabindex','-1');$('.question-card h1').focus({preventScroll:true})}
function askFinish(){const missing=session.answers.filter(x=>x===null).length;$('#finish-message').textContent=missing?`Без ответа осталось ${missing} вопросов. Они будут учтены как пропущенные и попадут в разбор.`:'Все ответы выбраны. Перейдём к результату и разбору ошибок.';$('#finish-dialog').showModal()}
$('#cancel-finish').onclick=()=>$('#finish-dialog').close();$('#confirm-finish').onclick=()=>{$('#finish-dialog').close();if(session.finished)return;session.finished=true;save();recordResult();showAll=false;results();window.scrollTo(0,0)};
function results(){setView("results");const qs=session.questions,correct=qs.filter((q,i)=>session.answers[i]===q.correct).length,skipped=session.answers.filter(x=>x===null).length,errors=qs.length-correct-skipped;const items=qs.map((q,i)=>({...q,i})).filter(q=>showAll||session.answers[q.i]!==q.correct);main.innerHTML=`<p class="eyebrow">${session.demo?'ПРОБНЫЙ ВОПРОС ЗАВЕРШЁН':'ТЕСТ ЗАВЕРШЁН'}${session.variant?` · ${variantLabel(session.variant)}`:''}</p><div class="result-banner"><div><h1>${correct===qs.length?'Все ответы верны.':'Ваш результат.'}</h1><p>${correct} верно · ${errors} ошибок · ${skipped} пропущено</p></div><div class="score" style="--score:${Math.round(correct/qs.length*100)}%"><span>${Math.round(correct/qs.length*100)}<small>%</small></span></div></div><div class="result-actions"><button class="primary" id="retry" ${correct===qs.length?'disabled':''}>Повторить ошибки (${qs.length-correct})</button><button class="secondary" id="result-home">${session.variant?'К выбору варианта':'К выбору режима'}</button></div>${ranking()}<details class="review-details" ${showAll?'open':''}><summary>Разбор ответов</summary><div class="filter"><h2>Разбор ответов</h2><button class="secondary" id="filter">${showAll?'Показать только ошибки':'Показать все ответы'}</button></div>${items.length?items.map(q=>{const answer=session.answers[q.i];return `<article class="review"><p class="q-meta">ВОПРОС ${q.i+1} · ${answer===null?'ПРОПУЩЕН':answer===q.correct?'ВЕРНО':'ОШИБКА'}</p>${questionHeading(q.text,'h3')}${answer!==q.correct?`<p class="wrong-text"><b>Ваш ответ:</b> <span class="answer-content">${answer===null?'Не выбран':esc(q.options[answer])}</span></p>`:''}<p class="right-text"><b>Правильный ответ:</b> <span class="answer-content">${esc(q.options[q.correct])}</span></p>${q.explanation?`<p class="muted">${esc(q.explanation)}</p>`:'<p class="hint">Правильный вариант указан по ключу учебного материала.</p>'}</article>`}).join(''):'<div class="empty"><h3>Ошибок нет</h3><p class="muted">Все ответы правильные. Можно переходить к следующему тесту.</p></div>'}</details>`;$('#filter').onclick=()=>{showAll=!showAll;results()};$('#result-home').onclick=home;$('#retry').onclick=()=>{const wrong=qs.filter((q,i)=>session.answers[i]!==q.correct);start(wrong,wrong.length,session.demo,session.variant)}}
function validateQuestions(questions,ids){
  if(!Array.isArray(questions)||!questions.length)throw Error('Банк пуст');
  for(const q of questions){
    if(!q||typeof q.id!=='string'||ids.has(q.id)||typeof q.text!=='string'||!q.text.trim()||
      !Array.isArray(q.options)||q.options.length!==5||q.options.some(option=>typeof option!=='string'||!option.trim())||
      !Number.isInteger(q.correct)||q.correct<0||q.correct>=q.options.length){
      throw Error('Некорректный вопрос');
    }
    ids.add(q.id);
  }
}

function validateBank(data){
  const ids=new Set();
  if(subject!=='variants'){
    validateQuestions(data?.questions,ids);
    return data;
  }
  const variants=data?.variants;
  if(!Array.isArray(variants)||variants.length!==variantIds.length||
    variants.some((variant,index)=>variant?.id!==variantIds[index]||variant.questions?.length!==40)){
    throw Error('Ожидалось три варианта по 40 вопросов');
  }
  variants.forEach(variant=>validateQuestions(variant.questions,ids));
  return data;
}

async function init(){
  const version=++loadVersion;
  updateSubject();
  main.innerHTML='<p class="muted" role="status">Загружаем вопросы…</p>';
  try{
    const response=await fetch(new URL(subjects[subject].file,document.baseURI),{cache:'no-cache'});
    if(!response.ok)throw Error('HTTP '+response.status);
    const data=await response.json();
    if(version!==loadVersion)return;
    bank=validateBank(data);
    updateSubject();
    home();
  }catch(error){
    if(version!==loadVersion)return;
    main.innerHTML='<h1>Не удалось загрузить вопросы</h1><p class="muted">Проверьте соединение и попробуйте ещё раз.</p><button class="primary" id="reload">Повторить загрузку</button>';
    $('#reload').onclick=init;
    console.error('Question bank:',error);
  }
}
async function initAi() {
  const homeUrl = new URL(document.baseURI);
  homeUrl.searchParams.delete('mode');
  homeUrl.hash = '';
  const brand = $('.brand');
  brand.href = homeUrl.href;
  brand.onclick = null;
  setView('quiz');
  document.documentElement.dataset.subject = 'ai';
  document.title = 'Введение в ИИ — Сессия';
  $('meta[name="theme-color"]').content = '#17151a';
  main.innerHTML = '<p class="muted" role="status">Загружаем билеты…</p>';

  try {
    const { mountTrainer } = await import('./ai/trainer.js?v=ai-ticket-picker-1');
    main.replaceChildren($('#ai-trainer').content.cloneNode(true));
    mountTrainer(main);
  } catch (error) {
    main.innerHTML = '<p role="alert">Не удалось загрузить билеты.</p>';
    console.error('AI trainer:', error);
  }
}

if (new URL(document.baseURI).searchParams.get('mode') === 'ai') {
  initAi();
} else {
  init();
}
