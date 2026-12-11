const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const bankPath = 'questions-variants.json';
const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
const coreSource = fs.readFileSync('core.js', 'utf8');
const appSource = fs.readFileSync('app.js', 'utf8');
const sessionKey = 'practice-session-variants';
const ids = new Set();

assert.deepEqual(bank.variants.map(variant => variant.id), ['1', '2', '3']);
for (const variant of bank.variants) {
  assert.equal(variant.questions.length, 40);
  for (const question of variant.questions) {
    assert.equal(typeof question.id, 'string');
    assert.ok(!ids.has(question.id), `Duplicate question ID: ${question.id}`);
    ids.add(question.id);
    assert.ok(question.text.trim());
    assert.equal(question.options.length, 5);
    assert.ok(question.options.every(option => option.trim()));
    assert.ok(Number.isInteger(question.correct));
    assert.ok(question.options[question.correct]);
  }
}

function assertVariantSession(session, variant) {
  assert.equal(session.variant, variant.id);
  assert.equal(session.answers.length, 40);
  const original = new Map(variant.questions.map(question => [question.id, question]));
  const questionIds = session.questions.map(question => question.id);
  assert.deepEqual(questionIds.slice().sort(), [...original.keys()].sort());
  assert.notDeepEqual(questionIds, [...original.keys()], 'The question order must be shuffled');
  for (const question of session.questions) {
    const source = original.get(question.id);
    assert.equal(question.text, source.text);
    assert.deepEqual(question.options.slice().sort(), source.options.slice().sort());
    assert.equal(question.options[question.correct], source.options[source.correct]);
  }
}

async function openPage(random, storage = new Map()) {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {
        dataset: {},
        innerHTML: '',
        focus() {},
        close() {},
        showModal() {},
        setAttribute(name, value) { this[name] = value; },
      });
    }
    return elements.get(selector);
  }

  const document = {
    querySelector: element,
    querySelectorAll(selector) {
      const dataName = selector.slice(1, -1);
      if (!dataName.startsWith('data-')) return [];
      const datasetKey = dataName.slice(5).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
      const pattern = new RegExp(`\\b${dataName}="([^"]+)"`, 'g');
      return Array.from(element('#main').innerHTML.matchAll(pattern), ([, value]) => {
        const button = element(`[${dataName}="${value}"]`);
        button.dataset[datasetKey] = value;
        return button;
      });
    },
    baseURI: 'http://localhost/bqtests/?subject=variants',
    body: {dataset: {}},
    documentElement: {dataset: {}},
  };
  const requests = [];
  const errors = [];
  const context = vm.createContext({
    document,
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
    fetch: async url => {
      requests.push(url.pathname);
      return {ok: true, json: async () => bank};
    },
    URL,
    console: {error: (...args) => errors.push(args)},
    confirm: () => true,
    scrollTo() {},
    history: {replaceState() {}},
    random,
  });
  vm.runInContext('globalThis.window = globalThis; Math.random = () => random;', context);
  vm.runInContext(coreSource, context);
  vm.runInContext(appSource, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, [`/bqtests/${bankPath}`]);
  assert.equal(document.documentElement.dataset.subject, 'variants');
  return {
    storage,
    click(selector) {
      const button = element(selector);
      assert.equal(typeof button.onclick, 'function', `Missing click handler for ${selector}`);
      button.onclick();
    },
    show() { return element('#main').innerHTML; },
    session() { return JSON.parse(storage.get(sessionKey)); },
  };
}

(async () => {
  for (const variant of bank.variants) {
    const page = await openPage(0.1);
    page.click(`[data-variant-choice="${variant.id}"]`);
    page.click('#start');
    assertVariantSession(page.session(), variant);
  }

  for (const [index, random] of [0.1, 0.45, 0.8].entries()) {
    const page = await openPage(random);
    if (index > 0) {
      page.click('[data-variant-choice="1"]');
      page.click('[data-variant-choice="random"]');
    }
    page.click('#start');
    assertVariantSession(page.session(), bank.variants[index]);
  }

  const page = await openPage(0.45);
  page.click('#start');
  page.click('[data-answer="0"]');
  page.click('#home');
  const answered = page.session();
  assert.equal(answered.answers[0], 0);
  const reopened = await openPage(0.8, page.storage);
  reopened.click('#resume');
  assert.deepEqual(reopened.session(), answered);
  assert.match(reopened.show(), /Правильный ответ/);
  reopened.click('#finish');
  reopened.click('#confirm-finish');
  reopened.click('#retry');
  const retry = reopened.session();
  assert.equal(retry.variant, answered.variant);
  const remaining = answered.questions
    .filter((question, index) => question.correct !== answered.answers[index])
    .map(question => question.id);
  assert.deepEqual(retry.questions.map(question => question.id).sort(), remaining.sort());

  console.log('PASS: 3 × 40 questions, direct and random choices, shuffled questions and keys, saved variant progress, and retries.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
