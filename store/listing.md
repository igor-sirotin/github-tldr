# Chrome Web Store listing

Source of truth for the fields the CWS API can't set. Paste into the Developer Dashboard
on first submission and whenever this file changes.
Keep the description free of keyword lists: CWS rejects them as spam ("Yellow Argon").

## Package

- Zip: `npm run package` → `dist/github-tldr-<version>.zip` (CI attaches it to each GitHub Release).

## Store listing tab

**Name** (from manifest): TLDR for GitHub

**Summary** (from manifest description, ≤132 chars):
Summarizes GitHub comments, READMEs and Markdown files in three bullets, using your own OpenAI API key.

**Description:**

```
For long GitHub threads you need the gist of before you read every word.

Each comment's ··· menu gets a TLDR entry under Quote reply. Choose it and the comment is summarized into at most three bullets, shown above the comment: what it says, and whether it asks something of you or blocks progress. A repository's README and any Markdown file you open get a TLDR button next to Outline, which says what the project is for and what matters before you use it.

• Uses your own OpenAI API key, or any OpenAI-compatible endpoint over https
• Nothing is sent until you choose TLDR, and only the text of that comment or file is sent
• Summaries are cached in your browser, so opening the page again costs nothing; an edited comment is summarized afresh
• Fits into GitHub's own menus and buttons, in light and dark mode
• No analytics, no tracking, no server of its own

An independent project, not affiliated with or endorsed by GitHub or OpenAI.

Open source: https://github.com/igor-sirotin/github-tldr
```

**Category:** Developer Tools
**Language:** English
**Icon:** `icons/icon128.png`
**Screenshots (1280×800):** `store/out/screenshot-1.png`, `store/out/screenshot-2.png`, `store/out/screenshot-3.png`
**Small promo tile (440×280):** `store/out/promo-440x280.png`
**Homepage URL:** https://igorsirotin.dev/projects/github-tldr/
**Support URL:** https://github.com/igor-sirotin/github-tldr/issues

Regenerate images with `OPENAI_API_KEY=… npm run capture` (screenshots 1 and 2, on a desktop: real
github.com pages and real summaries), `npm run shots -- --store` (screenshot 3) and `npm run store:assets`.

## Privacy tab

**Single purpose:**
Summarize a GitHub comment or Markdown file the user chooses, with the OpenAI API and the user's own API key.

**Permission justifications:**
- `storage`: Saves the user's OpenAI API key, model and API base URL, and a cache of the summaries already made.
- Host permission `https://api.openai.com/*`: Sends the text the user chose to summarize to the OpenAI API, from the service worker, so the key never reaches the page.
- Optional host permissions `https://*/*`, `http://localhost/*`, `http://127.0.0.1/*`: Requested only when the user saves a different OpenAI-compatible API base URL in the options, and only for that one origin, so the request can reach it.
- Host permission (content script on `https://github.com/*`): Adds the TLDR menu entry and button on GitHub and shows the summary above the comment or file.

**Remote code:** No, I am not using remote code.

**Data usage:**
- Collected: **Authentication information** (the OpenAI API key the user enters, stored locally and sent only to the configured API to authorize requests) and **Website content** (the text of a comment or Markdown file, sent to the OpenAI API only when the user chooses TLDR). Nothing else.
- Certify all three: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used or transferred to determine creditworthiness or for lending.

**Privacy policy URL:** https://igorsirotin.dev/projects/github-tldr/privacy/

## Distribution tab

Public, all regions.
