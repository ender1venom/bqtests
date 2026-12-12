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

  const cardStatus = document.createElement('span');
  cardStatus.className = 'ai-card-status';
  positionLabel.after(cardStatus);
  progressLabel.parentElement.title = 'Один и тот же ответ в разных билетах учитывается один раз';
  const warning = document.createElement('div');
  warning.className = 'ai-save-warning';
  warning.setAttribute('role', 'alert');
  warning.hidden = true;
  const retrySave = document.createElement('button');
  retrySave.type = 'button';
  retrySave.className = 'secondary';
  retrySave.textContent = 'Сохранить ещё раз';
  warning.append('Прогресс не сохранён. Новые отметки исчезнут при перезагрузке.', retrySave);
  progressBar.before(warning);

  // Older sessions combined the cursor and all ratings. Read that snapshot as
  // a fallback, but never rewrite another tab's answers when changing cards.
  const legacyKey = 'bqtests.ai-trainer.v1';
  const positionKey = legacyKey + '.position';
  const ratingPrefix = legacyKey + '.rating.';
  const answerPositions = new Map();
  aiTickets.forEach(({ number, questions }) => {
    questions.forEach(({ answerId }, index) => {
      if (!answerPositions.has(answerId)) answerPositions.set(answerId, { ticket: number, question: index + 1 });
    });
  });
  const ratings = new Map();
  const pending = new Set();
  let ticketIndex = 0;
  let questionIndex = 0;
  let reviewing = false;

  function currentId() {
    return aiTickets[ticketIndex].questions[questionIndex].answerId;
  }

  function locate(saved) {
    if (!Number.isInteger(saved?.question)) return null;
    const index = aiTickets.findIndex(({ number }) => number === saved.ticket);
    const question = aiTickets[index]?.questions[saved.question - 1];
    return question && { ticketIndex: index, questionIndex: saved.question - 1, answerId: question.answerId };
  }

  function readValue(key) {
    const raw = localStorage.getItem(key);
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function loadProgress(restorePosition = false) {
    try {
      const legacy = readValue(legacyKey);
      for (const [id, fallback] of answerPositions) {
        if (pending.has(id)) continue;
        const record = readValue(ratingPrefix + id);
        const valid = locate(record)?.answerId === id && ['remembered', 'repeat'].includes(record.status);
        const status = legacy?.ratings?.[id];
        if (valid) ratings.set(id, record);
        else if (status === 'remembered' || status === 'repeat') ratings.set(id, { ...fallback, status });
        else ratings.delete(id);
      }
      if (restorePosition) {
        const saved = readValue(positionKey);
        const position = locate(saved) || locate(legacy);
        if (position) {
          ticketIndex = position.ticketIndex;
          questionIndex = position.questionIndex;
          reviewing = saved?.reviewing === true;
        }
      }
    } catch {
      warning.hidden = false;
    }
  }

  function saveSession() {
    try {
      for (const id of pending) {
        localStorage.setItem(ratingPrefix + id, JSON.stringify(ratings.get(id)));
        pending.delete(id);
      }
      localStorage.setItem(positionKey, JSON.stringify({
        ticket: aiTickets[ticketIndex].number,
        question: questionIndex + 1,
        reviewing,
      }));
      if (!warning.hidden) {
        warning.hidden = true;
        syncProgress();
      }
    } catch {
      warning.hidden = false;
    }
  }

  function syncProgress() {
    loadProgress();
    renderProgress();
  }

  window.addEventListener('storage', ({ key }) => {
    if (key === null || key === legacyKey || key.startsWith(ratingPrefix)) syncProgress();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) syncProgress();
  });
  retrySave.addEventListener('click', () => {
    saveSession();
    if (warning.hidden) {
      announcement.textContent = 'Прогресс сохранён.';
      ticketToggle.focus({ preventScroll: true });
    }
  });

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
    return ticket.questions.findIndex(({ answerId }) => ratings.get(answerId)?.status !== 'remembered');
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

    previousButton.disabled = adjacentQuestion(-1) === null;
    nextButton.disabled = adjacentQuestion(1) === null;
    renderProgress();
  }

  function renderProgress() {
    ticketButtons.forEach((button, index) => {
      const mastered = firstUnresolvedQuestion(aiTickets[index]) === -1;
      markTicket(button, index === ticketIndex, mastered);
    });

    const masteredCount = [...ratings.values()].filter(({ status }) => status === 'remembered').length;
    const reviewCount = ratings.size - masteredCount;
    progressLabel.textContent = `${masteredCount} из ${answerPositions.size}`;
    progressBar.max = answerPositions.size;
    progressBar.value = masteredCount;
    const current = ratings.get(currentId());
    if (current?.status !== 'repeat') reviewing = false;
    let status = '';
    if (masteredCount === answerPositions.size) status = 'Все ответы запомнены';
    else if (current) {
      status = current.status === 'remembered' ? 'Запомнено' : 'На повторении';
      if (reviewing) status = `Повторение · осталось ${reviewCount}`;
      else if (current.ticket !== aiTickets[ticketIndex].number) status += ` · общий ответ с билетом ${current.ticket}`;
    }
    cardStatus.textContent = status;
    cardStatus.hidden = !status;
    reviewButton.hidden = reviewCount === 0;
    reviewButton.textContent = `Повторить сложное · ${reviewCount}`;
    fitTicketMenu();
  }

  function selectQuestion(nextTicketIndex, nextQuestionIndex, notice = '', review = false) {
    ticketPicker.open = false;
    reviewing = review;
    ticketIndex = nextTicketIndex;
    questionIndex = nextQuestionIndex;
    renderQuestion();
    saveSession();
    questionHeading.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (questionHeading.getBoundingClientRect().top + 72 > window.innerHeight) {
      root.querySelector('.ai-stage').scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    const position = `${ticketNumber.textContent} · ${positionLabel.textContent}`;
    announcement.textContent = [notice, position, cardStatus.textContent].filter(Boolean).join(' ');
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

  function nextReview(skipCurrent = false) {
    const queue = [...ratings.values()]
      .filter(({ status }) => status === 'repeat')
      .sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0));
    if (!queue.length) return null;
    const current = queue.indexOf(ratings.get(currentId()));
    return locate(queue[skipCurrent ? (current + 1) % queue.length : 0]);
  }

  function rateAnswer(status) {
    if (answerPanel.hidden) return;

    const id = currentId();
    const wasRemembered = ratings.get(id)?.status === 'remembered';
    ratings.set(id, {
      ticket: aiTickets[ticketIndex].number,
      question: questionIndex + 1,
      status,
      queuedAt: Date.now(),
    });
    pending.add(id);
    const notice = status === 'remembered' ? 'Отмечено «Запомнил».' : 'Отмечено «На повторение».';
    if (reviewing) {
      const target = nextReview();
      if (target) {
        selectQuestion(target.ticketIndex, target.questionIndex, notice, true);
        return;
      }
    }
    if (!wasRemembered && ratings.size === answerPositions.size && [...ratings.values()].every(item => item.status === 'remembered')) {
      selectQuestion(ticketIndex, questionIndex, notice);
      return;
    }
    const next = adjacentQuestion(1);
    if (next) {
      selectQuestion(next.ticketIndex, next.questionIndex, notice);
      return;
    }

    const firstUnfinished = aiTickets.findIndex((ticket) => firstUnresolvedQuestion(ticket) >= 0);
    if (firstUnfinished >= 0) {
      selectQuestion(firstUnfinished, firstUnresolvedQuestion(aiTickets[firstUnfinished]), notice);
    } else {
      selectQuestion(ticketIndex, questionIndex, notice);
    }
  }

  const ticketButtons = aiTickets.map(({ number }, index) => (
    makeTicketButton(number, () => selectQuestion(index, 0))
  ));
  ticketGrid.replaceChildren(...ticketButtons);

  const menu = ticketPicker.querySelector('.ai-ticket-menu');
  function fitTicketMenu() {
    if (!ticketPicker.open) return;
    const bottom = menu.getBoundingClientRect().bottom;
    const excess = bottom + 8 - window.innerHeight;
    if (excess > 0) window.scrollBy({ top: excess, behavior: 'instant' });
  }
  ticketPicker.addEventListener('toggle', fitTicketMenu);
  window.addEventListener('resize', fitTicketMenu);
  document.addEventListener('focusin', (event) => {
    if (ticketPicker.open && !ticketPicker.contains(event.target)) ticketPicker.open = false;
  });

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
  reviewButton.addEventListener('click', () => {
    const target = nextReview(reviewing);
    if (target) selectQuestion(target.ticketIndex, target.questionIndex, '', true);
  });

  function revealStart(panel) {
    if (panel.hidden) return;
    const rect = panel.getBoundingClientRect();
    if (rect.top + 64 > window.innerHeight) {
      const reveal = Math.min(180, rect.height, window.innerHeight / 2);
      window.scrollBy({ top: rect.top + reveal + 16 - window.innerHeight, behavior: 'instant' });
    }
  }

  keywordButton.addEventListener('click', () => {
    setKeywordsVisible(keywordPanel.hidden);
    revealStart(keywordPanel);
  });
  answerButton.addEventListener('click', () => {
    setAnswerVisible(answerPanel.hidden);
    revealStart(answerPanel);
  });
  byId('repeat').addEventListener('click', () => rateAnswer('repeat'));
  byId('remember').addEventListener('click', () => rateAnswer('remembered'));
  previousButton.addEventListener('click', () => move(-1));
  nextButton.addEventListener('click', () => move(1));

  loadProgress(true);
  renderQuestion();
}
