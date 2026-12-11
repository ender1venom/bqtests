import { aiAnswers, aiTickets } from './ticket-data.js';

const byId = (name) => document.getElementById(`ai-${name}`);
const ticketGrid = byId('ticket-grid');
const questionTabs = byId('question-tabs');
const questionHeading = byId('question');
const positionLabel = byId('position');
const progressLabel = byId('progress');
const progressBar = byId('progress-bar');
const keywordButton = byId('show-keywords');
const keywordPanel = byId('keywords');
const keywordList = byId('keyword-list');
const answerButton = byId('show-answer');
const answerPanel = byId('answer');
const answerText = byId('answer-text');
const sourceLink = byId('source');
const rating = byId('rating');
const previousButton = byId('back');
const nextButton = byId('next');
const reviewButton = byId('review-next');
const announcement = byId('announcement');

const storageKey = 'bqtests.ai-trainer.v1';
const answerPositions = new Map();
aiTickets.forEach(({ questions }, ticketIndex) => {
  questions.forEach(({ answerId }, questionIndex) => {
    if (!answerPositions.has(answerId)) answerPositions.set(answerId, { ticketIndex, questionIndex });
  });
});
const ratings = new Map();
let ticketIndex = 0;
let questionIndex = 0;

function restoreSession() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey));
    if (!saved) return;

    const savedTicket = aiTickets.findIndex(({ number }) => number === saved.ticket);
    if (savedTicket >= 0 && Number.isInteger(saved.question) && aiTickets[savedTicket].questions[saved.question - 1]) {
      ticketIndex = savedTicket;
      questionIndex = saved.question - 1;
    }

    for (const [answerId, status] of Object.entries(saved.ratings ?? {})) {
      if (answerPositions.has(answerId) && (status === 'remembered' || status === 'repeat')) {
        ratings.set(answerId, status);
      }
    }
  } catch {
    // The trainer can still be used when storage is unavailable.
  }
}

function saveSession() {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({
      ticket: aiTickets[ticketIndex].number,
      question: questionIndex + 1,
      ratings: Object.fromEntries(ratings),
    }));
  } catch {
    // Changes still take effect in the current page.
  }
}

function makeChoice(number, label, className, select) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = number;
  button.setAttribute('aria-label', `${label} ${number}`);
  button.addEventListener('click', select);
  return button;
}

function markChoice(button, current, status) {
  if (current) {
    button.setAttribute('aria-current', 'true');
  } else {
    button.removeAttribute('aria-current');
  }

  if (status) {
    button.dataset.status = status;
    button.setAttribute('aria-description', status === 'remembered' ? 'Запомнил' : 'На повторение');
  } else {
    delete button.dataset.status;
    button.removeAttribute('aria-description');
  }
}

function setKeywordsVisible(visible) {
  keywordPanel.hidden = !visible;
  keywordButton.setAttribute('aria-expanded', String(visible));
  keywordButton.textContent = visible ? 'Скрыть подсказку' : 'Опорные слова';
}

function setAnswerVisible(visible) {
  answerPanel.hidden = !visible;
  rating.hidden = !visible;
  answerButton.setAttribute('aria-expanded', String(visible));
  answerButton.textContent = visible ? 'Скрыть ответ' : 'Показать ответ';
  if (visible) setKeywordsVisible(true);
}

function firstUnresolvedQuestion(ticket) {
  return ticket.questions.findIndex(({ answerId }) => ratings.get(answerId) !== 'remembered');
}

function adjacentQuestion(direction) {
  const nextQuestionIndex = questionIndex + direction;
  if (aiTickets[ticketIndex].questions[nextQuestionIndex]) {
    return { ticketIndex, questionIndex: nextQuestionIndex };
  }

  const nextTicketIndex = ticketIndex + direction;
  const nextTicket = aiTickets[nextTicketIndex];
  if (!nextTicket) return null;

  return {
    ticketIndex: nextTicketIndex,
    questionIndex: direction === 1 ? 0 : nextTicket.questions.length - 1,
  };
}

function renderQuestion() {
  const ticket = aiTickets[ticketIndex];
  const question = ticket.questions[questionIndex];
  const answer = aiAnswers[question.answerId];

  setKeywordsVisible(false);
  setAnswerVisible(false);
  positionLabel.textContent = `Билет ${ticket.number} · Вопрос ${questionIndex + 1} из ${ticket.questions.length}`;
  questionHeading.textContent = question.title;
  answerText.textContent = answer.text;
  sourceLink.hidden = question.answerId !== '16.2';
  keywordList.replaceChildren(...answer.keywords.map((keyword) => {
    const item = document.createElement('li');
    item.textContent = keyword;
    return item;
  }));

  ticketButtons.forEach((button, index) => {
    const mastered = firstUnresolvedQuestion(aiTickets[index]) === -1;
    markChoice(button, index === ticketIndex, mastered ? 'remembered' : undefined);
  });

  questionTabs.replaceChildren(...ticket.questions.map(({ answerId }, index) => {
    const button = makeChoice(index + 1, 'Вопрос', 'ai-question-tab', () => selectQuestion(ticketIndex, index));
    markChoice(button, index === questionIndex, ratings.get(answerId));
    return button;
  }));

  const masteredCount = [...ratings.values()].filter((status) => status === 'remembered').length;
  const reviewCount = ratings.size - masteredCount;
  progressLabel.textContent = `${masteredCount} из ${answerPositions.size}`;
  progressBar.max = answerPositions.size;
  progressBar.value = masteredCount;
  reviewButton.hidden = reviewCount === 0;
  reviewButton.textContent = `Повторить сложное · ${reviewCount}`;
  previousButton.disabled = adjacentQuestion(-1) === null;
  nextButton.disabled = adjacentQuestion(1) === null;
}

function selectQuestion(nextTicketIndex, nextQuestionIndex, notice = '') {
  ticketIndex = nextTicketIndex;
  questionIndex = nextQuestionIndex;
  renderQuestion();
  saveSession();
  questionHeading.focus();
  announcement.textContent = [notice, positionLabel.textContent].filter(Boolean).join(' ');
}

function move(direction) {
  const target = adjacentQuestion(direction);
  if (target) selectQuestion(target.ticketIndex, target.questionIndex);
}

function pickAnotherTicket() {
  const alternatives = aiTickets.map((ticket, index) => ({
    index,
    firstUnresolved: firstUnresolvedQuestion(ticket),
  })).filter(({ index }) => index !== ticketIndex);
  const unfinished = alternatives.filter(({ firstUnresolved }) => firstUnresolved >= 0);
  const candidates = unfinished.length ? unfinished : alternatives;
  const target = candidates[Math.floor(Math.random() * candidates.length)];
  if (target) selectQuestion(target.index, Math.max(0, target.firstUnresolved));
}

function reviewMarkedAnswer() {
  const marked = [...answerPositions.keys()].filter((answerId) => ratings.get(answerId) === 'repeat');
  const current = aiTickets[ticketIndex].questions[questionIndex].answerId;
  const next = (marked.indexOf(current) + 1) % marked.length;
  const target = answerPositions.get(marked[next]);
  if (target) selectQuestion(target.ticketIndex, target.questionIndex);
}

function rateAnswer(status) {
  if (answerPanel.hidden) return;

  const { answerId } = aiTickets[ticketIndex].questions[questionIndex];
  ratings.set(answerId, status);
  const notice = status === 'remembered' ? 'Отмечено «Запомнил».' : 'Отмечено «На повторение».';
  const next = adjacentQuestion(1);
  if (next) {
    selectQuestion(next.ticketIndex, next.questionIndex, notice);
    return;
  }

  const firstUnfinished = aiTickets.findIndex((ticket) => firstUnresolvedQuestion(ticket) >= 0);
  if (firstUnfinished >= 0) {
    selectQuestion(firstUnfinished, firstUnresolvedQuestion(aiTickets[firstUnfinished]), notice);
  } else {
    selectQuestion(ticketIndex, questionIndex, `${notice} Все ответы запомнены.`);
  }
}

const ticketButtons = aiTickets.map(({ number }, index) => (
  makeChoice(number, 'Билет', 'ai-ticket-button', () => selectQuestion(index, 0))
));
ticketGrid.replaceChildren(...ticketButtons);

byId('random').addEventListener('click', pickAnotherTicket);
reviewButton.addEventListener('click', reviewMarkedAnswer);
keywordButton.addEventListener('click', () => setKeywordsVisible(keywordPanel.hidden));
answerButton.addEventListener('click', () => setAnswerVisible(answerPanel.hidden));
byId('repeat').addEventListener('click', () => rateAnswer('repeat'));
byId('remember').addEventListener('click', () => rateAnswer('remembered'));
previousButton.addEventListener('click', () => move(-1));
nextButton.addEventListener('click', () => move(1));

restoreSession();
renderQuestion();
document.documentElement.dataset.aiReady = 'true';
