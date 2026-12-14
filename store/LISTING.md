# Chrome Web Store listing

Everything the developer dashboard asks for, ready to paste.

## Basics

- **Name:** comes from the manifest: "VocabBreak — learn English while you browse" (Vietnamese listing uses the `vi` locale name)
- **Summary (≤132 chars):** Short English vocabulary breaks on the sites you scroll. Spaced repetition, CEFR A1–C2, English & Vietnamese.
- **Category:** Education
- **Language:** English (add Vietnamese as a second listing language; the extension itself is localized)
- **Icon:** `store/icon-128.png`
- **Screenshots (1280x800):** `store/screenshots/1-break.png` … `4-words.png` (regenerate with `npm run e2e && npm run e2e -- --dark && npm run store:assets`)
- **Small promo tile (440x280):** `store/promo-440x280.png`
- **Privacy policy URL:** host `docs/PRIVACY.md` publicly and paste its link

## Description (English)

Earn your scroll.

VocabBreak turns the minutes you'd lose to YouTube, TikTok or Facebook into short English vocabulary breaks. Every so often, the next time you open a site on your list, a small dictionary card covers the page. Get the round right and you're back to browsing. Words you miss come back sooner, so the breaks get easier as you learn.

WHAT YOU GET
• 838 words from CEFR A1 to C2, each with pronunciation, a learner-friendly definition, a Vietnamese meaning and an example sentence
• Spaced repetition (FSRS) that picks the right word at the right time
• Six question types: meaning, listening, reverse, fill the gap (choose or type) and spelling
• Strict but fair: the card can't be closed or waited out, but you get a few daily skips and a pause button (or turn on strict mode and go without)
• Add your own words: right-click any text → Add to VocabBreak
• Streaks, XP, levels, achievements, a daily goal and a year-long activity map
• Practice any time from the toolbar, no break needed
• English and Vietnamese interface, light and dark themes

PRIVATE BY DESIGN
No account needed. Your browsing history never leaves your computer. Site access is requested only for the sites you choose. Sign in (email code or Google) only if you want your progress on more than one computer.

## Description (Tiếng Việt)

Lướt web cũng phải "trả phí" bằng từ vựng.

VocabBreak biến những phút lướt YouTube, TikTok hay Facebook thành những quãng nghỉ học từ vựng tiếng Anh ngắn. Thỉnh thoảng, khi bạn mở một trang trong danh sách, một thẻ từ điển nhỏ sẽ che trang lại. Trả lời đúng là bạn được lướt tiếp. Từ nào sai sẽ quay lại sớm hơn, nên càng học càng dễ.

• 838 từ từ A1 đến C2, có phiên âm, định nghĩa dễ hiểu, nghĩa tiếng Việt và câu ví dụ
• Lặp lại ngắt quãng (FSRS) chọn đúng từ vào đúng lúc
• Sáu dạng câu hỏi: nghĩa, nghe, ngược, điền từ (chọn hoặc gõ) và chính tả
• Nghiêm nhưng công bằng: không thể tắt thẻ hay chờ cho qua, nhưng có vài lượt bỏ qua mỗi ngày và nút tạm dừng (hoặc bật chế độ nghiêm ngặt)
• Thêm từ của riêng bạn: bôi đen chữ → chuột phải → Thêm vào VocabBreak
• Chuỗi ngày, XP, cấp độ, thành tích, mục tiêu mỗi ngày
• Giao diện tiếng Anh và tiếng Việt, sáng và tối

Không cần tài khoản. Lịch sử duyệt web không bao giờ rời khỏi máy của bạn.

## Single purpose

Helps the user learn English vocabulary by showing short quizzes on websites they choose, and through an on-demand practice page.

## Permission justifications

| Permission | Justification |
|---|---|
| `storage` | Saves the user's settings, word progress, custom words and stats locally. |
| `unlimitedStorage` | Word decks, per-word review history and custom words can exceed the default 10 MB quota over months of use. |
| `alarms` | Schedules the next vocabulary break, the end of a pause, and background sync while signed in. |
| `scripting` | Registers a tiny packaged content script only on the sites the user has listed and granted, so it can tell when a break is due, and injects the packaged quiz card there. No code is fetched remotely. |
| `contextMenus` | Adds "Add to VocabBreak" for selected text, and quick "Practice now" / "Break now" entries on the toolbar icon. |
| `identity` | Optional Google sign-in for cross-device sync via `launchWebAuthFlow`. |
| Optional host permissions (`*://*/*`) | Requested at runtime only for each site the user adds to their list (or all sites only if they choose "everywhere" mode), so the quiz can be shown there. Nothing is read from pages. |

**Remote code:** No. All code is bundled. The extension talks to Supabase (REST/auth) only for optional sync, and to api.dictionaryapi.dev to look up a word the user adds; both return data only, never code.

## Data usage (privacy practices tab)

Collected **only if the user signs in**:
- Personally identifiable information: email address (and Google name, if Google sign-in is used)
- User activity: learning progress (answers per word, streaks, XP)

Sent when the user adds a word (signed in or not):
- Website content: **tick it.** A word the user selects on a page and chooses "Add to VocabBreak" for is sent to api.dictionaryapi.dev to look up its definition.

Not collected:
- Web history, location, health, financial, authentication info (passwords), personal communications

Certify:
- Not sold to third parties
- Not used or transferred for purposes unrelated to the item's single purpose
- Not used or transferred to determine creditworthiness or for lending

## Screenshots (1280×800)

Ready in `store/screenshots/` (break card, feedback, practice in dark mode, word list) and the
small promo tile in `store/promo-440x280.png`. Regenerate with `npm run e2e`,
`npm run e2e -- --dark`, then `npm run store:assets`.
