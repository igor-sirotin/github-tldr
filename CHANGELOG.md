# Changelog

## 1.6.0 (unreleased)

First Chrome Web Store release.

### Changed

- Renamed from GitHub TLDR to TLDR for GitHub, so that the name does not look like GitHub's own product.

### Fixed

- The API key could be sent over plain http: any base URL was accepted. The options page and the
  service worker now require https (plain http only for a proxy on `localhost`).
- A request that never answered left "Summarizing…" up for good. A summary now times out after 60 s,
  retries included.
- A custom API base URL failed with "Failed to fetch" unless the endpoint allowed CORS, since only
  api.openai.com was a host permission. Saving another base URL now asks for access to that origin
  (optional host permission). Base URLs with a query string or fragment are refused.
- The options page said the key was never sent anywhere but api.openai.com, which was not true
  with a custom base URL.
- The service worker now ignores messages that don't come from the extension itself or carry no text.
- Options page labels are real `<label for>` elements, and the status line is announced to screen readers.
- Tests failed on current jsdom, which serializes the mesh's `inset` shorthand differently.
  The mesh now sets one longhand per side.

### Added

- Icons (16–128 px), store images and listing text (`store/`).
- `package.json` with `npm test`, an end-to-end test in Chromium (`npm run e2e`: the real extension on a
  github.com fixture, with the OpenAI API faked), and `npm run package`.
- CI on every pull request, and a release workflow that publishes to the Chrome Web Store
  (GitHub OIDC → GCP Workload Identity Federation, no stored secrets).

### Versions

1.4.0 and 1.5.0 were set in `manifest.json` (PRs #1 and #2) but never tagged.

## 1.5.0

TLDR button on READMEs and opened Markdown files (#2).

## 1.4.0

TLDR as an entry in each comment's ··· menu, with the updated design (#1).
