const {shuffle, prepare} = QuizCore;
const $ = selector => document.querySelector(selector);
const main = $('#main');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const subjects = {
  databases: {name:'Базы данных', file:'questions.json', theme:'#101614', logo:'logo', sessionKey:'practice-session'},
  analysis: {name:'Анализ данных', file:'questions-data-analysis.json', theme:'#0a0d14', logo:'analysis', sessionKey:'practice-session-analysis'},
  variants: {name:'Python', file:'questions-variants.json', theme:'#171020', logo:'python', sessionKey:'practice-session-variants'}
};
const variantIds = ['1', '2', '3'];
const uniqueDatabaseCount = 200;
const compact = window.matchMedia?.('(max-width: 767px), (max-height: 740px)');
const courseLinks = $('.footer-subjects');
function placeCourseLinks() {
  const container = compact.matches ? $('.nav-inner') : $('.footer-inner');
  container.append(courseLinks);
}
if (compact) {
  placeCourseLinks();
  compact.addEventListener('change', placeCourseLinks);
}

const plural = (n, one, few, many) => {
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  if (n % 10 === 1) return one;
  return n % 10 >= 2 && n % 10 <= 4 ? few : many;
};
const questionCount = n => n + ' ' + plural(n, 'вопрос', 'вопроса', 'вопросов');

// If a write fails, keep that attempt available in this tab even across subject changes.
const pending = new Map();
let storageOK = true;
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}
let subject = new URL(document.baseURI).searchParams.get('subject') || read('practice-subject','databases');
if (!Object.hasOwn(subjects, subject)) subject = 'databases';
let variantChoice = read('practice-variant','random');
if (!variantIds.includes(variantChoice)) variantChoice = 'random';
const sessionKey = () => subjects[subject].sessionKey;
const rankingKey = () => 'practice-ranking-' + subject;
const lastKey = () => sessionKey() + '-last';
let bank = null, session = null, mode = 30, page = 0, showAll = false, mapOpen = false, loadVersion = 0;
let invalidSave = false;
const invalid = Symbol('invalid');
let attemptSerial = 0;

function isSession(s) {
  if (!s || !Array.isArray(s.questions) || !s.questions.length || !Array.isArray(s.answers) ||
      s.questions.length !== s.answers.length || !Number.isInteger(s.index) ||
      s.index < 0 || s.index >= s.questions.length || typeof s.finished !== 'boolean' ||
      !s.answers.every(a => a === null || (Number.isInteger(a) && a >= 0 && a < 5))) return false;
  const source = subject === 'variants'
    ? bank.variants.find(v => v.id === s.variant)?.questions : bank.questions;
  if (!source || s.questions.length > source.length) return false;
  const originals = new Map(source.map(q => [q.id, q]));
  return s.questions.every(q => {
    const original = originals.get(q?.id);
    if (!original || !Array.isArray(q.options) || q.options.length !== 5 ||
        !Number.isInteger(q.correct) || original.text !== q.text ||
        q.options[q.correct] !== original.options[original.correct]) return false;
    originals.delete(q.id);
    const options = [...original.options].sort();
    return [...q.options].sort().every((text, i) => text === options[i]);
  });
}

function loadAttempt(key = sessionKey()) {
  let data;
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return null;
    try { data = JSON.parse(raw); } catch { return invalid; }
  } catch { storageOK = false; return null; }
  if (data == null) return null;
  if (!isSession(data)) return invalid;
  // A deterministic ID lets two tabs migrate the same older attempt independently.
  if (typeof data.id !== 'string' || !data.id) {
    data.id = 'old-' + data.questions.map(q => q.id).slice(0, 8).join('.');
  }
  if (!Number.isSafeInteger(data.revision)) data.revision = 0;
  return data;
}

function restore() {
  const current = pending.get(subject)?.session ?? loadAttempt();
  invalidSave = current === invalid;
  session = invalidSave ? null : current;
}

function historyRows() {
  const rows = read(rankingKey(), []);
  return Array.isArray(rows) ? rows.filter(row =>
    Number.isInteger(row?.total) && row.total > 0 && Number.isInteger(row.correct) &&
    row.correct >= 0 && row.correct <= row.total && Number.isFinite(row.date)) : [];
}
function recordResult() {
  const entries = historyRows();
  if (entries.some(row => row.id === session.id)) return true;
  entries.push({
    id: session.id, total: session.questions.length, date: Date.now(),
    correct: session.questions.filter((q, i) => q.correct === session.answers[i]).length,
    variant: session.variant, isRetry: !!session.isRetry
  });
  return write(rankingKey(), entries);
}

function showStorageStatus() {
  const warning = $('#save-warning');
  if (!warning) return;
  const failed = pending.has(subject) || !storageOK;
  warning.hidden = !failed && !invalidSave;
  warning.innerHTML = invalidSave
    ? 'Сохранённая попытка повреждена. Начните новый тест.'
    : failed
      ? 'Сохранение недоступно. Не закрывайте вкладку. <button id="retry-save" class="secondary">Повторить сохранение</button>'
      : '';
  if (failed && !invalidSave) $('#retry-save').onclick = retrySave;
  if ($('.save-note')) $('.save-note').hidden = failed || invalidSave;
  if ($('#home')) $('#home').textContent = failed ? 'Выйти к выбору' : 'Сохранить и выйти';
}

// Web Locks serialize the whole read-modify-write operation across tabs on HTTPS.
function withAttempt(action) {
  const version = loadVersion;
  const run = () => { if (version === loadVersion && bank) action(); };
  // Private browsing and embedded pages may expose the API but deny access.
  try {
    const locks = window.navigator?.locks;
    if (locks) {
      let entered = false;
      return locks.request(sessionKey(), () => {
        entered = true;
        run();
      }).catch(error => {
        if (entered) throw error;
        run();
      });
    }
  } catch (error) {
    if (error.name !== 'SecurityError') throw error;
  }
  run();
}

function save(manual = false) {
  const old = pending.get(subject);
  // Storage may have recovered after another tab made progress.
  if (old) {
    const latest = loadAttempt();
    if (latest && latest !== invalid) {
      if (latest.id !== session.id) {
        if (!manual || !confirm('В другой вкладке есть другая попытка. Заменить её текущей?')) return;
      } else if (latest.finished) {
        session = latest;
      } else {
        session.answers = latest.answers.map((answer, i) => answer ?? session.answers[i]);
        session.revision = Math.max(latest.revision, session.revision);
      }
    }
  }
  session.revision++;
  const stored = write(sessionKey(), session);
  if (stored && (!session.finished || recordResult())) {
    pending.delete(subject);
    storageOK = true;
  } else {
    pending.set(subject, {session});
  }
  showStorageStatus();
}

function retrySave() {
  withAttempt(() => {
    const cache = pending.get(subject);
    if (!cache) {
      storageOK = write('practice-subject', subject);
      showStorageStatus();
      return;
    }
    const view = document.body.dataset.view;
    const displayed = session;
    session = cache.session;
    save(true);
    if (view === 'home') home();
    else if (displayed.id !== session.id) session = displayed;
    else if (session.finished) openResult(session);
    else quiz(true);
  });
}

// Never let old controls from one attempt change another, or unlock a finished test.
function changeAttempt(action) {
  const {id, index} = session;
  withAttempt(() => {
    const cached = pending.get(subject);
    const stored = loadAttempt();
    const latest = cached?.session ?? stored;
    if (!latest || latest === invalid || latest.id !== id) {
      $('#finish-dialog').close();
      home();
      return;
    }
    session = latest;
    if (cached && stored?.id === id && stored.finished) {
      pending.delete(subject);
      session = stored;
    }
    if (session.finished) {
      $('#finish-dialog').close();
      openResult(session);
      return;
    }
    session.index = index;
    action();
  });
}

window.addEventListener?.('beforeunload', event => {
  if (pending.size) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.addEventListener?.('storage', event => {
  if (!bank || event.key !== sessionKey() || pending.has(subject)) return;
  if (document.body.dataset.view === 'home') {
    const current = loadAttempt();
    if (current && current !== invalid && current.id === session?.id &&
        !current.finished && $('#resume')) {
      session = current;
      $('#resume-count').textContent = answeredCount() + '/' + session.questions.length;
    } else home();
  }
});

$('.brand').onclick = event => { event.preventDefault(); if (bank) home(); };
function chooseSubject(next) {
  if (document.body.dataset.view === 'quiz' || !Object.hasOwn(subjects, next) || next === subject) return;
  subject = next;
  const url = new URL(document.baseURI);
  url.searchParams.set('subject', subject);
  window.history.replaceState(null, '', url);
  bank = null;
  session = null;
  mode = 30;
  page = 0;
  showAll = mapOpen = false;
  $('#finish-dialog').close();
  window.scrollTo(0,0);
  init();
}
document.querySelectorAll('[data-subject-choice]').forEach(button =>
  button.onclick = () => chooseSubject(button.dataset.subjectChoice));

function updateSubject() {
  document.querySelectorAll('[data-subject-choice]').forEach(button =>
    button.setAttribute('aria-pressed', String(button.dataset.subjectChoice === subject)));
  document.documentElement.dataset.subject = subject;
  document.title = 'Тесты — ' + subjects[subject].name;
  $('meta[name="theme-color"]').content = subjects[subject].theme;
  $('.brand img').src = 'assets/brand/session-' + subjects[subject].logo + '.svg';
  $('.english-link').href = './english/?subject=' + subject;
  $('.ai-link').href = './?subject=' + subject + '&mode=ai';
}
function setView(view) {
  codeObserver?.disconnect();
  document.body.dataset.view = view;
  $('.subject-switch').hidden = view === 'quiz';
  document.querySelectorAll('[data-subject-choice]').forEach(button => { button.disabled = view === 'quiz'; });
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

function variantLabel(id){
  return variantIds.includes(id)?`Вариант ${id}`:'';
}

function variantPicker(){
  return `<div class="variant-picker" role="group" aria-label="Выбор варианта">
    <div class="variant-options">${bank.variants.map(({id})=>`
      <button type="button" class="variant-choice" data-variant-choice="${id}" aria-pressed="${variantChoice===id}">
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

function databaseModes() {
  return [30, uniqueDatabaseCount, bank.questions.length];
}

function startChosenQuiz(){
  if(subject!=='variants'){
    let count = mode;
    if (mode === 'random') {
      const counts = databaseModes();
      count = counts[Math.floor(Math.random() * counts.length)];
    }
    // The supplied 200-question set matches q1–q200. Select it before shuffling.
    const source = subject === 'databases' && count === uniqueDatabaseCount
      ? bank.questions.slice(0, count) : bank.questions;
    if(source.length>=count)start(source,count);
    return;
  }
  const variants=bank.variants;
  const variant=variantChoice==='random'
    ? variants[Math.floor(Math.random()*variants.length)]
    : variants.find(({id})=>id===variantChoice);
  start(variant.questions,variant.questions.length,false,variant.id);
}

function answeredCount() {
  return session.answers.filter(answer => answer !== null).length;
}

function modeTitle(count) {
  if (count === 30) return 'Короткий тест';
  if (subject !== 'databases') return 'Полный тест';
  return count === uniqueDatabaseCount ? 'Полный без повторов' : 'Все вопросы';
}

function databaseModePicker() {
  return `<div class="variant-picker" role="group" aria-label="Количество вопросов">
    <div class="variant-options">
      ${databaseModes().map(n => `
        <button type="button" class="variant-choice" data-mode="${n}" aria-pressed="${mode === n}"
            aria-label="${questionCount(n)} — ${modeTitle(n)}">
          <span class="variant-choice-number">${n}</span>
          <span class="variant-choice-label">${modeTitle(n)}</span>
          <span class="radio" aria-hidden="true"></span>
        </button>`).join('')}
    </div>
    <button type="button" class="variant-random" data-mode="random" aria-pressed="${mode === 'random'}">
      <span class="variant-random-icon" aria-hidden="true">⇄</span>
      <span class="variant-random-copy"><strong>Случайный режим</strong><small>Выберем один из трёх при старте</small></span>
      <span class="radio" aria-hidden="true"></span>
    </button>
  </div>`;
}

function modePicker(count) {
  if (subject === 'databases') return databaseModePicker();
  function choice(n, title, description) {
    return `<button class="mode ${mode === n ? 'selected' : ''}" data-mode="${n}" aria-pressed="${mode === n}">
      <span class="mode-top"><span class="number">${n}<small>вопросов</small></span><span class="radio" aria-hidden="true"></span></span>
      <span class="title">${title}</span><span class="desc">${description}</span>
    </button>`;
  }
  return `<div class="mode-grid" role="group" aria-label="Количество вопросов">
    ${choice(30, 'Короткий тест', 'Случайные вопросы')}
    ${choice(count, 'Полный тест', 'Все вопросы')}
  </div>`;
}

const warningSlot = '<div id="save-warning" role="alert" hidden></div>';

function home() {
  const returning = document.body.dataset.view !== 'home';
  restore();
  setView('home');
  const isVariants = subject === 'variants';
  const canResume = session && !session.finished;
  const previous = session?.finished ? session : loadAttempt(lastKey());
  const last = previous && previous !== invalid && previous.finished ? previous : null;
  main.innerHTML = `<section class="hero hero--split session-screen" data-enter><div class="wrap"><div class="hero-text home-layout">
    <button class="cat-stage cat-change" type="button" aria-label="Показать других котов" title="Показать других котов">${catPictures()}</button>
    <div class="setup app-frame${isVariants || subject === 'databases' ? ' exam-setup' : ''}" data-visual>
      ${warningSlot}
      ${canResume ? `<div class="resume">
        <span>${variantLabel(session.variant) || 'Сохранённый тест'} <b id="resume-count">${answeredCount()}/${session.questions.length}</b></span>
        <button class="primary" id="resume">Продолжить</button>
      </div>` : ''}
      <div class="setup-intro"><span class="setup-label">${isVariants ? '40 вопросов' : subjects[subject].name}</span><span class="session-status"><i aria-hidden="true"></i>Без таймера</span></div>
      ${subject === 'databases' ? '' : `<h1>${isVariants ? 'Варианты по Python' : 'Новая сессия'}</h1>`}
      ${isVariants ? variantPicker() : modePicker(bank.questions.length)}
      <button class="${canResume ? 'secondary' : 'primary'} wide" id="start"><span>${canResume ? 'Начать новый тест' : 'Начать тест'}</span><span class="start-arrow" aria-hidden="true">↗</span></button>
      ${last ? '<button class="quiet wide" id="last-result">Последний результат</button>' : '<p class="save-note">Прогресс сохраняется</p>'}
    </div>
  </div></div></section>`;
  const modes = document.querySelectorAll('[data-mode]');
  modes.forEach(button => button.onclick = () => {
    const next = button.dataset.mode === 'random' ? 'random' : Number(button.dataset.mode);
    if (mode === next) return;
    mode = next;
    modes.forEach(choice => {
      choice.setAttribute('aria-pressed', String(choice === button));
      choice.classList.toggle('selected', choice === button);
    });
  });
  const variants = document.querySelectorAll('[data-variant-choice]');
  variants.forEach(button => button.onclick = () => {
    variantChoice = button.dataset.variantChoice;
    write('practice-variant', variantChoice);
    variants.forEach(choice => choice.setAttribute('aria-pressed', String(choice === button)));
  });
  $('#start').onclick = startChosenQuiz;
  if (canResume) $('#resume').onclick = () => {
    restore();
    if (session && !session.finished) {
      mapOpen = false;
      enterQuestion();
    } else home();
  };
  if (last) $('#last-result').onclick = () => openResult(last, true);
  const catButton = $('.cat-change');
  let roll = 0;
  catButton.onclick = async () => {
    const current = ++roll;
    const next = catButton.cloneNode(false);
    next.innerHTML = catPictures();
    try {
      await Promise.all(Array.from(next.querySelectorAll('img'), image => image.decode()));
      if (roll === current) catButton.replaceChildren(...next.children);
    } catch { /* Keep the current stickers if the next set cannot load. */ }
  };
  showStorageStatus();
  if (returning) window.scrollTo(0, 0);
  window.mountHomeMotion?.();
}

function start(source, count, demo = false, variant = null, isRetry = false) {
  withAttempt(() => {
    restore();
    if (session && !session.finished &&
        !confirm('Начать новый тест? Сохранённый незавершённый тест будет заменён.')) return;
    if (session?.finished && !write(lastKey(), session) &&
        !confirm('Не удалось сохранить прошлый разбор. Начать новый тест без него?')) return;
    pending.delete(subject);
    invalidSave = false;
    session = {
      id: window.crypto?.randomUUID?.() || [Date.now(), ++attemptSerial, Math.random()].join('-'),
      revision: 0, questions: prepare(source, count), answers: Array(count).fill(null),
      index: 0, finished: false, demo, isRetry
    };
    if (variant) session.variant = variant;
    mapOpen = false;
    save();
    enterQuestion();
  });
}

// Only suppress a second pointer click in the same spot across a screen transition.
// Keyboard activation and a deliberate choice at a different location still work.
let lastTransition;
main.addEventListener?.('click', event => {
  if (!event.detail || !event.target.closest('button')) return;
  if (lastTransition && event.timeStamp - lastTransition.timeStamp < 320 &&
      Math.hypot(event.clientX - lastTransition.clientX, event.clientY - lastTransition.clientY) < 24) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  if (event.target.closest('#start, #resume, #next, #prev, #retry, [data-q]')) lastTransition = event;
}, true);

const codeObserver = window.ResizeObserver && new ResizeObserver(entries => {
  for (const {target} of entries) {
    const scrollable = target.scrollWidth > target.clientWidth;
    target.nextElementSibling.hidden = !scrollable;
    target.tabIndex = scrollable ? 0 : -1;
  }
});
function observeCode() {
  codeObserver?.disconnect();
  if (subject === 'variants' && codeObserver) {
    document.querySelectorAll('.question-code').forEach(el => codeObserver.observe(el));
  }
}
function questionHeading(text,tag){
  const separator=subject==='variants'?text.indexOf('\n'):-1;
  if(separator<0)return `<${tag} class="question-text">${esc(text)}</${tag}>`;
  return `<${tag} class="question-text">${esc(text.slice(0,separator))}</${tag}>
    <pre class="question-code" tabindex="0" aria-label="Код Python"><code>${esc(text.slice(separator+1))}</code></pre>
    <p class="code-hint" hidden>Код можно прокрутить вбок</p>`;
}

function enterQuestion() {
  quiz();
  window.scrollTo(0, 0);
  $('.question-card h1').focus({preventScroll:true});
}

function quiz(sameQuestion = false) {
  setView('quiz');
  const {questions, answers, index} = session;
  const q = questions[index], total = questions.length;
  const answered = answeredCount(), answer = answers[index];
  const last = index === total - 1;
  const verdict = answer === q.correct ? 'Верно' : 'Ошибка';
  page = Math.floor(index / 50);

  main.innerHTML = `<div class="quiz-head">
      <button class="quiet" id="home">Сохранить и выйти</button>
      <span>${variantLabel(session.variant) || 'Тест'} · ${questionCount(total)}</span>
    </div>
    ${warningSlot}
    <div class="progress" role="progressbar" aria-label="Отвечено" aria-valuenow="${answered}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${answered / total * 100}%"></i></div>
    <div class="quiz-layout">
      <article class="question-card${sameQuestion ? ' same-question' : ''}">
        <div class="q-meta">Вопрос ${index + 1} / ${total}</div>
        ${questionHeading(q.text, 'h1')}
        <div class="options" role="group" aria-label="Варианты ответа">
          ${q.options.map((option, i) => {
            const selected = i === answer;
            const state = answer === null ? '' : i === q.correct ? 'correct' : selected ? 'wrong' : '';
            return `<button class="option${selected ? ' selected' : ''}" aria-pressed="${selected}"
                ${answer !== null ? 'disabled' : ''} data-verdict="${state}" data-answer="${i}">
              <span class="letter">${'АБВГД'[i]}</span>
              <span class="option-copy">${selected ? `<strong class="inline-verdict">${verdict}</strong>` : ''}<span class="answer-content">${esc(option)}</span></span>
            </button>`;
          }).join('')}
        </div>
        ${answer !== null ? `<p class="answer-feedback" role="status"><b>${verdict}</b> · Правильный ответ — <span class="answer-feedback-text">${esc(q.options[q.correct])}</span></p>` : ''}
        <div class="q-actions">
          <button class="secondary" id="prev" ${index === 0 ? 'disabled' : ''}>Назад</button>
          <button class="primary" id="next">${last ? 'Завершить тест' : answer === null ? 'Пропустить' : 'Следующий вопрос'}</button>
        </div>
      </article>
      <aside class="navigator" data-open="${mapOpen}">
        <h2>Карта вопросов</h2>
        <button class="map-toggle secondary wide" id="map-toggle" aria-expanded="${mapOpen}" aria-controls="question-map">${mapOpen ? 'Скрыть' : 'Открыть'} карту вопросов</button>
        <p class="nav-count"><b>${answered}</b><span> / ${total} ${plural(total,'ответ','ответа','ответов')}</span></p>
        <div id="question-map" class="map-body"><div id="nav"></div><p class="legend"><i></i> Вопрос с ответом</p></div>
        ${last ? '' : '<button class="secondary wide" id="finish">Завершить тест</button>'}
      </aside>
    </div>`;
  $('.question-card h1').setAttribute('tabindex', '-1');
  observeCode();
  document.querySelectorAll('[data-answer]').forEach(button => button.onclick = event => {
    if (answer !== null) return;
    changeAttempt(() => {
      if (session.answers[index] === null) {
        session.answers[index] = Number(button.dataset.answer);
        save();
      }
      quiz(true);
      $('#next').focus({preventScroll: event?.detail !== 0});
    });
  });
  $('#prev').onclick = () => go(index - 1);
  $('#next').onclick = () => last ? askFinish() : go(index + 1);
  if (!last) $('#finish').onclick = askFinish;
  $('#home').onclick = home;
  $('#map-toggle').onclick = () => {
    mapOpen = !mapOpen;
    const toggle = $('#map-toggle');
    toggle.setAttribute('aria-expanded', String(mapOpen));
    toggle.textContent = (mapOpen ? 'Скрыть' : 'Открыть') + ' карту вопросов';
    $('.navigator').dataset.open = String(mapOpen);
  };
  showStorageStatus();
  nav();
}
function nav() {
  const total = session.questions.length;
  const pages = Math.ceil(total / 50), from = page * 50;
  $('#nav').innerHTML = `
    ${pages > 1 ? `<div class="nav-pages">
      <button id="nav-prev" class="quiet" ${page === 0 ? 'disabled' : ''} aria-label="Предыдущие 50 вопросов">‹</button>
      <span aria-live="polite">${from + 1}–${Math.min(from + 50, total)}</span>
      <button id="nav-next" class="quiet" ${page === pages - 1 ? 'disabled' : ''} aria-label="Следующие 50 вопросов">›</button>
    </div>` : ''}
    <div class="nav-grid">${session.questions.slice(from, from + 50).map((_, i) => {
      const n = i + from, answered = session.answers[n] !== null;
      return `<button data-q="${n}" class="${session.index === n ? 'current' : answered ? 'answered' : ''}"
        aria-label="Вопрос ${n + 1}${answered ? ', ответ выбран' : ''}" ${session.index === n ? 'aria-current="step"' : ''}>${n + 1}</button>`;
    }).join('')}</div>`;
  document.querySelectorAll('[data-q]').forEach(button => button.onclick = () => go(Number(button.dataset.q)));
  if (pages > 1) {
    function turn(step) {
      page += step;
      nav();
      const target = step > 0 ? $('#nav-next') : $('#nav-prev');
      (target.disabled ? $('[data-q="' + page * 50 + '"]') : target).focus();
    }
    $('#nav-prev').onclick = () => turn(-1);
    $('#nav-next').onclick = () => turn(1);
  }
}
function go(n) {
  if (n < 0 || n >= session.questions.length) return;
  changeAttempt(() => {
    session.index = n;
    save();
    enterQuestion();
  });
}
function askFinish() {
  const missing = session.questions.length - answeredCount();
  $('#finish-message').textContent = missing
    ? `Без ответа — ${questionCount(missing)}. Пропуски попадут в разбор.`
    : 'Все ответы выбраны. Перейдём к результату и разбору ошибок.';
  $('#finish-dialog').showModal();
}
$('#cancel-finish').onclick = () => $('#finish-dialog').close();
$('#confirm-finish').onclick = () => {
  $('#finish-dialog').close();
  changeAttempt(() => {
    session.finished = true;
    save();
    openResult(session);
  });
};
function openResult(attempt, review = false) {
  session = attempt;
  showAll = false;
  results();
  showStorageStatus();
  if (review) $('.review-details').open = true;
  window.scrollTo(0,0);
}

function formatPercent(correct, total) {
  return (100 * correct / total).toLocaleString('ru-RU', {maximumFractionDigits: 1});
}

function ranking() {
  const rows = historyRows();
  if (!rows.length) return '';

  function group(title, entries) {
    if (!entries.length) return '';
    return `<h3>${title}</h3><ol>${entries.map(row => {
      const variant = variantLabel(row.variant);
      const mode = row.isRetry ? 'Повтор' : row.isRetry === false
        ? variant ? 'Тест' : modeTitle(row.total)
        : 'Режим не указан';
      return `<li>${[mode, variant, new Date(row.date).toLocaleDateString('ru-RU')].filter(Boolean).join(' · ')}
        <span>${row.correct} из ${row.total} · <b>${formatPercent(row.correct, row.total)}%</b></span></li>`;
    }).join('')}</ol>`;
  }

  const byDate = (a, b) => b.date - a.date;
  const tests = rows.filter(row => row.isRetry === false)
    .sort((a, b) => b.correct / b.total - a.correct / a.total || b.total - a.total || byDate(a, b));
  return `<details class="personal-ranking"><summary><h2>Личный рейтинг · ${rows.length}</h2></summary>
    ${group('Тесты по результату', tests)}
    ${group('Повторение по дате', rows.filter(row => row.isRetry === true).sort(byDate))}
    ${group('Ранее сохранённые результаты', rows.filter(row => row.isRetry == null).sort(byDate))}
  </details>`;
}

function results() {
  setView('results');
  const {questions, answers, variant, isRetry} = session;
  const total = questions.length;
  const wrong = questions.filter((q, i) => answers[i] !== q.correct);
  const correct = total - wrong.length;
  const skipped = answers.filter(answer => answer === null).length;
  const errors = wrong.length - skipped;
  const retryLabel = !errors ? 'Пройти пропущенные' : !skipped ? 'Повторить ошибки' : 'Повторить ошибки и пропуски';
  const subsetLabel = !errors ? 'Только пропущенные' : !skipped ? 'Только ошибки' : 'Ошибки и пропуски';
  const filterLabel = () => showAll ? subsetLabel : 'Все ответы';
  const title = isRetry ? 'Повторение завершено' : 'Тест завершён';
  if (!wrong.length) showAll = true;

  main.innerHTML = `
    ${warningSlot}
    <p class="eyebrow">${title}${variant ? ' · ' + variantLabel(variant) : ''}</p>
    <div class="result-banner">
      <div>
        <h1>${wrong.length ? 'Ваш результат' : 'Все ответы верны'}</h1>
        <p>${correct} верно · ${errors} ${plural(errors, 'ошибка', 'ошибки', 'ошибок')} · ${skipped} пропущено</p>
      </div>
      <div class="score" style="--score:${100 * correct / total}%"><span>${formatPercent(correct, total)}<small>%</small></span></div>
    </div>
    <div class="result-actions">
      ${wrong.length ? `<button class="primary" id="retry">${retryLabel} (${wrong.length})</button>` : ''}
      <button class="${wrong.length ? 'secondary' : 'primary'}" id="result-home">${variant ? 'К выбору варианта' : 'К выбору режима'}</button>
    </div>
    ${ranking()}
    <details class="review-details">
      <summary><h2>Разбор ответов</h2></summary>
      <div class="filter">
        <input type="search" id="review-search" aria-label="Номер или текст вопроса" placeholder="Номер или текст вопроса" autocomplete="off" aria-controls="review-list">
        ${wrong.length ? `<button class="secondary" id="filter" aria-controls="review-list">${filterLabel()}</button>` : ''}
      </div>
      <p id="review-status" class="muted" role="status"></p>
      <div id="review-list"></div>
    </details>`;

  $('#result-home').onclick = home;
  if (wrong.length) $('#retry').onclick = () => start(wrong, wrong.length, false, variant, true);

  const search = $('#review-search');
  const list = $('#review-list');
  const filter = $('#filter');
  function renderReview() {
    const query = (search.value || '').trim().toLowerCase();
    const number = /^\d+$/.test(query) ? Number(query) : null;
    let count = 0;
    list.innerHTML = questions.map((q, i) => {
      const answer = answers[i];
      const right = answer === q.correct;
      if (!showAll && right) return '';
      if (number !== null ? i + 1 !== number : !q.text.toLowerCase().includes(query)) return '';
      count++;
      return `<article class="review">
        <p class="q-meta">Вопрос ${i + 1} · ${answer === null ? 'Пропущен' : right ? 'Верно' : 'Ошибка'}</p>
        ${questionHeading(q.text, 'h3')}
        ${right ? '' : `<p class="wrong-text"><b>Ваш ответ:</b> <span class="answer-content">${answer === null ? 'Не выбран' : esc(q.options[answer])}</span></p>`}
        <p class="right-text"><b>Правильный ответ:</b> <span class="answer-content">${esc(q.options[q.correct])}</span></p>
        ${q.explanation ? `<p class="muted">${esc(q.explanation)}</p>` : ''}
      </article>`;
    }).join('');
    observeCode();
    $('#review-status').textContent = count
      ? `${showAll ? 'Все ответы' : subsetLabel} · ${count} из ${total}`
      : showAll || number !== null && (number < 1 || number > total)
        ? 'Вопрос не найден' : 'Совпадений нет. Проверьте «Все ответы».';
  }

  // Keep the controls in view even when a long review shrinks to a single match.
  function updateReview() {
    const toolbar = $('.review-details .filter');
    const pinned = toolbar.getBoundingClientRect().top <= 0;
    renderReview();
    if (pinned) toolbar.scrollIntoView({block: 'start', behavior: 'instant'});
  }
  search.oninput = updateReview;
  if (wrong.length) filter.onclick = () => {
    showAll = !showAll;
    filter.textContent = filterLabel();
    if (!showAll) search.value = '';
    updateReview();
  };
  renderReview();
}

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
  setView('loading');
  storageOK = write('practice-subject', subject);
  updateSubject();
  main.innerHTML = '<div class="load-state"><p class="muted" role="status">Загружаем вопросы…</p></div>';
  try{
    const response=await fetch(new URL(subjects[subject].file,document.baseURI),{cache:'no-cache'});
    if(!response.ok)throw Error('HTTP '+response.status);
    const data=await response.json();
    if(version!==loadVersion)return;
    bank=validateBank(data);
    home();
  }catch(error){
    if(version!==loadVersion)return;
    main.innerHTML='<div class="load-state" role="alert"><h1>Не удалось загрузить вопросы</h1><p class="muted">Проверьте соединение и попробуйте ещё раз.</p><button class="primary" id="reload">Повторить загрузку</button></div>';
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
  $('.brand img').src = 'assets/brand/session-ai.svg';
  setView('quiz');
  document.documentElement.dataset.subject = 'ai';
  document.title = 'Введение в ИИ — Сессия';
  $('meta[name="theme-color"]').content = '#17151a';
  main.innerHTML = '<p class="muted" role="status">Загружаем билеты…</p>';

  try {
    const { mountTrainer } = await import('./ai/trainer.js?v=session-2');
    main.replaceChildren($('#ai-trainer').content.cloneNode(true));
    mountTrainer(main);
  } catch (error) {
    main.innerHTML = '<div class="load-state" role="alert"><h1>Не удалось загрузить билеты</h1><button class="primary" id="reload">Повторить загрузку</button></div>';
    $('#reload').onclick = () => window.location.reload();
    console.error('AI trainer:', error);
  }
}

if (new URL(document.baseURI).searchParams.get('mode') === 'ai') {
  initAi();
} else {
  init();
}
