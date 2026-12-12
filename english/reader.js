const slider = document.querySelector('#lecture-range');
const jumpForm = document.querySelector('#lecture-jump-form');
const lectureNumber = document.querySelector('#lecture-number');
const count = document.querySelector('#lecture-count');
const previousLecture = document.querySelector('#lecture-prev');
const nextLecture = document.querySelector('#lecture-next');
const title = document.querySelector('#lecture-title');
const body = document.querySelector('#lecture-body');
const status = document.querySelector('#lecture-status');
const sentenceAction = document.querySelector('#sentence-action');
const announcement = document.querySelector('#translation-announcement');
const reader = document.querySelector('.lecture');
const toolbar = document.querySelector('.lecture-toolbar');
const subject = new URLSearchParams(location.search).get('subject');
if (['databases', 'analysis', 'variants'].includes(subject)) {
  document.querySelector('.lecture-brand').href = '../?subject=' + subject;
}
const wordPattern = /\bC(?:\+\+|#)|[\p{L}\p{N}]+(?:[’'‑-][\p{L}\p{N}]+)*/gu;
const latin = /\p{Script=Latin}/u;
const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const sentenceData = new WeakMap();
const wordData = new WeakMap();
const motion = new WeakMap();
const targetSelector = '.sentence-original:not([hidden]) .word, .sentence-translation:not([hidden])';

let dictionary;
let lectures;
let activeIndex;
let focusedTarget;
let actionWord;
let selectedForTranslation = [];
let selectingWithPointer = false;

function wordKey(word) {
  return word.toLowerCase().replaceAll('’', "'").replaceAll('‑', '-');
}

function makeElement(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function appendSentences(parent, sentences) {
  for (const [rawSource, rawTranslation] of sentences) {
    // These Word list markers come from the Symbol font's private-use area.
    const source = rawSource.replace(/^\uF0B7/u, '•');
    const translation = rawTranslation.replace(/^\uF0B7/u, '•');
    const sentence = makeElement('span');
    sentence.className = 'sentence';
    const original = makeElement('span');
    original.className = 'sentence-original';
    const text = source.trim();
    const replacement = makeElement('span', translation);
    replacement.className = 'sentence-translation';
    replacement.lang = 'ru';
    replacement.tabIndex = -1;
    replacement.hidden = true;
    replacement.setAttribute('role', 'button');
    sentenceData.set(sentence, {original, replacement, text});

    let end = 0;
    for (const match of text.matchAll(wordPattern)) {
      const word = match[0];
      const key = wordKey(word);
      const meaning = latin.test(word) && Object.hasOwn(dictionary, key) ? dictionary[key] : null;
      if (!meaning) continue;
      original.append(text.slice(end, match.index));
      const token = makeElement('span', word);
      token.className = 'word';
      token.tabIndex = -1;
      token.setAttribute('role', 'button');
      wordData.set(token, {word, meaning});
      original.append(token);
      end = match.index + word.length;
    }
    original.append(text.slice(end));
    sentence.append(source.slice(0, source.length - source.trimStart().length));
    sentence.append(original, replacement, source.slice(source.trimEnd().length));
    parent.append(sentence);
  }
}

function renderList(block) {
  const list = makeElement(block.ordered ? 'ol' : 'ul');
  if (block.ordered) {
    if (block.start !== undefined) list.start = block.start;
    if (block.marker) list.type = block.marker;
  }
  for (const child of block.items) {
    const item = makeElement('li');
    appendBlocks(item, child);
    list.append(item);
  }
  return list;
}

function renderTable(block) {
  const frame = makeElement('div');
  frame.className = 'lecture-table';
  const table = makeElement('table');
  function appendRow(group, cells, tag) {
    const row = group.insertRow();
    for (const blocks of cells) {
      const cell = makeElement(tag);
      if (tag === 'th') cell.scope = 'col';
      appendBlocks(cell, blocks);
      row.append(cell);
    }
  }
  if (block.head.length) appendRow(table.createTHead(), block.head, 'th');
  const tableBody = table.createTBody();
  for (const cells of block.rows) appendRow(tableBody, cells, 'td');
  frame.append(table);
  return frame;
}

function renderFigure(block) {
  const figure = makeElement('figure');
  const image = makeElement('img');
  image.src = block.src;
  image.alt = block.alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  figure.append(image);
  if (block.caption) {
    const caption = makeElement('figcaption');
    appendSentences(caption, block.caption);
    figure.append(caption);
  }
  return figure;
}

function appendBlocks(parent, blocks) {
  const tagByType = {paragraph: 'p', heading: 'h2', quote: 'blockquote', code: 'pre'};
  for (const block of blocks) {
    if (block.type === 'figure') {
      parent.append(renderFigure(block));
    } else if (block.type === 'list') {
      parent.append(renderList(block));
    } else if (block.type === 'table') {
      parent.append(renderTable(block));
    } else {
      const node = makeElement(tagByType[block.type] || 'p');
      appendSentences(node, block.text);
      parent.append(node);
    }
  }
}

function setFocusedTarget(target) {
  if (focusedTarget) focusedTarget.tabIndex = -1;
  if (target) target.tabIndex = 0;
  focusedTarget = target;
}

function setSentenceAction(sentences = [], word = null) {
  actionWord = word;
  selectedForTranslation = sentences;
  sentenceAction.hidden = !sentences.length;
  if (!sentences.length) return;
  const label = sentences.length === 1 ? 'Перевести предложение' : 'Перевести предложения';
  sentenceAction.textContent = label;
  sentenceAction.setAttribute('aria-label', label);
  sentenceAction.title = label;
}

function keepVisible(element) {
  const bounds = element.getBoundingClientRect();
  const top = toolbar.getBoundingClientRect().bottom + 8;
  const bottom = sentenceAction.hidden ? innerHeight - 8 : sentenceAction.getBoundingClientRect().top - 30;
  if (bounds.top < top || bounds.height > bottom - top) {
    window.scrollBy(0, Math.floor(bounds.top - top));
  } else if (bounds.bottom > bottom) {
    window.scrollBy(0, Math.ceil(bounds.bottom - bottom));
  }
}

function reveal(element) {
  motion.get(element)?.cancel();
  if (prefersReducedMotion.matches) return;
  motion.set(element, element.animate([
    { opacity: 0.15, filter: 'blur(3px)' },
    { opacity: 1, filter: 'blur(0)' },
  ], {duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)'}));
}

function toggleWord(token) {
  const {word, meaning} = wordData.get(token);
  const showRussian = token.lang !== 'ru';
  setFocusedTarget(token);
  token.textContent = showRussian ? meaning : word;
  if (showRussian) {
    token.lang = 'ru';
    setSentenceAction([token.closest('.sentence')], token);
  } else {
    token.removeAttribute('lang');
    setSentenceAction();
  }
  keepVisible(token);
  announcement.lang = showRussian ? 'ru' : 'en';
  announcement.textContent = token.textContent;
  reveal(token);
}

function translateSentences(sentences) {
  if (!sentences.length) return;
  setSentenceAction();
  window.getSelection()?.removeAllRanges();
  const results = [];
  for (const sentence of sentences) {
    const {original, replacement} = sentenceData.get(sentence);
    original.hidden = true;
    replacement.hidden = false;
    results.push(replacement.textContent);
    reveal(replacement);
  }
  const first = sentenceData.get(sentences[0]).replacement;
  setFocusedTarget(first);
  first.focus({preventScroll: true});
  keepVisible(first);
  announcement.lang = 'ru';
  announcement.textContent = results.join(' ');
}

function restoreSentence(replacement) {
  setSentenceAction();
  const {original, text} = sentenceData.get(replacement.closest('.sentence'));
  replacement.hidden = true;
  for (const token of original.querySelectorAll('.word[lang="ru"]')) {
    token.textContent = wordData.get(token).word;
    token.removeAttribute('lang');
  }
  original.hidden = false;
  const firstWord = original.querySelector('.word');
  if (firstWord) {
    setFocusedTarget(firstWord);
    firstWord.focus({preventScroll: true});
    keepVisible(firstWord);
  } else {
    setFocusedTarget(reader.querySelector(targetSelector));
  }
  announcement.lang = 'en';
  announcement.textContent = text;
  reveal(original);
}

function selectedSentences() {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) return [];
  const range = selection.getRangeAt(0);
  if (!reader.contains(range.startContainer) || !reader.contains(range.endContainer)) return [];

  return [...reader.querySelectorAll('.sentence-original:not([hidden])')]
    .filter(original => range.intersectsNode(original))
    .map(original => original.parentElement);
}

function updateSelectionAction() {
  if (selectingWithPointer || document.activeElement === sentenceAction) return;
  const sentences = selectedSentences();
  if (sentences.length || !actionWord) setSentenceAction(sentences);
}

function renderLecture(index, {updateUrl = true, scroll = true} = {}) {
  window.getSelection()?.removeAllRanges();
  setSentenceAction();
  announcement.textContent = '';
  const lecture = lectures[index - 1];
  const content = document.createDocumentFragment();
  title.replaceChildren();
  appendSentences(title, lecture.title);
  appendBlocks(content, lecture.blocks);
  body.replaceChildren(content);
  setFocusedTarget(reader.querySelector(targetSelector));
  activeIndex = index;
  slider.value = index;
  slider.setAttribute('aria-valuetext', `${index} из ${lectures.length}`);
  lectureNumber.value = index;
  count.textContent = `/${lectures.length}`;
  previousLecture.disabled = index === 1;
  nextLecture.disabled = index === lectures.length;
  document.title = `${lecture.title.map(([text]) => text).join('').trim()} · Лекции по английскому`;
  if (updateUrl) {
    const url = new URL(location.href);
    url.hash = `lecture-${index}`;
    history.replaceState(null, '', url);
  }
  if (scroll) window.scrollTo({top: 0, behavior: 'instant'});
}

function indexFromHash() {
  const index = Number(location.hash.match(/^#lecture-(\d+)$/)?.[1]);
  return index >= 1 && index <= lectures.length ? index : 1;
}

function goToLecture(index, options) {
  if (!activeIndex) return;
  if (index !== activeIndex && index >= 1 && index <= lectures.length) {
    renderLecture(index, options);
  } else {
    lectureNumber.value = activeIndex;
  }
}

function commitLectureNumber() {
  const value = lectureNumber.value.trim();
  goToLecture(/^\d+$/.test(value) ? Number(value) : NaN);
}

function activateTarget(target) {
  if (wordData.has(target)) toggleWord(target);
  else restoreSentence(target);
}

reader.addEventListener('click', event => {
  const target = event.target.closest('.word, .sentence-translation');
  if (target && window.getSelection()?.isCollapsed) activateTarget(target);
});

reader.addEventListener('keydown', event => {
  const target = event.target.closest('.word, .sentence-translation');
  if (!target) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    activateTarget(target);
  } else if (!event.shiftKey && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
    event.preventDefault();
    const targets = [...reader.querySelectorAll(targetSelector)];
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = targets[targets.indexOf(target) + step];
    if (next) {
      setSentenceAction();
      setFocusedTarget(next);
      next.focus();
      keepVisible(next);
    }
  }
});

reader.addEventListener('pointerdown', event => {
  if (event.pointerType === 'touch' || event.button !== 0) return;
  selectingWithPointer = true;
});

function finishSelection() {
  if (!selectingWithPointer) return;
  selectingWithPointer = false;
  updateSelectionAction();
}

window.addEventListener('pointerup', finishSelection);
window.addEventListener('pointercancel', finishSelection);
window.addEventListener('blur', finishSelection);
document.addEventListener('selectionchange', updateSelectionAction);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !sentenceAction.hidden) {
    if (document.activeElement === sentenceAction) focusedTarget?.focus();
    setSentenceAction();
  }
});
document.addEventListener('pointerdown', event => {
  if (!sentenceAction.contains(event.target)) setSentenceAction();
});
window.addEventListener('scroll', () => {
  if (!actionWord) return;
  const bounds = actionWord.getBoundingClientRect();
  if (bounds.bottom < toolbar.getBoundingClientRect().bottom || bounds.top > innerHeight) {
    setSentenceAction();
  }
});
// Let users copy the selection until they explicitly choose translation.
sentenceAction.addEventListener('pointerdown', event => event.preventDefault());
sentenceAction.addEventListener('click', () => translateSentences(selectedForTranslation));

slider.addEventListener('input', () => {
  goToLecture(Number(slider.value));
});

jumpForm.addEventListener('submit', (event) => {
  event.preventDefault();
  commitLectureNumber();
});
lectureNumber.addEventListener('blur', commitLectureNumber);
lectureNumber.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && activeIndex) {
    event.preventDefault();
    lectureNumber.value = activeIndex;
  }
});
for (const [button, direction] of [[previousLecture, -1], [nextLecture, 1]]) {
  // Leave blur to ordinary clicks and Tab. An arrow commits a pending edit only once.
  button.addEventListener('mousedown', event => {
    if (document.activeElement === lectureNumber) event.preventDefault();
  });
  button.addEventListener('click', () => {
    if (lectureNumber.value.trim() !== String(activeIndex)) commitLectureNumber();
    else goToLecture(activeIndex + direction);
    lectureNumber.blur();
  });
}

window.addEventListener('hashchange', () => {
  if (activeIndex) goToLecture(indexFromHash(), {updateUrl: false});
});

async function loadLectures() {
  for (const control of [slider, lectureNumber, previousLecture, nextLecture]) control.disabled = true;
  try {
    const response = await fetch('data/lectures.json', {cache: 'no-cache'});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.lectures) || data.lectures.length !== 15 || !data.dictionary) {
      throw new Error('Lecture data is incomplete');
    }
    dictionary = data.dictionary;
    lectures = data.lectures;
    renderLecture(indexFromHash(), {updateUrl: false, scroll: false});
    status.textContent = '';
    slider.disabled = false;
    lectureNumber.disabled = false;
  } catch (error) {
    status.textContent = 'Не удалось загрузить лекции.';
    const retry = makeElement('button', 'Повторить');
    retry.type = 'button';
    retry.className = 'retry';
    status.after(retry);
    retry.addEventListener('click', () => {
      retry.remove();
      status.textContent = 'Загрузка лекции…';
      loadLectures();
    }, {once: true});
    console.error(error);
  }
}

loadLectures();
