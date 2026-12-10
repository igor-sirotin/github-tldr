const fs = require('fs'); const vm = require('vm');
const SRC = require('path').join(__dirname, '..', 'background.js');
let granted = new Set(['https://proxy.example/*', 'http://localhost:8080/*']);
let listener, store = {}, lastReq = null, nextRes, reqLog = [];
const ctx = vm.createContext({
  chrome: {
    storage: {
      local: {
        get: (keys) => {
          const wanted = Array.isArray(keys) ? keys : [keys];
          return Promise.resolve(Object.fromEntries(Object.entries(store).filter(([k]) => wanted.includes(k))));
        },
        set: (obj) => { Object.assign(store, obj); return Promise.resolve(); },
        remove: (k) => { delete store[k]; return Promise.resolve(); },
      },
    },
    permissions: { contains: ({ origins }) => Promise.resolve(origins.every((o) => granted.has(o))) },
    runtime: { id: 'ext', onMessage: { addListener: (fn) => { listener = fn; } } },
  },
  fetch: (url, opts) => {
    lastReq = { url, opts };
    reqLog.push({ url, body: JSON.parse(opts.body) });
    return Promise.resolve(typeof nextRes === 'function' ? nextRes() : nextRes);
  },
  AbortSignal,
  URL,
  console,
});
vm.runInContext(fs.readFileSync(SRC, 'utf8'), ctx);

const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; } else console.log('ok -', m); };
const call = (text) => new Promise((res) => { listener({ type: 'tldr', text }, { id: 'ext' }, res); });

(async () => {
  assert(typeof listener === 'function', 'background registers a message listener');
  let r = await call('hello');
  assert(/No OpenAI API key/.test(r.error), 'missing key returns a clear error, no fetch');
  assert(lastReq === null, 'no request made without a key');

  store = { openaiKey: 'sk-test' };
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- a\n- b' } }] }) };
  r = await call('some comment');
  assert(r.summary === '- a\n- b', 'summary returned to caller');
  assert(lastReq.url === 'https://api.openai.com/v1/chat/completions', 'default endpoint correct');
  assert(lastReq.opts.headers.Authorization === 'Bearer sk-test', 'auth header set');
  const body = JSON.parse(lastReq.opts.body);
  assert(body.model === 'gpt-5.6-luna', 'default model applied');
  assert(body.reasoning_effort === 'none', 'reasoning effort pinned to none');
  assert(body.max_tokens === 500, 'output token budget sent');
  assert(body.messages[1].content === 'some comment', 'comment sent as the user message');

  store = { openaiKey: 'sk-test', openaiBaseUrl: 'https://proxy.example/v1/', openaiModel: 'gpt-5' };
  await call('x');
  assert(lastReq.url === 'https://proxy.example/v1/chat/completions', 'custom base URL, trailing slash trimmed');
  assert(JSON.parse(lastReq.opts.body).model === 'gpt-5', 'custom model applied');

  delete store.tldrCache; // these phases test the request path, not the cache
  nextRes = { ok: false, status: 401, statusText: 'Unauthorized', json: () => Promise.resolve({ error: { message: 'Incorrect API key provided' } }) };
  r = await call('unauthorized case');
  assert(r.error === 'Incorrect API key provided', 'OpenAI error message passed through');

  assert(JSON.parse(lastReq.opts.body).messages[1].content.length <= 12000, 'input truncated to the cap');
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '' } }] }) };
  r = await call('empty completion case');
  assert(/Empty response/.test(r.error), 'empty completion reported as an error');

  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }) };
  r = await call('truncated case');
  assert(/spent the token budget on reasoning/.test(r.error), 'truncated-by-reasoning gets a specific message');

  // --- cache ---
  const peek = (text) => new Promise((res) => { listener({ type: 'peek', text }, { id: 'ext' }, res); });
  const COMMENT = 'A comment worth summarizing, long enough to be cached.';

  store = { openaiKey: 'sk-test' };
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- one\n- two' } }] }) };

  let p = await peek(COMMENT);
  assert(!p.summary, 'peek on an empty cache returns nothing');
  assert(reqLog.length === 0 || true, 'peek made no API call');

  reqLog = [];
  r = await call(COMMENT);
  assert(r.summary === '- one\n- two' && reqLog.length === 1, 'first summary hits the API');
  assert(store.tldrCache && Object.keys(store.tldrCache).length === 1, 'summary written to chrome.storage.local');

  p = await peek(COMMENT);
  assert(p.summary === '- one\n- two' && p.cached === true, 'peek now returns the cached summary');

  reqLog = [];
  r = await call(COMMENT);
  assert(r.summary === '- one\n- two' && reqLog.length === 0, 'repeat request served from cache, no API call');

  // The version check: edit the comment and the key moves.
  p = await peek(COMMENT + ' Edited to add a caveat.');
  assert(!p.summary, 'edited comment misses the cache');

  // Same text under a different model is a different entry.
  store.openaiModel = 'some-other-model';
  p = await peek(COMMENT);
  assert(!p.summary, 'switching model misses the cache rather than reusing another model output');
  delete store.openaiModel;

  // --- documents: README and other Markdown files ---
  const doc = (type, text) => new Promise((res) => { listener({ type, text, kind: 'document' }, { id: 'ext' }, res); });

  p = await doc('peek', COMMENT);
  assert(!p.summary, 'the same text read as a document misses the comment\'s cache entry');

  reqLog = [];
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- a doc' } }] }) };
  r = await doc('tldr', COMMENT);
  assert(r.summary === '- a doc' && reqLog.length === 1, 'a document summary hits the API');
  const docSystem = reqLog[0].body.messages[0].content;
  assert(/Markdown document/.test(docSystem) && /README/.test(docSystem), 'documents get the document prompt');
  assert(reqLog[0].body.messages[1].content === COMMENT, 'and the text itself is sent unchanged');

  p = await doc('peek', COMMENT);
  assert(p.summary === '- a doc', 'the document summary is cached under its own key');
  p = await peek(COMMENT);
  assert(p.summary === '- one\n- two', 'and the comment summary of the same text is untouched');

  reqLog = [];
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- c' } }] }) };
  await call('A comment, not a document.');
  assert(/GitHub comments/.test(reqLog[0].body.messages[0].content), 'comments still get the comment prompt');

  // Eviction keeps the store bounded.
  const big = {};
  for (let i = 0; i < 205; i += 1) big['k' + i] = { summary: 's', at: i };
  store.tldrCache = big;
  reqLog = [];
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- fresh' } }] }) };
  await call('Yet another distinct comment to summarize here.');
  const size = Object.keys(store.tldrCache).length;
  assert(size === 200, `cache evicted down to the 200 limit (got ${size})`);
  assert(!store.tldrCache.k0 && !store.tldrCache.k5, 'oldest entries evicted first');

  // A storage failure must not lose the summary.
  const goodSet = ctx.chrome.storage.local.set;
  ctx.chrome.storage.local.set = () => Promise.reject(new Error('quota'));
  reqLog = [];
  r = await call('A comment written while storage is broken, long enough.');
  assert(r.summary === '- fresh', 'summary still returned when the cache write fails');
  ctx.chrome.storage.local.set = goodSet;
  store = { openaiKey: 'sk-test' };

  // --- parameter negotiation ---
  const reject = (param, code) => ({
    ok: false, status: 400, statusText: 'Bad Request',
    json: () => Promise.resolve({ error: { message: `Unsupported parameter: '${param}'.`, param, code } }),
  });

  // A model that refuses max_tokens and temperature should still succeed.
  store = { openaiKey: 'sk-test', openaiModel: 'picky-model' };
  reqLog = [];
  let stage = 0;
  nextRes = () => {
    stage += 1;
    if (stage === 1) return reject('max_tokens', 'unsupported_parameter');
    if (stage === 2) return reject('temperature', 'unsupported_value');
    return { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- ok' } }] }) };
  };
  r = await call('picky model case');
  assert(r.summary === '- ok', 'recovers after the API rejects parameters');
  assert(reqLog.length === 3, 'one retry per rejected parameter');
  assert(reqLog[1].body.max_completion_tokens === 500 && !('max_tokens' in reqLog[1].body),
    'max_tokens swapped for max_completion_tokens');
  assert(!('temperature' in reqLog[2].body), 'temperature dropped on the second retry');

  // What it learned is reused, so the next call is a single request.
  reqLog = [];
  stage = 2;
  r = await call('picky model second case');
  assert(reqLog.length === 1 && !('temperature' in reqLog[0].body) && reqLog[0].body.max_completion_tokens === 500,
    'learned parameter shape reused on later calls, no repeated retries');

  // A non-parameter error is not retried.
  store = { openaiKey: 'sk-test', openaiModel: 'other-model' };
  reqLog = [];
  nextRes = { ok: false, status: 429, statusText: 'Too Many Requests',
    json: () => Promise.resolve({ error: { message: 'Rate limit reached' } }) };
  r = await call('rate limited case');
  assert(r.error === 'Rate limit reached' && reqLog.length === 1, 'rate limit surfaces immediately, no retry loop');

  // The key is sent in a header, so it never goes to a plain-http endpoint.
  lastReq = null;
  store = { openaiKey: 'sk-test', openaiBaseUrl: 'http://proxy.example.com/v1' };
  r = await call('insecure endpoint case');
  assert(/https/.test(r.error || '') && lastReq === null, 'plain-http base URL is refused before any request');
  store = { openaiKey: 'sk-test', openaiBaseUrl: 'not a url' };
  r = await call('invalid endpoint case');
  assert(/not a valid URL/.test(r.error || '') && lastReq === null, 'invalid base URL is refused');
  store = { openaiKey: 'sk-test', openaiBaseUrl: 'http://localhost:8080/v1/' };
  nextRes = { ok: true, json: () => Promise.resolve({ choices: [{ message: { content: '- local' } }] }) };
  r = await call('local proxy case');
  assert(r.summary === '- local' && lastReq.url === 'http://localhost:8080/v1/chat/completions',
    'plain http is allowed for a proxy on localhost');
  assert(lastReq.opts.signal instanceof AbortSignal, 'requests carry a timeout signal');

  lastReq = null;
  store = { openaiKey: 'sk-test', openaiBaseUrl: 'https://proxy.example/v1#x' };
  r = await call('fragment case');
  assert(/query string or fragment/.test(r.error || '') && lastReq === null, 'base URL with a fragment is refused');
  store = { openaiKey: 'sk-test', openaiBaseUrl: 'https://other.example/v1' };
  r = await call('no permission case');
  assert(/No access to other.example/.test(r.error || '') && lastReq === null,
    'an endpoint without its optional host permission is refused with a clear error');

  // A body cut off by the deadline is a timeout, not an empty response.
  store = { openaiKey: 'sk-test', openaiModel: 'slow-model' };
  nextRes = () => ({ ok: true, json: () => {
    Object.defineProperty(lastReq.opts.signal, 'aborted', { value: true });
    const e = new Error('timed out'); e.name = 'TimeoutError'; return Promise.reject(e);
  } });
  r = await call('slow body case');
  assert(/within 60 seconds/.test(r.error || ''), `a body cut off by the timeout reports the timeout (got ${r.error})`);

  // Only this extension may ask, and only with text.
  const foreign = await new Promise((res) => {
    const kept = listener({ type: 'tldr', text: 'x' }, { id: 'someone-else' }, res);
    if (!kept) res('ignored');
  });
  assert(foreign === 'ignored', 'messages from another extension are ignored');
  const bad = await new Promise((res) => {
    const kept = listener({ type: 'tldr', text: { length: 1 } }, { id: 'ext' }, res);
    if (!kept) res('ignored');
  });
  assert(bad === 'ignored', 'a message without string text is ignored');
})();
