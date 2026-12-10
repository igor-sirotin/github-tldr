const DEFAULTS = {
  openaiKey: '',
  openaiModel: 'gpt-5.6-luna',
  openaiBaseUrl: 'https://api.openai.com/v1',
};

const key = document.getElementById('key');
const model = document.getElementById('model');
const base = document.getElementById('base');
const status = document.getElementById('status');

document.getElementById('version').textContent = `v${chrome.runtime.getManifest().version}`;

chrome.storage.local.get(Object.keys(DEFAULTS)).then((stored) => {
  const s = { ...DEFAULTS, ...stored };
  key.value = s.openaiKey;
  model.value = s.openaiModel;
  base.value = s.openaiBaseUrl;
});

const cacheInfo = document.getElementById('cacheInfo');

async function showCacheSize() {
  const { tldrCache } = await chrome.storage.local.get('tldrCache');
  const n = tldrCache ? Object.keys(tldrCache).length : 0;
  cacheInfo.textContent =
    n === 0
      ? 'Nothing cached yet. Summaries are reused until a comment is edited.'
      : `${n} ${n === 1 ? 'summary' : 'summaries'} cached and reused until the comment is edited.`;
}

showCacheSize();

document.getElementById('clear').addEventListener('click', async () => {
  await chrome.storage.local.remove('tldrCache');
  showCacheSize();
});

// The key is sent to this URL, so it has to be https (plain http only for a
// proxy on this machine). background.js enforces the same rule.
function baseUrlProblem(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return 'The API base URL is not a valid URL.';
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    return 'The API base URL must use https://.';
  }
  if (url.search || url.hash) return 'The API base URL must not have a query string or fragment.';
  return null;
}

// Endpoints other than api.openai.com need an optional host permission; Chrome
// asks the user, which is only allowed during a click, so this runs on Save.
async function allowed(value) {
  const origin = new URL(value).origin;
  if (origin === 'https://api.openai.com') return true;
  try {
    return await chrome.permissions.request({ origins: [`${origin}/*`] });
  } catch {
    return false;
  }
}

let clearStatus = null;
function say(text, { sticky = false } = {}) {
  clearTimeout(clearStatus);
  status.textContent = text;
  if (!sticky) clearStatus = setTimeout(() => (status.textContent = ''), 1500);
}

document.getElementById('save').addEventListener('click', async () => {
  const openaiBaseUrl = base.value.trim() || DEFAULTS.openaiBaseUrl;
  const problem = baseUrlProblem(openaiBaseUrl);
  if (problem) {
    say(problem, { sticky: true });
    base.focus();
    return;
  }
  if (!(await allowed(openaiBaseUrl))) {
    say(`Not saved: the extension needs access to ${new URL(openaiBaseUrl).host} to use it.`, { sticky: true });
    return;
  }
  await chrome.storage.local.set({
    openaiKey: key.value.trim(),
    openaiModel: model.value.trim() || DEFAULTS.openaiModel,
    openaiBaseUrl,
  });
  say('Saved');
});
