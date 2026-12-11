import { aiAnswers, aiTickets } from './ticket-data.js';

export function mountTrainer(root) {
  const byId = (name) => root.querySelector(`#ai-${name}`);
  const ticketPicker = byId('ticket-picker');
  const ticketToggle = byId('ticket-toggle');
  const ticketNumber = byId('ticket-number');
  const ticketGrid = byId('ticket-grid');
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

  function makeTicketButton(number, select) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ai-ticket-button';
    button.textContent = number;
    button.setAttribute('aria-label', `Билет ${number}`);
    button.addEventListener('click', select);
    return button;
  }

  function markTicket(button, current, mastered) {
    button.classList.toggle('current', current);
    if (current) {
      button.setAttribute('aria-current', 'true');
    } else {
      button.removeAttribute('aria-current');
    }

    if (mastered) {
      button.dataset.status = 'remembered';
      button.setAttribute('aria-description', 'Все ответы запомнены');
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
    ticketNumber.textContent = `Билет ${ticket.number}`;
    positionLabel.textContent = `Вопрос ${questionIndex + 1} из ${ticket.questions.length}`;
    questionHeading.textContent = question.title;
    answerText.textContent = answer.text;
    sourceLink.hidden = question.answerId !== '16.2';
    keywordList.textContent = answer.keywords.join(' · ');

    ticketButtons.forEach((button, index) => {
      const mastered = firstUnresolvedQuestion(aiTickets[index]) === -1;
      markTicket(button, index === ticketIndex, mastered);
    });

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
    ticketPicker.open = false;
    ticketIndex = nextTicketIndex;
    questionIndex = nextQuestionIndex;
    renderQuestion();
    saveSession();
    questionHeading.focus();
    const position = `${ticketNumber.textContent} · ${positionLabel.textContent}`;
    announcement.textContent = [notice, position].filter(Boolean).join(' ');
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
    makeTicketButton(number, () => selectQuestion(index, 0))
  ));
  ticketGrid.replaceChildren(...ticketButtons);

  document.addEventListener('click', (event) => {
    if (ticketPicker.open && !ticketPicker.contains(event.target)) ticketPicker.open = false;
  }, { capture: true });
  document.addEventListener('keydown', (event) => {
    if (ticketPicker.open && event.key === 'Escape') {
      event.preventDefault();
      ticketPicker.open = false;
      ticketToggle.focus();
    }
  });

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
}
