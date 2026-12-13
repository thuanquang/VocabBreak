# VocabBreak privacy policy

_Last updated: 14 December 2026_

VocabBreak is a Chrome extension that shows short vocabulary quizzes on websites you choose.
This policy explains what it stores and where.

## What stays on your device

Everything VocabBreak needs to work is stored locally in your browser and never sent
anywhere unless you sign in:

- your settings (levels, sites list, break timing, language, theme);
- your progress on each word and your answer history;
- words you add yourself;
- streaks, XP, achievements and daily totals.

**Browsing history is never collected.** To decide whether to show a break, the extension
compares the address of the tab you are on with your sites list, on your device. It does
not record which pages you visit, and it does not read page content.

## If you sign in (optional)

Signing in turns on sync between your computers. Sync uses Supabase (a hosted database).
Only this is uploaded:

- the email address you sign in with (or your Google account's email and name);
- your settings, your progress per word, your own words, and your stats totals.

Your sites list is part of your settings, so it is synced. Nothing else is.
Rows are protected so that only your account can read or change them.

You can delete everything stored online at any time from **Account → Delete synced data**.
Signing out keeps your data on the device. Uninstalling the extension removes all local data.

## What we never do

- No advertising, analytics or tracking scripts.
- No selling or sharing of data with anyone.
- No remote code: everything the extension runs ships inside it.

## Permissions

- **storage / unlimitedStorage**: keep your words, progress and settings on your device.
- **alarms**: time your breaks.
- **scripting** and **site access**: show the break card on the sites you choose. Access
  is requested per site when you add it (or for all sites only if you pick
  "everywhere" mode).
- **contextMenus**: "Add to VocabBreak" when you right-click selected text.
- **identity**: Google sign-in, only if you use it.

## Contact

Questions or deletion requests: open an issue at
https://github.com/thuanquang/VocabBreak/issues.
