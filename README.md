# VocabBreak

**Earn your scroll.** VocabBreak is a Chrome extension that turns the minutes you'd lose to
YouTube, TikTok or Facebook into short English vocabulary breaks. Every so often, the next
time you open a site on your list, the page is covered by a small dictionary card. Get the
round right and the page comes back. Words you miss come back sooner, so the breaks get
easier as you learn.

- **Works out of the box.** 838 words across CEFR A1–C2 ship inside the
  extension, each with IPA, a learner definition, a Vietnamese meaning and an example.
- **Spaced repetition** (FSRS) decides what you see and when.
- **Six question types**: word → meaning, listen → meaning, meaning → word,
  fill the gap (choose), fill the gap (type) and spelling from audio.
- **Strict but fair.** The card can't be deleted, hidden or waited out. A wrong answer shows
  the right one, a short pause, then a new question. A few daily skips and a pause button,
  unless you turn on strict mode.
- **Your own words.** Right-click any selected text → *Add to VocabBreak*.
- **Streaks, XP, levels, achievements, a daily goal and a year of activity.**
- **English and Vietnamese** interface; meanings in English, Vietnamese or both.
- **Private.** No account needed. Browsing history never leaves the device. Sign in only if
  you want sync between computers.

## Development

Requires Node 20+.

```sh
npm install --legacy-peer-deps
cp .env.example .env        # optional: fill in Supabase URL + publishable key for sync
npm run dev                 # opens Chrome with the extension loaded and hot reload
```

| Script | What it does |
|---|---|
| `npm run dev` | dev build with hot reload |
| `npm run build` | production build in `.output/chrome-mv3` (load unpacked from there) |
| `npm run zip` | Web Store package in `.output/` (no dev `key` in the manifest) |
| `npm run compile` | type-check |
| `npm test` | unit tests (scheduler, answers, breaks, sites, gamification) |
| `npm run e2e` | real-browser test: onboarding, every page, practice, popup and a full break on a fake site, with screenshots in `e2e-artifacts/` (add `-- --dark` for dark mode) |
| `npm run decks:check` | validate the word decks (`-- --fix` drops cross-level duplicates) |
| `npm run icons` | re-render the icons from the vector mark |

Stack: [WXT](https://wxt.dev) (Manifest V3), TypeScript, Preact (via `preact/compat`, written as
React), plain CSS, `ts-fsrs`, `idb`, and a small fetch-based Supabase client. Architecture, data model and design decisions are in
[docs/DESIGN.md](docs/DESIGN.md).

```
src/
  entrypoints/   background worker, popup, full-page app, injected overlay
  background/    break engine, storage, decks, sync, auth, typed RPC
  core/          pure logic (scheduler, questions, answers, streaks, sites) — unit tested
  overlay/       the break card: closed shadow root, page lock, self-repair
  app/           Today, Practice, Words, Progress, Settings, Account, Welcome
  shared/        design tokens, Quiz component, i18n (en/vi), controls
public/decks/    A1–C2 word decks (JSON)
supabase/        database migration for optional sync
store/           Web Store listing text and assets
```

## Supabase (optional sync)

Without `.env` the extension runs fully offline and the Account page says sync is off.
To turn sync on:

1. Run `supabase/migrations/20261214000000_vocabbreak_v2.sql` in the SQL editor (or
   `supabase db push`). It only creates `vb_*` tables, triggers and row-level security;
   it never touches existing tables and is safe to re-run.
2. Put the project URL and **publishable/anon** key in `.env`. Never ship the service-role
   or secret key.
3. Authentication → Sign In / Providers: switch on the methods you want. The Account page
   only shows enabled ones.
   - **Email**: paste [supabase/templates/sign-in-code.html](supabase/templates/sign-in-code.html)
     into Authentication → Emails → both *Magic link or OTP* and *Confirm sign up* (subject
     "Your VocabBreak sign-in code"); the app asks for the 6-digit code, not a link.
     Supabase's built-in mailer only delivers to your own team's addresses and a few per
     hour, so before publishing set up custom SMTP (Emails → SMTP Settings), e.g. Resend.
   - **Google**: add your Google OAuth client, then under Authentication → URL
     Configuration add the redirect URL `https://<extension-id>.chromiumapp.org/**`.
     The dev build's ID is `meenfmjihabfoamfngbckebkidbfeffp`; add the Web Store ID too
     once it has one.

## Publishing

`npm run zip`, then upload `.output/vocabbreak-<version>-chrome.zip`. Listing copy,
permission justifications and the data-use answers are in [store/LISTING.md](store/LISTING.md);
the privacy policy is [docs/PRIVACY.md](docs/PRIVACY.md) (host it anywhere public, e.g.
GitHub Pages, and link it in the dashboard).
