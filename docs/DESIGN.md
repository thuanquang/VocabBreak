# VocabBreak v2 — design & architecture

VocabBreak turns the moments you'd lose to scrolling into short vocabulary breaks.
Every *N* minutes, the next time you open a distracting site, the page is covered by a
small "dictionary card" quiz. Answer the round correctly and the page comes back.
Words you miss return sooner (spaced repetition), so the breaks get easier as you learn.

## Product principles

1. **Useful from the first minute.** No account needed. Starter decks for CEFR A1–C2
   ship inside the extension. Signing in only adds cross-device sync.
2. **Strict but fair.** The overlay can't be deleted, styled away or out-waited. A wrong
   answer shows the right one, then a *new* question. Daily skips (and pausing) are
   allowed unless *strict mode* is on.
3. **Only where you asked.** By default it interrupts only the sites you list
   (YouTube, TikTok, Facebook, …). An "everywhere except" mode exists. Host access
   is requested per site, so the extension never holds permissions it doesn't use.
4. **Private by design.** Browsing history never leaves the device. Sync stores only
   settings, word progress, stats and your own words.
5. **Bilingual.** Every screen works in English and Vietnamese. Meanings can be shown in
   English, Vietnamese, or both.

## Learning model

- **Cards** (`WordCard`): headword, part of speech, CEFR level, IPA, learner definition
  (en), meaning (vi), example sentence with the target form marked `{{like this}}`,
  optional Vietnamese example, topic.
- **Scheduling**: FSRS (`ts-fsrs`). Each answer maps to a rating:
  wrong → Again; correct after a typo or slow (>20 s) → Hard; correct → Good;
  correct, first try, fast (<5 s) on a typing question → Easy.
- **Selection**: due review cards first (most overdue first), then new cards from the
  enabled levels/topics, capped by *new words per day*. Your own words get priority.
- **Question kinds** escalate with how well a card is known ("desirable difficulty"):
  | Stage | Kinds |
  |---|---|
  | new | `meaning` (word → pick meaning), `listen` (hear → pick meaning) |
  | learning | `reverse` (meaning → pick word), `cloze-choice` (sentence → pick word) |
  | review | `cloze-type` (type the missing word), `spell` (hear + meaning → type) |
  Kinds can be disabled in settings; the picker falls back to the nearest enabled kind.
- **Answer checking** (typing): Unicode-normalised, case/space/punctuation-insensitive,
  curly quotes folded. A typo within Damerau-Levenshtein distance 1 (words ≥ 5 letters)
  or 2 (≥ 9 letters) is accepted as "almost" and rated Hard.

## Breaks

State machine kept by the background worker (persisted, survives worker restarts):

```
idle ──(now ≥ nextDueAt && active tab is a quiz site)──▶ active
active ──correct──▶ (correct < required) next question
active ──wrong──▶ penalty (penaltySeconds) ──▶ new question
active ──required correct answers──▶ idle (nextDueAt = now + interval)
active ──skip (if allowed & skips left)──▶ idle
paused (until time) blocks starting breaks
```

- One global timer, not per tab. While a break is active, *every* quiz-site tab you
  switch to shows it, so opening a new tab doesn't escape it.
- Grading happens in the background; the overlay never receives the answer before
  submitting, and it can't mark itself correct.
- The overlay lives in a closed shadow root, re-attaches itself if removed, makes the
  page `inert`, locks scroll, pauses audio/video and keeps it paused, and stops key
  events from reaching the page.
- **Practice** (from the popup) runs the same quiz in an extension page and counts toward
  goals and XP. It never blocks anything.

## Motivation

- **XP** per correct answer: base by CEFR (A1 5 … C2 15), ×1 first try / ×0.5 after a
  miss, +1 per combo step (max +5), +2 for fast answers.
- **Levels**: cumulative XP for level *L* = `round(40·(L−1)^1.6)`. Titles every few
  levels (Newcomer → Wordsmith → Lexicographer).
- **Daily goal** (correct answers, default 10) shown as a ring.
- **Streak**: a day counts when you get at least one answer right. Every 7 streak days
  earns a freeze (max 2); freezes cover missed days automatically.
- **Achievements**: ~16 milestones (streaks, words learned/mastered, perfect breaks,
  speed, own words, levels, comeback).
- **Stats**: 16-week activity heatmap, accuracy, words new / learning / mastered by CEFR
  level, hardest words.

## Visual direction — "the dictionary card"

The break should feel like a beautifully typeset dictionary entry was slipped over the
page — calm, tactile, a little literary — not like an alarm.

- **Type**: *Fraunces* (variable, soft optical sizes) for headwords, numbers and titles;
  *Be Vietnam Pro* (built for Vietnamese diacritics) for UI and body. Italic Fraunces for
  part of speech; IPA in the body face with tabular figures. Both bundled — no font CDN.
- **Colour** (light): paper `#F6F1E6`, card `#FFFDF8`, ink `#1B1814`, muted ink `#6B6358`,
  rule `#E4DccD`, vermilion accent `#D6452A` (dictionary red), deep teal `#1E5B55`
  (heritage), marigold highlighter `#F3B53F`, right `#2E7A4E`, wrong = vermilion.
  Dark ("night library"): paper `#14120F`, card `#1D1A16`, ink `#F1EADC`, same accents,
  lifted.
- **Texture**: faint paper grain (SVG noise) and hairline rules; numbered senses like a
  real dictionary entry.
- **Motion**: the card rises with a short spring; a highlighter stroke sweeps across the
  word on a correct answer; wrong answers get an ink strike-through; the penalty is a
  thin ink line draining. All motion is disabled under `prefers-reduced-motion` or the
  reduced-motion setting.
- **Backdrop**: the page behind is blurred and desaturated under a warm tint, so it's
  clearly paused but still recognisable.
- **Mark**: a vermilion rounded square with two cream bars — a pause sign whose right bar
  is a bookmark ribbon.

## Architecture

```
src/
  core/          pure, unit-tested logic (no browser APIs)
    types.ts settings.ts sites.ts answer.ts srs.ts questions.ts
    gamification.ts breaks.ts time.ts
  background/    service worker modules
    index.ts (entry) engine.ts db.ts store.ts decks.ts sentinel.ts
    rpc.ts supabase.ts auth.ts sync.ts events.ts
  shared/        used by pages + overlay
    messages.ts (typed RPC) i18n/ ui/ styles/
  entrypoints/
    background.ts              → background/index.ts
    overlay.ts                 the break card, injected on demand
    sentinel.ts                ~1 KB "is a break due?" script, on chosen sites only
    popup/                     compact dashboard
    app/                       full page: onboarding, today, practice, words, stats,
                               settings, account
public/decks/*.json            bundled starter decks
supabase/migrations/*.sql      schema + RLS
```

- **The worker sleeps.** It runs all day, so it is built to stay idle:
  - No tab, navigation or focus listeners, and no once-a-minute alarm. One alarm is set
    for the next moment that matters (break due, pause over); a sync alarm exists only
    while signed in.
  - A ~1 KB script, registered at runtime with `scripting.registerContentScripts` for the
    learner's sites only, reads `vbDueAt` from storage, sets one timer, and messages the
    worker only when a break is due on a page that is on screen. A break therefore shows
    on any visible tab of a chosen site, not just in the last-focused window.
  - The break card itself (~100 KB) is injected with `scripting.executeScript` only when
    a break starts.
- **Small bundles.** Preact (`preact/compat`) stands in for React. Supabase is reached
  with a ~5 KB hand-written client over its REST endpoints instead of `supabase-js`
  (which brought realtime, storage and functions clients we never use: ~220 KB in the
  worker). The card's fonts are web-accessible files with `use_dynamic_url` and
  per-script `unicode-range`, so a page fetches only the 2–6 subsets it draws, and the
  font bytes never sit in the page's JavaScript heap.
- **Storage**: small state (settings, engine, stats) in `chrome.storage.local`;
  card progress, review log and custom words in IndexedDB (`idb`).
- **Messaging**: one typed RPC (`rpc(method, params)`). The background checks the
  sender: overlay methods only from tabs, everything else only from extension pages.
- **Supabase** runs only in the background worker. Auth: email one-time code, plus
  Google via `identity.launchWebAuthFlow` when configured.
- **Sync**: per-row last-write-wins by `reviewed_at`/`updated_at` (enforced by a database
  trigger); each device pushes its own stats row and reads the others to show merged
  totals. Public read-only `vb_cards` lets new words ship without a store update.
  All tables are prefixed `vb_` so they sit safely next to anything else in the project;
  the schema is in `supabase/migrations/`.

## Permissions

| Permission | Why |
|---|---|
| `storage`, `unlimitedStorage` | settings, progress and decks stay on the device |
| `alarms` | the break timer |
| `scripting` | show the break card on sites you chose |
| `contextMenus` | "Add to VocabBreak" on selected text |
| `identity` | Google sign-in (optional) |
| optional host access | requested per site you add (or all sites in "everywhere" mode) |
