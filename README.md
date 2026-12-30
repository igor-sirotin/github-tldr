# TLDR for GitHub

A small Chrome/Edge extension (Manifest V3) that adds a **TLDR** entry to the
`···` menu on every GitHub comment, directly under *Quote reply*. Choose it and
the comment is summarized into at most three bullets by the OpenAI API.

Rendered Markdown files get the same treatment: a repository's README on its
home page, and any `.md` file you open, carry a **TLDR** button in their header,
just left of GitHub's *Outline* button.

![A README with its summary in three bullets above it, on the local preview page](docs/preview.png)

You need an OpenAI API key. Each summary is one request on your account, and is kept in the browser so the
same text is not paid for twice.

## Install

From the Chrome Web Store once it is listed there; until then, unpacked:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Click the extension icon (or **Details → Extension options**) and paste your
   OpenAI API key, then **Save**.

Privacy policy: https://igorsirotin.dev/projects/github-tldr/privacy/

## Setting the key from the console instead

Open the extension's options page (or its service worker console from
`chrome://extensions` → **Service worker**) and run:

```js
chrome.storage.local.set({ openaiKey: 'sk-...' })            // key
chrome.storage.local.set({ openaiModel: 'gpt-5.6-luna' })    // optional
chrome.storage.local.set({ openaiBaseUrl: 'https://api.openai.com/v1' }) // optional, https only
```

Set another base URL through the options page instead: saving it asks Chrome for
access to that origin, which the console route skips.

The key lives in `chrome.storage.local` for this browser profile only. The API
call is made from the service worker, so the key is never exposed to page
scripts on github.com.

## How it works

- `content.js` finds comment bodies on `github.com` (classic timeline, review
  threads and the React issue views), adds a **TLDR** entry to each comment's
  `···` menu, and renders the result in a panel above the comment. A
  `MutationObserver` handles GitHub's client-side navigation and lazily loaded
  comments. Rendered Markdown files get a **TLDR** button instead (see
  [Markdown files](docs/internals.md#markdown-files)).
- `background.js` reads the settings and calls
  `POST {baseUrl}/chat/completions`, returning the summary to the content script.
- Every comment is offered the entry regardless of length. Only the up-front
  cache lookup is limited to comments over 120 characters, and a comment's panel
  is not built until its entry is actually used; comment text is truncated
  to 12k characters before being sent.
- Summaries are cached by a hash of the model and the text, so an edited comment is
  summarized afresh.

[docs/internals.md](docs/internals.md) has the details: how the entry is placed in GitHub's menus, how
Markdown files and review threads are recognised, and how the cache works.

## Model choice

The default is `gpt-5.6-luna` — the cheap tier of the current generation, at
$0.20/1M input and $1.20/1M output. A typical comment costs well under a tenth
of a cent to summarize, so model choice here is about output quality, not spend.
`reasoning_effort` is pinned to `none`: summarizing needs no deliberation, and
that keeps both latency and billed reasoning tokens down.

Any OpenAI-compatible model works — set it in the options. Parameter differences
between model families are handled automatically: if the API rejects
`temperature`, `max_tokens` or `reasoning_effort` for the chosen model, the
request is rebuilt without it (swapping in `max_completion_tokens` where needed)
and retried, and the result is remembered for later calls.

Choosing **TLDR** again hides/shows the existing summary — it does not re-bill a
second request.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | MV3 manifest, `github.com` content script, `api.openai.com` host permission |
| `content.js` | Menu entry, README / Markdown file button, wand icon, panel rendering, cache peek |
| `preview.html` | Standalone preview with working menus, no extension install needed |
| `content.css` | Panel styles, themed with GitHub's CSS variables (works in dark mode) |
| `background.js` | OpenAI request, summary cache |
| `options.html` / `options.js` | Key, model and base URL settings, cache size and clear |
| `options.css`, `tokens.css`, `fonts/` | Options page styles: Igor Sirotin Design System (Claude Design); `tokens.css` copied verbatim, fonts bundled so the page makes no outside requests |
| `icons/` | Extension icons, rendered from `store/icon.svg` |
| `store/` | Chrome Web Store listing text (`listing.md`), icon source, image config; `store/out/` holds the rendered images |
| `docs/` | [Internals](docs/internals.md) and images for this README and the store |
| `scripts/` | Packaging, store images, screenshots, end-to-end test, Chrome Web Store upload |

## Previewing without installing

Open `preview.html` in a browser — no extension loading, no build step, no server:

```sh
xdg-open preview.html    # or just double-click it
```

It loads the extension's real `content.css` and `content.js` and stubs only the
extension APIs, so what you see is what ships. Open any `···` menu and **TLDR**
is there under *Quote reply*. There are mock comments in three layouts — classic,
a review thread, and the React issue view — plus a mock README with the
**TLDR** button beside its Outline button, and a theme toggle. The stub fails
every second call so the error state is reachable, and one comment is pre-seeded
in the stub's cache so it opens on load without any interaction; press **Clear
cache** to put it back.

## Tests

```sh
npm ci
npm test         # unit tests (Node + jsdom)
npm run e2e      # the real extension in Chromium (Playwright), no network
```

The unit tests run the real source files against a fake `chrome` API:
`content.test.js` drives a simulated GitHub DOM, `document.test.js` does the
same for README and Markdown file pages (markup trimmed from fetched github.com
pages), `background.test.js` stubs `fetch` and checks request shaping, error
handling and the https rule for the base URL. `preview.test.js` loads
`preview.html` the way a browser would, so the preview page can't silently rot
as the content script changes.

`npm run e2e` loads the unpacked extension into Chromium, serves
`test/fixtures/github.html` as a github.com page and fakes the OpenAI API with a
route: it saves a key in the options page, summarizes a comment from its menu
and a README from its button, and checks the cache after a reload. Where
Chromium is already installed, `CHROMIUM_PATH=/path/to/chrome npm run e2e`
skips `npx playwright install`.

CI runs both, and builds the zip, on every pull request.

## Releasing

1. Bump `version` in `manifest.json` and `package.json` (they must match) and
   move the `CHANGELOG.md` entry out of *unreleased*.
2. Publish a GitHub Release tagged `vX.Y.Z`. `.github/workflows/release.yml`
   tests, builds `dist/github-tldr-X.Y.Z.zip`, attaches it to the release and,
   after approval in the `chrome-web-store` environment, uploads it to the
   Chrome Web Store and submits it for review (`scripts/cws-publish.sh`). Auth is
   keyless: GitHub OIDC → GCP Workload Identity Federation → a service account on
   the CWS publisher.

The repository needs the `chrome-web-store` environment and the Actions
variables `GCP_WIF_PROVIDER`, `CWS_SERVICE_ACCOUNT`, `CWS_PUBLISHER_ID` and
`CWS_ITEM_ID`. The very first upload is manual, because the API can't create a
store item. Listing text and images that the API can't set are in
`store/listing.md`; render the images with `npm run store:assets`.

## License

[MIT](LICENSE). The fonts are under the SIL Open Font License 1.1, see [`fonts`](fonts).

Not affiliated with, endorsed by or connected to GitHub or OpenAI. GitHub is a trademark of GitHub, Inc.
