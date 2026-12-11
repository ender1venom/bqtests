const slider = document.querySelector('#lecture-range');
const count = document.querySelector('#lecture-count');
const title = document.querySelector('#lecture-title');
const body = document.querySelector('#lecture-body');
const status = document.querySelector('#lecture-status');
const panel = document.querySelector('#translation');
const source = document.querySelector('#translation-source');
const translated = document.querySelector('#translation-text');
const translateSentence = document.querySelector('#translation-sentence');
const close = document.querySelector('#translation-close');
const reader = document.querySelector('.lecture');
const wordPattern = /\bC(?:\+\+|#)|[\p{L}\p{N}]+(?:[’'‑-][\p{L}\p{N}]+)*/gu;
const latin = /\p{Script=Latin}/u;
const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const sentenceData = new WeakMap();
const wordData = new WeakMap();

let dictionary;
let lectures;
let currentWord;
let focusedWord;
let visibleWords = [];
let activeMarks = [];
let selectionTimer;
let panelMotion;

function wordKey(word) {
  return word.toLowerCase().replaceAll('’', "'").replaceAll('‑', '-');
}

function makeElement(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function appendSentences(parent, sentences) {
  for (const [original, translation] of sentences) {
    const sentence = makeElement('span');
    sentence.className = 'sentence';
    sentenceData.set(sentence, {original, translation});
    let end = 0;
    for (const match of original.matchAll(wordPattern)) {
      const word = match[0];
      const key = wordKey(word);
      const meaning = latin.test(word) && Object.hasOwn(dictionary, key) ? dictionary[key] : null;
      if (!meaning) continue;
      sentence.append(original.slice(end, match.index));
      const token = makeElement('span', word);
      token.className = 'word';
      token.tabIndex = -1;
      token.setAttribute('role', 'button');
      wordData.set(token, {word, meaning, index: visibleWords.length});
      visibleWords.push(token);
      sentence.append(token);
      end = match.index + word.length;
    }
    sentence.append(original.slice(end));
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

function setFocusedWord(word) {
  if (focusedWord) focusedWord.tabIndex = -1;
  if (word) word.tabIndex = 0;
  focusedWord = word;
}

function clearMarks() {
  for (const mark of activeMarks) mark.classList.remove('is-active');
  activeMarks = [];
}

function hideTranslation() {
  clearMarks();
  currentWord = null;
  panelMotion?.cancel();
  panel.hidden = true;
}

function showTranslation(original, translation, marks, word = null) {
  clearMarks();
  currentWord = word;
  activeMarks = marks;
  for (const mark of marks) mark.classList.add('is-active');
  source.textContent = original;
  translated.textContent = translation;
  translateSentence.hidden = !word;
  panel.hidden = false;
  panel.scrollTop = 0;
  panelMotion?.cancel();
  if (!prefersReducedMotion.matches) {
    panelMotion = panel.animate([
      {opacity: 0, transform: 'translateY(8px)'},
      {opacity: 1, transform: 'translateY(0)'},
    ], {duration: 200, easing: 'cubic-bezier(.2,.75,.25,1)'});
  }
}

function openWord(word) {
  const data = wordData.get(word);
  if (!data) return;
  setFocusedWord(word);
  showTranslation(data.word, data.meaning, [word], word);
}

function openSentences(sentences) {
  const parts = sentences.map(sentence => sentenceData.get(sentence));
  showTranslation(
    parts.map(part => part.original.trim()).join(' '),
    parts.map(part => part.translation).join('\n\n'),
    sentences,
  );
}

function selectedSentences() {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) return [];
  const range = selection.getRangeAt(0);
  if (!reader.contains(range.startContainer) || !reader.contains(range.endContainer)) return [];
  return [...reader.querySelectorAll('.sentence')].filter(sentence => range.intersectsNode(sentence));
}

function renderLecture(index, {updateUrl = true, scroll = true} = {}) {
  window.getSelection()?.removeAllRanges();
  hideTranslation();
  const lecture = lectures[index - 1];
  visibleWords = [];
  const content = document.createDocumentFragment();
  title.replaceChildren();
  appendSentences(title, lecture.title);
  appendBlocks(content, lecture.blocks);
  body.replaceChildren(content);
  setFocusedWord(visibleWords[0]);
  slider.value = index;
  slider.setAttribute('aria-valuetext', `${index} из ${lectures.length}`);
  count.value = `${index} / ${lectures.length}`;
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

reader.addEventListener('click', event => {
  const word = event.target.closest('.word');
  if (word && !selectedSentences().length) openWord(word);
});

reader.addEventListener('keydown', event => {
  const word = event.target.closest('.word');
  if (!word) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    openWord(word);
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    const index = wordData.get(word).index + (event.key === 'ArrowRight' ? 1 : -1);
    const next = visibleWords[index];
    if (next) {
      setFocusedWord(next);
      next.focus();
    }
  }
});

document.addEventListener('selectionchange', () => {
  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    const sentences = selectedSentences();
    if (sentences.length) openSentences(sentences);
  }, 120);
});

translateSentence.addEventListener('click', () => {
  const word = currentWord;
  if (word) {
    openSentences([word.closest('.sentence')]);
    close.focus({preventScroll: true});
  }
});

close.addEventListener('click', () => {
  const word = currentWord;
  window.getSelection()?.removeAllRanges();
  hideTranslation();
  (word || focusedWord)?.focus({preventScroll: true});
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) close.click();
});

slider.addEventListener('input', () => {
  if (lectures) renderLecture(Number(slider.value));
});

window.addEventListener('hashchange', () => {
  if (lectures) renderLecture(indexFromHash(), {updateUrl: false});
});

async function loadLectures() {
  slider.disabled = true;
  try {
    const response = await fetch('data/lectures.json');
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
