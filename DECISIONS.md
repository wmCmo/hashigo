# DECISIONS — why the app is the way it is

**This file is the WHY. `CLAUDE.md`'s numbered index is the WHAT, and it is the only
place a decision counts as recorded.** For each decision this keeps the rule, Zach's
words, the reason, and the measurement that settled it.

> [!IMPORTANT]
> **Consolidated 2026-11-11.** The previous text — every derivation, "found on the way"
> story, measurement log and long table — is kept word for word in git history
> (`notes/archive/`, removed 2026-11-16; `git show 75cd2fb:notes/archive/`), under the same numbers. If a comment cites "DECISIONS.md N" for a detail that is not
> here, it is there. Nothing was deleted from the record; superseded decisions keep
> their number here as a pointer to the one that replaced them.

**The rules for this file:**

* **Write the line into `CLAUDE.md` first**, then the reasoning here. Never here only:
  four decisions once lived only in his Obsidian planner, and one of them (`型`
  placement, decision 20) was reopened by an audit weeks after he had settled it.
* **Never renumber, only append.** Numbers are cited across `src/`, `test/` and the
  notes; `npm run docs:check` checks the shape and the citations (not a gate since
  2026-11-14).
* **Never run a Markdown formatter over this file** — it renumbered the list once and
  every gate passed.
* **Where this file and `notes/zach-in-his-own-words.md` disagree, that file is right.**
* **He changes his mind, and that is how the app improves** (2026-11-05: *"sometimes i
  change my mind about designs lol, otherwise our app wouldn't improve"*). When he does,
  amend the decision that stands and leave a pointer at the old one.
* **Keep his quotes.** They are the reason behind most of what is here.

---

## Decisions — the current design, and why

1. **FSRS-6**, max interval **365 days**, target retention **0.90**.
   Zach reopened the 365 on 2026-08-22 — *"365 days was a default number from mochi
   flashcards … but I didn't derive it"* — and it is now derived. A cap exists because
   the fit's opinion about long intervals is manufactured by the scheduler that trained
   it: observed retention RISES through the tail (94.35% → 96.40% → 98.16%), which memory
   does not do. A cap bounds how far that bias runs; it is not a claim about how long a
   memory lasts. **365 specifically, because the PLANNED support ends exactly there.**
   Priced: 365 costs **+33.3% more reviews a year** than no cap (17,314 vs 12,986), and
   365 → 454 would buy back 3.5/day for 89 days of extrapolation. He kept 365.
   0.90, not 0.95: 0.95 asks for 1.9-3.0x his sustained daily load, 0.90 reproduces it.
   Since decision 11 the 365 is the **centre of a ±5% band, not a ceiling** (issued
   maximum 383 days). `src/scheduler/policy.ts` holds the values; `BACKTEST.md` and
   `notes/max-interval-and-relearning.md` the measurements.
2. **Binary grades only** — remembered / forgot. Anki's four-button scale was
   considered and rejected, so there is no `grade` column and FSRS `w[15]`/`w[16]`
   are frozen, not fitted.
3. The six empty leaf decks **are dropped** by default: 45 decks become 39.
4. Blobs are **content-addressed**. No absolute path is ever stored in the
   database — the blob CLI's `paths` command is the acceptance check.
5. Stale pre-template `content` (3,159 cards, 79,175 chars) is **discarded** on
   import and **reported** so it stays recoverable from the export.
6. **Name the interval basis, or the number is not a fact.** Both intervals are tracked
   and named: `reviews.elapsed_days` (measured) and `reviews.scheduled_days` (planned).
   Anything plotted against an interval says which it used, and the rule generalises to
   every figure (29 AUTHORED math fragments vs 28 RESOLVED; 4,933 furigana skeleton runs
   vs 4,943 `<rt>` elements).
   **Second half (2026-08-23): check the basis is the one the sentence NEEDS.** A figure
   cited as SUPPORT for a claim must be the reading that supports it — 235 orphan rows
   were cited as evidence that moving a field orphans values, but 92 sit on cards with no
   template at all; only 132 could evidence a move.
   **Agreement is evidence only between methods that fail DIFFERENTLY.** 235 matching the
   importer's `orphanFieldValues` proved nothing (both counted the same way); 132 arriving
   by an `EXISTS`, a duplicating bare `JOIN` and a strict filter is a differential check.
   Limit: not every disagreement is a basis split — "8 templates" against 6 was a plain
   miscount.
7. **The generator's input is the RENDERED text, never the stored value.** It cost real
   work twice in one session: the audio cache key missed all 471 基本情報 cards (value
   `{{データ}}`, key `データ`), and the accent analyser mis-read 準備 as ジュン+ソナエ
   because U+200E sits inside the compound (3,016 such marks on 2,504 cards).
   `generationInput` and `accentKey` are both thin wrappers over `renderPlainText`.
8. **A cross-check analyser is stored but never RESOLVES.** UniDic agrees with the
   primary derivation on 97.31% of 3,007 comparable words, and is measurably wrong on
   some it could otherwise rescue — it reads 正義 as the personal name マサヨシ. A wrong
   accent drilled through spaced repetition is worse than no accent, so it is a
   candidate for adjudication, never the answer. See `accent_disagreements`.
9. **A field that exists HERE and not in any Mochi export is marked
   `template_fields.local = 1`.** `pruneFieldValues` cannot otherwise tell a field Mochi
   DELETED from one Mochi NEVER HAD, and it threw away all 3,454 materialised `型` labels
   the first time it met one. Measured end to end 2026-08-22: local field rows and their
   values survive a re-import; **an EDIT to a field Mochi owns does not** (12 of 12 head
   words reverted). `local = 1` protects a field we ADDED, not an edit to Mochi's —
   decision 16 made that finite. `scripts/reading-apply.ts` is idempotent for that reason.
10. **An explicit `読み` beats the head word as generator input, and renders as
   furigana.** Zach's `器（うつわ）` parentheses were a Mochi TTS workaround — Mochi read
   器 as キ, 革 as カク. `読み` (`local = 1`) is the input for BOTH speech and accent
   derivation, and renders as furigana because the furigana generator would otherwise
   mis-read the same kanji (his reason). The 13 parenthesis cards classify by script
   position — kanji-outside + kana-inside is a reading, kana-outside + kanji-inside is
   kana-primary, Latin inside is a gloss — with **one ratified exception**: `（おす）雄`
   is kana-primary like its twin `めす（雌）` (Zach, 2026-08-22). Final split 6 読み /
   6 かな主流 / 1 意味; the override lives in `scripts/reading-parse.ts`.
   `notes/kana-primary-words.md`. The field's name lives once, in `src/fields/yomi.ts`.
11. **Interval fuzz is ±5%, applied ONCE at grade time, keyed PER TRACK, AFTER the
   cap.** `INTERVAL_FUZZ` in `src/scheduler/policy.ts`, applied in `gradeMemory`, keyed on
   the track id. It matters because **42.9% of scheduled tracks (3,650 of 8,518) sat at
   exactly 365 days**, so a heavy day becomes a spike a year later. Measured by
   `scripts/fuzz-load.ts`:

   ```plaintext
   keying / form                    worst day    CV
   none                                   188   2.48
   per TRACK, two-sided ±5%, after cap     71   1.94   issued max 383d   <- CHOSEN
   per COHORT, by due date                295   2.84   WORSE than none
   downward-only, 10% width                73   1.91   issued max 365d
   Math.min(fuzzed, 365)                  113          1,892 of 3,650 back on one day
   ```

   The width is derived: the smallest whose worst day fits his sustained load is 4-6%
   depending on basis; ±4% gives 78, ±5% 71, ±6% 73. **After the cap is forced**: 99.2%
   of over-cap tracks want more than 384 days, so fuzz-before-cap clamps straight back
   onto 365 and is inert. **Ratified 2026-08-22: two-sided, after the cap, issued max
   383** — Zach chose it knowing downward-only-10% gave the same spread with 365 as an
   absolute ceiling. Accepted tension: 383 is 18 days past the planned support. (The
   older "383 < 454 observed" argument is withdrawn — 454 is an ELAPSED edge; decision 6.)
   Do not compute it when READING the queue (the due date would jitter), do not key it
   per cohort, and do not reorder it with the cap.
12. **New cards default to 10/day, and are a SETTING.** Mochi's default, and Zach wants
   the same. It is the dial that decides how fast the backlog moves. `newTracks` is
   returned separately from `dueTracks` so the session layer owns it.
13. **A forgotten card is SHOWN again at the end of the session, and NOT GRADED.**
   Decided 2026-08-22. Mochi does not do same-day relearning (98.5% of its 6,996 same-day
   reviews follow a PASS — new-card learning steps), and **0 of 103** same-day-after-
   failure reviews were ever remembered, so the corpus has no evidence either way.
   Grading a same-day re-ask would move the next interval by a flat **3.50× on a pass,
   0.173× on a second failure**, a multiplier calibrated on zero post-lapse observations.
   So: show it, do not grade it — the schedule stays put and it CREATES the data that
   could later justify grading. A session-local list; no review rows.
   `notes/max-interval-and-relearning.md` §2, `scripts/relearn-cost.ts`. Either button
   on a re-ask means "seen" — including one reached AHEAD with the arrows, which is
   dismissed rather than refused (2026-11-11: *"i can't click remember"*;
   `ReviewSession.answerAt`).
14. **No one-off respread of the existing due dates.** 3,650 tracks share an INTERVAL,
   not a due date: the heaviest future day was **188**, and he had already done more than
   188 on six separate days (peak **229**). Fuzz brings future plans down anyway. Zach:
   *"are we saying that, on some day, i have to review 3650 in a single day? if not then
   we don't have to touch it, no reason to."*
15. **New cards are 10 TRACKS a day, chosen at RANDOM; forward and reverse are not
   paired.** Zach: *"10 new tracks … 1 forward and 1 reverse counts as 2 tracks … both
   forward and reverse doesn't have to be studied on the same day because it's random
   from the cards i haven't learned."* The order lives in `newTracks`, keyed by
   `dailyOrderKey(localDay, trackId)` (a hash, never `Math.random()`, so re-reading the
   queue mid-session does not reshuffle), and the limit is applied AFTER it — a `LIMIT`
   on a sorted query has already chosen the sample, which is how the old code served the
   same ten tracks every day.
16. **ONE final import from Mochi, then never again — and it HAS happened (2026-09-08).**
   Zach: *"after our app is finish … ill do one last import, and that's it, there should
   be no import, unless the app breaks something and we have to re import."* The escape
   hatch is guarded: `LOCALLY_GRADED` in `src/import/reviews.ts` (commit `0e04a10`) stops a
   re-import reverting a locally graded track's schedule to Mochi's while its review rows
   survive — the log and the track would silently disagree. It PRESERVES rather than
   refuses, and reports `tracksPreserved`. The implementation reasons are in that file's
   docstring and live only there. Consequences after the import: decision 41.
17. **A local export/backup is required before he trusts the app** — and decision 16 is
   why. Zach: *"local backup? i thought everything is already on the local…? and why do
   we need to backup on day 1??"* OPFS is browser-owned storage (clearing site data or
   eviction takes it), and after the final import it is the only copy of his history.
   Built: `src/backup` archives only what `exports/` cannot rebuild — local reviews, track
   state, decision 9's local fields, settings (332,262 bytes against a 74 MB file) — as
   ROWS, because a binary copy only restores into its own schema version. Keyed on
   `(card_id, kind)`, never `track_id`. The screen half is built too: the non-dismissible
   "not persistent" banner and eviction detection. `src/backup/README.md`.
18. **The TTS key NEVER goes in the client.** Zach: *"we have to find a way that will not
   leak my key."* The provider call is proxied through the Cloudflare Worker; the PWA
   holds no credential, because anything the page can read a reader can read. Scripts
   under `tools/` that need `.env` load it by name and print nothing from it.
19. **Links render PLAINLY, in place, on whatever side they are authored on.** Drafts 1-7
   called the Jisho URL on 漢字's side 4 an answer leak; Zach overruled that on
   2026-08-20 — there is no hover on a phone, a long-press is deliberate, and he never
   checks a URL before answering. No direction-dependent deferral, no defanged `href`.
20. **`型` renders on side 2, immediately above `<<Speech>>`. `かな主流` renders on side 1,
   inside the `<<#Reading>>` gate.** From the 単語 template Zach pasted 2026-08-21. `型` is
   the ANSWER — the accent he is trying to recall — so side 1 would hand it to him;
   `かな主流` is not an answer. (This lived only in his Obsidian planner, and an audit
   reopened it as an "open question" — why this index is the only record.) For 言葉 see
   26; for mode 2, 29.
21. **Fields are MOVABLE between templates, from the UI.** Add, delete and move.
   `template_fields.local = 1` (decision 9) makes a moved or added field survive; the
   editor is the template editor (see 61 for field kinds).
22. **The 6 truly ambiguous words stay UNLABELLED** as words: `まく` has three accents
   across 巻く / 撒く / 幕, so no single label is correct for the string. The derivation
   cannot see meaning, so they are settled per card by its `意味` (the adjudications
   `npx vite-node src/accent/cli.ts -- ojad` applies). `OJAD_AMBIGUOUS` in
   `src/accent/ojad.ts` holds the words, deliberately without labels. Same principle as
   decision 8.
23. **The review screen's HAND: controls pinned to the bottom, the round replay button
   bottom-RIGHT, keycap hints only where a real pointer exists and never behind hover,
   one scroll.** Settled 2026-08-22 from three mockups. **Its LOOK (direction A2: dark,
   monospace, terminal — chosen as *"the closest to what im aiming at, it looks fun, it
   looks new (as in novel), it looks like we've put thoughts into it"*) was superseded
   by 32 and then 57; the hand was not.**
   * **Replay is a round button, bottom RIGHT** — *"im using my right hand, and my thumb
     would have to reach all the way."* A native `<audio controls>` puts play at the far
     LEFT; a centred button is a compromise for either hand. 66×66, 16px from the right
     edge.
   * **The action bar is pinned to the bottom edge.** Unpinned, the grade buttons landed
     at y=894 on an 812px viewport: a scroll before every grade.
   * **Keycap hints render only under `@media (hover: hover) and (pointer: fine)`, NOT
     behind a tooltip.** There is no hover on a phone and a long-press opens the context
     menu (decision 19), so a tooltip would hide the hints on the device he reviews on.
   * **`remembered` is on the RIGHT**: ~96 of every 100 taps are that button (retention
     96.24%), so it belongs under the thumb that is already there. See 42.
24. **Agents COMMIT their own work without asking — clean, scoped, gates green first —
   AND PUSH to `origin main`.** Zach, 2026-08-22:

   > you don't have to wait for my instructions to commit, you know when to commit, make
   > it clean and deliberate, no permission needed, commit is always revertible, and it's
   > your job now
   >
   > this should be instruction for any agent from now on

   "Clean and deliberate": one coherent change per commit; `npm run gates` green BEFORE
   the commit; messages in this repo's voice (lowercase `type(scope):`, what changed and
   why it was not obvious). **Pushing authorised 2026-09-28**: the remote is
   `https://github.com/wmCmo/hashigo` on the `wmCmo` account (*"use wmcmo gh account, not
   zach-ct"*), and *"yeah push as you go"* — tags too. `.env`, `build/`, `exports/` and
   the databases never go up. **Still NOT authorised:** force-pushing, rewriting pushed
   history, pushing as `zach-ct`, amending a commit not from the current run, and
   `git reset --hard` over uncommitted work.
25. **New cards carry a `New Card` label, PER TRACK — not per card.** Zach, 2026-08-23:
   *"on mochi flashcard, if the card is new, you get the label `New Card`, and the label is
   per side, so for forward and reverse, they could have its own `New Card` tag and it
   doesn't have to match."* **Terminology trap:** he said "per side" and meant per
   DIRECTION; in this repo a "side" is a part of a card and forward/reverse are tracks.
   The label renders `SessionItem.origin === "new"` — no new state.
26. **`型` renders on SIDE 1 for `言葉` cards.** Decided 2026-08-23. `言葉` has no side 2:
   its body is `{{<<言葉>>}}` / `___` / `<<型>>` / `<<Speech>>` / `---` / …, and `___` is a
   rule WITHIN a side while `---` is the side break (`src/template/parse.ts`). Zach
   confirmed. Decision 20 is unchanged for `単語` — placement is template-specific.
27. **NO PARTICLE beside the word — in the audio OR the display.** Zach, 2026-08-23:
   *"don't add particle to my word, the word stays the word."* The card's unit is the WORD,
   and choosing a particle to show privileges one. **So `型` is the only carrier on 2,148
   of 3,830 labelled cards and must never be dropped from a layout:** 平板 and 尾高 are
   identical inside the word (花が L-H-H against 鼻が L-H-L — the downstep lives on the
   following mora).

   ```plaintext
   頭高    775    audible bare, and the contour boxes show it
   中高    907    audible bare, and the contour boxes show it
   平板  2,092  ┐ indistinguishable in BOTH channels
   尾高     56  ┘ -> 2,148 cards where `型` is the ONLY carrier
   ```

   **What the accent pipeline is FOR, in his words:**

   > *"the true reason we need it is just because i didn't know 花 and 鼻 would be
   > pronounced differently when the particle is attached to them, that's the whole
   > point ... by sound i can distinguish 配慮 from 勉強, that's easy, but without
   > particle for those two kanji word, there's no way to tell, yet natives pronounce
   > them perfectly, because the 型 rule is encoded into their brain, that's what im
   > trying to train myself for."*
28. **`言葉` displays the way it was inputted, so `かな主流` renders nowhere.** Zach,
   2026-08-23: *"for 言葉 deck, it should display the way it's inputted."* The six
   flagged cards are all `言葉`, while the `<<#Reading>>` marker is on `単語`. Of 391 `言葉`
   head words 20 contain kanji — he had first said everything there is kana, then, shown
   them: *"which was wrong now that you showed me those cards i remember now"*. **6 single
   words whose kanji nobody writes** (蟻 雄 搔く
   茄子 灰汁 雌 — the かな主流 six) and **14 phrases where the kanji is the correct
   spelling** (目をつける, 気が付く, 一から十まで …). **"Hide the kanji on `言葉`" was an
   agent's suggestion and he rejected it:** *"i never said on 言葉 deck you should hide
   kanji?"* — it breaks all 14 phrase cards. The values stay stored and render nothing.
29. **The hard rule is CONDITIONAL on `Reading`, and `型`'s gating with it.** Decided
   2026-08-23, amending what had been an absolute rule ("audio fires on the cloze reveal,
   never when a side appears"). It was right about the exercise it described and wrong
   that every card runs that exercise. `boolean-default` is `false`, so absent means mode 2:

   ```plaintext
   Reading = true    692 単語    produce reading+accent   audio ON REVEAL   型 gated
   Reading ≠ true  3,177 cards   hear it, name the word   audio ON ENTRY    型 visible
                   (2,785 単語 + 392 言葉; 1,882 of those have Reading ABSENT)
   ```

   **Mode 2 is a different exercise, not a laxer one, and the cloze is load-bearing:**

   > if you show me 償却 i can read that word like instantly, because i can remember the
   > radical rules, but if you hide it behind the cloze, and play しょうきゃく, i would be
   > like... what しょう... and what きゃく、、、 and it would force me to remember

   *"my listening skill is far worse than my reading skill … that's why most of the cards
   are like that."* **`Reading` is a STATE, not a property** — mode 2 is how he finds an
   accent he had wrong:

   > i would see that it's 尾高, and i'll be like, damn, i didn't know this, ive been
   > pronounced it has 平板 all along, and then i'll just go ahead and edit the card to
   > `Reading` -> true

   So `型` MUST render on entry in mode 2, and the review screen must be able to flip
   `Reading` on the current card. What mode 2 gives up is accent recall on its 772 中高/尾高
   cards. His other leg — *"which btw, comes in the example sentence part anyway"* — is
   stronger than he stated: 97.6% of mode-2 cards carry an example-sentence clip, and ~54% of sampled
   平板/尾高 ones have a particle right after the word, so the sentence can carry the
   downstep the isolated word cannot.
   **Build it in the caller, never in `enter()`:** `src/render/reveal.ts` knows nothing
   about `Reading`; the mount decides whether to play, so every test names its mode and
   mode 1 stays exactly as hard. CLAUDE.md's hard-rule section has the mechanism.
30. **A PREVIEW is not a review: all sides at once, no masks, no grading, nothing plays
   by itself.** Zach, 2026-08-23:

   > showing a preview card is not the same as put the card into a review mode, when you
   > enter a review mode, everything goes as it is now, showing a previewed card lets you
   > view every sides at once

   Decision 29's audio is a property of the EXERCISE, not the card, so a card not being
   exercised has no reason to sound; a clip stays one tap away. This also ratified the
   review screen's progressive sides (showing every side at once leaks the answer: 単語's
   side 3 is the unclozed example sentence). `e` edits from both modes: *"whether the card
   is in the review mode or the pop up mode, you can press `e` for edit"*.
31. **Act on what he meant, without asking. Ask only when his words don't answer it.**
   Zach, 2026-08-23:

   > why do you have to wait for my goal every time, waiting for my go and asking me
   > wastes more token than proceeding on your own

   Extends decision 24 from committing to deciding. Amended 2026-11-16 (his *"that sounds
   good"* to this wording): the old line kept "anything that changes WHAT HE IS DRILLED ON"
   for him, and on the night of decision 71 that exception made an agent ask whether
   late-night grades count for the 15th or the 16th — when *"as if it's still during the
   day"* had already said. The same night it built the literal minimum twice (grades at
   their real time; the next day's ten new cards used up). His words: *"you know what i
   wanted but you didn't do it?"*

   So: read a request for what it is FOR, and follow it past the obvious case — the next
   morning, the next device, the next review. When his words, his template, a measurement
   and the decisions here all leave it open, ask; otherwise decide, build, and say what
   you decided.

   An agent that asks has not reduced the risk of being wrong; it has moved the work of
   being right onto him, and charged him for the move.
32. **SUPERSEDED BY 57 for the look.** The 2026-09-12 design brief replaced decision 23's
   dark terminal direction (Zach: *"we are doing the design revolution, it turned out i
   didn't like what we have now"* — it lacked identity, *"it feels like the person
   couldn't decide the design and ended up with whatever is 'okay'"*); 57 then replaced
   the brief's palette and type. **What still stands from 32:**
   * **The replay button stays round, because the hand wins** over any "square
     everything" rule (23).
   * **The Japanese typeface is his choice** (taste about the screen he lives in, 31) —
     now Noto Sans JP, by 57.
   * **Every grey in this app carries a Japanese reading at some point**, so contrast is
     part of a decision, not polish; a large-text-only colour never sets small text.
   * **The app icon is the ink mark on the `--card` ground, not `--paper`.** Paper reads
     as paper only beside a brighter card; a lone tile on a wallpaper reads grey (0.82
     luminance against 0.96). `tools/icons.mjs` keeps the alternatives behind flags and
     `test/pwa.test.ts` pins the shipped ground.
33. **Sync is device-to-device through a MAILBOX; two merge rules are not
   last-write-wins.** Zach delegated the design (*"任せます lol"*, 2026-09-12). The
   mailbox stores one payload per device and has no opinion about any of them — each
   device's database lives in its own browser's OPFS, so the server is never a peer and
   two devices never need to be up together. **The transport is the Cloudflare Worker**
   (`cloud/app` serves the mailbox); the original "tailnet, no cloud" choice lost its
   reason in 49. Merge rules (`src/sync/merge.ts`):

   ```plaintext
   reviews            UNION, deduped on (track, reviewed_at, source). Append-only,
                      so no merge can ever lose a grade.
   card_tracks state  LAST REVIEW WINS, not last write: the schedule is a function of
                      the last grade, and flat LWW can pick the device that WROTE last
                      rather than GRADED last. Never RECOMPUTE from the merged log —
                      fuzz is applied once (11), and a replay re-fuzzes.
   archived / pinned  LWW on `cards.updated_at`, with EVERY card's flags in the
                      payload (an unarchive is invisible as an absence) and
                      `decks.archived` too (a deck op archives a deck AND its cards).
   everything else    Upsert.
   ```

   Built on decision 17's archive (rows keyed on `(card_id, kind)`, idempotent apply)
   rather than beside it. **One bad peer must not stop the sync**: each peer merges on
   its own and a failure is reported, not thrown. **The sync indicator is part of the
   feature** — Zach: *"on desktop it's still not archived, can we add icon or any visual
   to show the sync status"*; "never synced" has its own look and the dot differs by
   SHAPE as well as hue. **Known gap:** `card_field_values` has no clock, so two devices
   editing different fields of one card before a sync is a card-level conflict. What
   travels when: grades as a delta (51), edits as a delta (64), the pull on the boot
   screen (50).
34. **A REVEAL IS A WALK: one cloze at a time, then the next side.** Zach, 2026-09-12:
   *"when you click reveal, it shows the whole thing, the next slide, and the third
   slide, and every cloze. the correct order should be, each cloze in that slide, once
   every clozes are shown, the next side and so on. for the reverse, the cloze are still
   in the same ascending order, just the side reverse."* It reversed an agent's
   "together, per side" rule that was never his.
   * **Per side still bounds it**: a step never crosses into the next side.
   * **A hidden side's arrival and its FIRST cloze are one step**; every further cloze is
     its own step.
   * **A side sounds its clip when its LAST cloze goes**, so the walk plays no earlier
     than the one-shot reveal did; `enter()` still plays nothing (29).
   * **Reverse needs no code**: sides arrive permuted, clozes stay in document order
     (40/40 real reverse cards, every side ascending).
   * A step is a thing on screen, never graded or stored. When grading may happen is
     decision 42.
   * The round replay button follows the walk (36). The example-sentence clip had been
     unplayable on every card (*"i still can't hear audio of example sentence"*, reported
     three times) — the seed took each card's cheapest clip first, and the
     audio file had no freshness check of its own. Since 2026-09-12 the seed carries all
     audio (`--speech-bytes 650000000`, 5,710 of 5,710 cards) and `audioIsStale()` in
     `app/seed-freshness.ts` re-fetches the audio when the server's is newer.
35. **Type size follows the CONTENT's length, not the position.** Zach, 2026-09-12, on a
   reverse 単語 track: *"this ui is kinda funny, i think it's correct that the 漢字 has the big text because it's
   short, but when it's reverse, why is 漢字 small and the definition big...? this is
   super ugly lol"*. His *"because it's short"* is the rule: `sideScale()` in
   `app/review-boundary.ts` measures CODE POINTS on EVERY side in both directions —
   **≤28 display · ≤64 mid · above, body.** 28 is measured: every forward vocabulary
   prompt fits in 26 and 90% of reverse prompts start at 28. 基本情報's FORWARD prompts
   run to 170 characters, so a rule keyed on `direction === "reverse"` would have left
   them at display size. `mid` stops a 40-character definition dropping from display
   straight to body beside a head word.
36. **One play control per clip, beside the clip; the bottom-right disc means "again"
   for the clip last sounded.** Zach, 2026-09-12: *"we only have 1 play button, what if i
   have two audio like this and i wanna replay the first one or the second one... what's
   the best ui?"* — and *"a single play button where we couldn't distinguish which audio
   to play shouldn't work right?"* The clip sits on the side that owns it, so the line is the label; no
   picker. The round button (23) stays. Not the native `<audio controls>`: inert without
   a `src`, full-width with play at the far LEFT, and it cannot show state. The 34px
   clip button is under the 44px target on purpose — it sits inside running text.
   **`replay()` never unmasks** (`play(mount, { unmask: false })`): before the fix one
   replay on a mode-2 card revealed the clozes while the screen still read `prompt` —
   the hard rule's defect arriving through the one control allowed past it.
37. **Furigana is filled through `src/render/ruby.ts`, and only behind a mask**
   (`GeneratorMount.inCloze`). Zach, 2026-09-12: *"why is the text coming out like that
   😭"* (an em dash over every head word: unfilled `<rt>`s). Of 6,754 furigana mounts, 42
   sit outside a cloze, all on `produce` cards, where filling would print the answer —
   so the guard is structural and on furigana ALONE (the example sentence is an `ai`
   generator with no cloze, and must still fill). A furigana generation holds the input
   with Mochi's bracket annotation (`野菜(やさい)`); `readingOf()` unwraps it. Rendering
   goes through `furiganaSupport` — one `<rt>` per base run — because 31.9% of bases mix
   kanji and kana. The "no reading" dash skips `pending` and `segmented` rubies.
38. **A keycap hint takes the colour of what it sits in** (`color: inherit`), de-emphasised
   by `opacity: 0.85` — a measured floor (4.88:1 on the worst filled ground; 0.8 gives
   4.43:1). Zach, 2026-09-12: *"`space` is a little hard to read don't you think? is there
   any other place that suffers like this?"* A fixed grey hit 1.05:1 on a filled button in
   dark. Both `.kbd` and `.kbd-inline` sit behind `(hover: hover) and (pointer: fine)`.
   `test/contrast.test.ts` pins filled-ground pairings and two structural rules: `.kbd`
   may name no colour token, and the hairline token may not be a background except for
   three named exceptions.
39. **Every block element a card renders needs a `.hashigo-side` rule.** Zach,
   2026-09-12: *"the definition padding is still weird"*. The reset (`* { margin: 0;
   padding: 0 }`) is deliberate, so lists (1,424 field values, most 意味 sides) need
   `padding-left: 1.4em` (in `em`, to follow decision 35) and tables need cell padding.
   `test/contrast.test.ts` reads every tag in a `context.element(...)` call in
   `src/render/nodes.ts` and requires a rule for each, with a reasoned exemption table.
40. **A desktop layout (`--rail-w` from 1024px) and the drill controls (loop, speed,
   record-and-compare).** From a mockup Zach handed over 2026-09-12: *"i think this mock
   up has a very good design, should we incorporate everything into our design? or do you
   think there are things we could improve?"*, then *"what about the rest of the
   aestheticness of the design that we don't have yet? i know you can't 'see', but i
   don't know how to let you understand that that session generated something more
   beautiful than what we have lol"*. The gap was measured: no width
   breakpoint above 640px, a phone layout stretched across a laptop. He picked the
   composition.
   * **Layout.** `--rail-w` is what the rail takes out of the page (`0px` below 1024px).
     The `position: fixed` rules each want different treatment — `.layer` deliberately
     keeps `inset: 0` so a preview's scrim covers the rail — and `test/contrast.test.ts`
     classifies every one, because hand-enumeration got four of five wrong. Controls
     inset to the card's text column, read out of `main` by the test.
   * **Card ops live behind `⋯`.** What is recorded is **every 操作 on the desktop exists
     on mobile**, as a real button (an agent once misquoted it; *"i never state this
     rule?"*). **Undo stays out of the menu** — it is the safety net.
   * **Loop and 0.75×; no 0.5×.** A median word clip is 1.63s — a thing you loop, not
     seek inside — so no scrub bar; a 2px progress hairline instead. Rate change is a
     phase vocoder and smears rapid transitions, and the downstep is one; `preservesPitch`
     is set explicitly.
   * **Record-and-compare: the take is ephemeral** (memory only, revoked on card change)
     and **never touches the audio path** (a private `<audio>`, never `audioController`,
     so it cannot retarget replay or enter the log the hard-rule tests read). It plays at
     the reference's rate. Capture has `noiseSuppression` and `autoGainControl` off;
     stopping the recorder stops the tracks; **nothing sounds while the mic is open.**
   * None of the new keys reaches `audioController`; decision 29 is untouched
     structurally (`play` inside `enter()` turns 25 tests red).
41. **The final import has happened (2026-09-08), so `rm` + re-import is no longer a
   lossless reset.** Zach, 2026-09-13: *"what we have now is already the final import, i
   won't import anymore (unless we genuinely lost everything here ofc)"*. Hashigo's own
   grades exist on the devices and in the sync mailbox and nowhere else; `exports/`
   cannot reproduce them. **Any schema change must answer for the live history BEFORE it
   runs** — decision 17's backup and decision 33's payloads carry it, and both stamp a
   schema version, so they are part of any migration, not an escape from it. Decision 16
   is the import rule; this is its consequence.
42. **`remembered` waits for the end of the walk; `forgot` does not.** Zach, 2026-09-13:
   *"you don't know if you actually remember the card until you're at the last slide, so
   maybe we don't even need remembered button when we still have next button"*. `forgot`
   is settled by a single failure; `remembered` is a conjunction over every side. So
   mid-walk the row is `forgot | next`, then `forgot | remembered`: **left is always
   `forgot`, right is always proceed.** `j` mid-walk answers with what is missing
   (`3 more to see — space, then j`). This amends 34's "grading does not wait" for
   `remembered` only; the button is taken OFF screen rather than left inert, which is why
   it is not the 2026-09-07 *"it won't let me click remember"* defect. Cost: 99.8% of
   tracks have ≥2 steps, 2.43 extra presses on average before a pass (単語 median 4).
   `test/app-keys.test.ts` asserts `f` and `j` mid-walk together — never "restore
   symmetry" by taking `forgot` down too.
43. **The example sentence carries its own pitch accent per mora — the `<ojad>`
   element**, filled from a `local = 1` field found by ROLE. Zach, 2026-09-13: *"do you
   think it's possible that we can add field type called OJAD? … we will feed in the
   example sentence, which will get turned into all ひらがな, and for each hiragana, if
   it's accented … then 開 would be in our red, and if it's devoiced like しま~し~た, then
   し would be blue, or gray … so that while reading the example sentence i can see hear
   how it's pronounced and confirm by looking at the field"*.
   * **An element, not a field type** — a new type is a CHECK-constraint schema bump, and
     41 made those expensive. `<ojad>` is one line in the parser's `ELEMENTS` allowlist,
     the `型` pattern. It is EMPTY and sits on its own line under the sentence (wrapping
     `<< 例文 >>` broke the `ai` mount); beside, never instead.
   * **平板 is `accent == morae`, not 0** — the naive rule painted 21.1% of morae red
     (every flat phrase); the correct one 13.9%. In a sentence the particle is inside the
     phrase, so 花が marks な and 鼻が marks nothing: **it shows what the word audio
     physically cannot** (the mirror of 27).
   * Devoicing is free: OpenJTalk writes a devoiced vowel as an UPPERCASE phoneme.
   * **Colour** (he asked *"blue, or gray? which one is easier to understand?"*): accent
     heads in a darkened red (`#b33717` light, 5.79:1 on card;
     vermilion as authored was large-text only), devoiced morae **grey with a ring** —
     blue reads as a link here, devoicing is a reduction, and the two marks are
     isoluminant (1.04:1), so they differ in shape too. (The palette was later repointed
     by 57.)
   * **A refused or malformed annotation paints NOTHING** (decision 8's display form).
     Not cross-checked. Coverage: 3,711 of 3,712 distinct sentences.
44. **`---` is his, and the question boundary follows it.** Zach, 2026-09-14, on a 漢字
   card showing its `<draw>` canvas before he pressed anything: *"so it doesn't follow
   the `---`? because i added that explicitly, i have my reasons."* An agent's rule had
   folded a widget-only side into the question; that reason was never his. A rule that
   decides an authored side belongs to the previous one overrules the template from code
   — and if the canvas belongs beside the kanji, that is one deleted `---`, his to make.
   Cost: 1,662 漢字 cards gain a step that reveals no answer. The "answer on the card"
   hint keys on whether the CARD has a surface (`<input>`, `<draw>`). The boundary is
   still the first VISIBLE side in display positions — reverse tracks permute sides, and
   `test/app-logic.test.ts` pins that regression.
45. **The seed fetch has its own screen with the climbing mark; no "use the local copy"
   escape.** Zach, 2026-09-16, from his prototype: *"i agree that loading animation would
   be perfect."* This is `ensureFile` in `app/db.worker.ts` (the card database, text and
   audio, hundreds of MB), not decision 33's sync.
   * **Change is reassurance, motion is not** (his line): a spinner looks the same healthy
     or hung, a byte counter going up is evidence. So the screen is mostly numbers and the
     bar encodes the phase (sweeping = indeterminate, filling = measured bytes). It grew
     from the per-file bar added after *"frozen on this page for like 5 mins"*.
   * `GATE_MS = 500`, so a boot that fetches nothing never flashes the screen.
   * Timing `drop 800 · beat 200 · fade 500 · hold 600`; the beat is load-bearing (without
     it the new rung is never seen to arrive), and the loop is phased so `t = 0` is the
     start of `hold`. The clock is `performance.now()` directly. The rung colours come
     from the tokens through `color-mix`, so dark mode works; the geometry is the shipped
     mark's, pinned.
   * **No red on the stall notice, and no "use the copy already on this device"**: the
     fetch runs because the seed changed, so the local copy is the stale thing — *a
     trapdoor, not a safety valve*. One deliberate deviation from his *"mark and
     wordmark, phase label, one progress bar, a numeric readout. Nothing else."*: the
     quiet boot log stays (he diagnosed three faults with it); reversible if he wants the
     purer screen.
46. **A late track says how late** (`QueuedTrack.overdueDays`, local dates); **a track due
   today says nothing.** Zach, 2026-09-17: *"it would actually be perfect if there's a
   label showing when this card was due in the past — like i didn't have time to review
   so now im like catching up, but it would be helpful to see that this track was due 5
   days ago or something"*. The number is the scheduler's in LOCAL DATES, not
   `Date.now() - due_at` (a card due at 23:00 yesterday is one day late; decision 6).
   Due today is the plan working, so no chip. Quiet, not a warning: in a catch-up
   session nearly every card is late, and being behind is what he is fixing — the chip
   keeps its shape with `--muted` text, no accent colour, no red. Days, then years
   ("due 2 years ago", exact date in `title`); months clamp at 11; a test requires the
   label to be monotonic from 1 to 800 days.
47. **An empty Ctrl+K suggests (pinned, opened here, recently edited — never archived); no
   search query is ever recorded.** Zach, 2026-09-17: *"if i search something using
   ctrl+k, would it leave any search history? like notion when you hit your ctrl +k for
   the first time, it would list pages that it thinks would relevant to you … can we do
   it too?"* Notion is not predicting; it keeps an access log. So:
   * **The typed query is never stored** — not in the database, not in `localStorage`.
     What is logged is CARDS OPENED (`app/visits.ts`, 50 ids, `localStorage`, per device,
     not synced, cleared by `?reset=1`). **Grading is not a visit.**
   * Three tiers as separate queries, in order: **pinned** → **opened here** →
     **edited** (`cards.updated_at`). Not `last_reviewed_at`: every imported review is
     timestamped midnight, so it orders the top of the list arbitrarily.
   * **The edited tier excludes archived cards** — an archived card is one he took out of
     rotation, and decision 17's restore stamps `updated_at = now` on every archived card.
   * The gallery is excluded (a listing, not a suggestion); the `@` link picker is in.
     Lives in `app/recent.ts` so `test/` can reach it.
48. **The day's bar shows the misses in red (a prefix, counted from `reviews`).** Zach,
   2026-09-17: *"for missed/forgot card, we can actually make it visible on the progress
   bar, but maybe as a red bar? so the bar can now tell the proportion"*. `--danger` on a
   2px summary, never on the grade buttons. **A prefix anchored at zero**, so each width
   only grows and it shows the day's proportion, not the last grade. **`missedToday` is
   counted from `reviews` in the same statement as `answeredToday`**, so it survives a
   reload; a decision-13 re-ask writes no review, so a miss counts once.
   **`forgot` on a new card grades it, and should.** He asked *"technically you can't
   forget things you haven't learned right?"* — FSRS's `init` is a function of the grade
   alone (a miss: stability 0.212, 1 day; a hit: 3.281, 3 days), so the first grade IS the
   initial-stability signal. His export shows what discarding it looks like: Mochi's
   review #1 misses 0.95% against 4.04% for later reviews — the easiest review in the
   history, because the learning attempts were thrown away. Decision 13 already makes
   flailing free: the first press counts, every later press in that session does not —
   the answer to his *"how many times is okay"* is any number. He had raised Mochi's model
   (*"in mochi flashcard, until the card is added to your review deck (from new card to
   due card) it won't keep track of your grade, but i don't know which approach is the
   best"*): Hashigo keeps the half of it that matters (decision 13) without discarding the
   one grade FSRS's `w[0]`-`w[3]` are fitted on.
   `lapses` counts a first-review miss too; nothing reads that column, so it is left alone.
49. **Privacy was never his requirement — decision 33's "no cloud" lost its reason.**
   Zach, 2026-09-24: *"uhm... i never said i don't want anyone to see my study history.
   im even thinking about making this app become usable for my friends"*. The rationale
   was an agent's, written while choosing between tunnels; `notes/zach-in-his-own-words.md`
   has no line about privacy. What survives of 33: the merge rules and the mailbox. **Friends
   using the app is a DIRECTION, not a decision**: don't take single-user shortcuts (one
   shared secret, one mailbox, his keys paying for every generation) blind.
50. **The app pulls on the boot screen, before the first card**; offline or unanswered,
   it opens with the local database. Zach, 2026-10-09: *"if I'm on a train and I want to
   review it it would take so much time without knowing how long it would take"* and
   *"when you open the app and it has not been synced it won't let you go through …
   what's the point of having the first waiting page if you have to go inside the app
   and tap the sync button again"*. Before the first card a merge can neither freeze the
   review screen (~8 s) nor move what is due under a held card, so `syncAtBoot` pulls
   there and then replans (the worker refuses `replan` once anything is graded).
   * **The push stays off the boot path**; `pushAfterBoot` sends after the first card,
     only when this device has grades the mailbox lacks (*"how much data does it
     consume?"*, 2026-09-29).
   * **Three exits, the local-first floor:** offline → straight in; listing unanswered in
     8 s → straight in; a stalled download → "open without syncing". Once a merge has
     started there is no exit (one transaction). Unlike the seed (45), the local copy
     here is a working database.
   * **The ETA comes from the last run on this device**; a part never measured makes the
     whole estimate null, never a short half-truth.
51. **Grades travel as a delta** (`src/sync/delta.ts`, small enough for `keepalive` on
   page hide). Zach, 2026-10-10: *"so it's guaranteed that my last min of reviewing won't
   be synced from my tablet"* — and the constraint, *"as long as we don't end up like
   mochi flashcards im fine"* (hot phone, bloated, always running). The delta is the
   grades after a per-device MARK (that device's own `reviews.id`) plus the current state
   of the tracks they touched — 3 grades = 1,816 bytes, under the 64 KB `keepalive` cap.
   Wrapped as a payload and merged by the same `mergeSync`. The push debounce has a
   maximum wait (`PUSH_MAX_WAIT_MS`, 2 min). **No timer, no polling, no socket**: sends
   happen on grading and on hide. Corrections are re-applied inside every merge
   (`reapplyCorrections`), because values merge without a clock. Edits: see 64.
52. **The gallery is read, not operated.** Zach, 2026-10-16, on a design review: *"i
   agree with you on every section accept for [the review loop]"*, and *"i would keep 5,
   6, it feels raw to me lol, and feel nerdy too"* — so the review screen and every
   developer-voiced line are his and stay as written.
   * **One `⋯` per tile** (`openTileMenu`): 300 tiles had put 300 red `delete`s on screen.
   * **A gist line**: the first sense of `意味` / `Meaning` (`app/gist.ts`); no guessed
     line for templates without one.
   * **Archived hidden by default**, filtered in the query, not after the limit.
   * **An address**: `#deck/<id>` and `#everything`; one history entry for the gallery,
     so Back means "back to review"; the URL follows `data-view`; layers get no address
     and Back closes a layer first.
   * Deck paths sort numbers as numbers and nothing else; counters say what they count
     (decision 6); a clip button is named `play this clip`, never by its ALT text (the
     masked answer).
53. **`優先` cards are picked first from the new pool, still ten a day**; then 日本語 words
   with a kanji at the exam target's levels. Zach, 2026-10-21, with the 漢検準2級 CBT on
   6 Feb 2027: *"make the priority feature, that from now on, the queue will select my
   priority first"*. Amends 15's "random" for these tiers; each tier is still shuffled
   by the daily key. Without it a given track had ~23% odds of surfacing before the exam.
   * **`優先` is a LOCAL BOOLEAN FIELD, not a column** (41 made schema bumps expensive),
     matched by name and type (`priorityCardIds` in `src/scheduler/queue.ts`), and it
     syncs. Priority picks WHICH ten, never how many.
   * **The level tier** uses `src/scheduler/kanken.ts`, every 常用漢字 at its FY2020 level
     from the 協会's own table (verified: per-level counts, all 57 kanji of the 2020
     change list). Scoped to 日本語 (seven 基本情報 sentences matched otherwise).
   * **The target is a setting, `queue.exam-target`** — *"in future, how do change the
     target priority? because i will level up"*: off / 3級 / 準2級 / 2級, pulling forward
     the level and the one below; absent or unusable means 準2級. No deploy to change it.
54. **A word waits for its kanji**: an unlearned 漢字 card's forward track takes the word's
   slot (`kanjiFirst`). Zach, 2026-10-25: *"no matter what the priority is, if the 単語
   cards are containing kanjis that i have not learned, it will swap out that word from
   the learning queue and let me learn the kanji first"*. Runs over 53's tiered order.
   Unlearned = a live card on the `漢字` template with no reviewed track; a kanji with no
   card, or an archived one, blocks nothing. The kanji's FORWARD track goes in, once
   however many words point at it. One review frees the word (from the next day's plan).
   Asked of the TEMPLATE, not the name; only tracks already in the query, so a scoped
   session never pulls in an outside card. Cost is pace, front-loaded (705 of 2,054 new
   word tracks were gated on 2026-10-25).
55. **A card remembers where it was found — `出典`** (role `source`, fixed field id
   `source`). Zach, 2026-10-26: *"whenever i see a new word inside an example sentence
   like 彼女は古いシャツを細く裂いて、包帯の代わりにした。 i see 包帯 so then i would create
   new card, but then i would have no way to tell myself that i created that card because
   of this one"*. The edge lives on the NEW card (`例文` is an `ai` field; a regeneration
   would lose a link inside it): `[[source|id]]` plus a COPY of the sentence. The link
   gives the backlink for free. The fixed id `source` means two devices creating the
   field write one row. Shown as "found in" only after the walk (before it, the sentence
   contains the answer). "new card from this" in the card's `⋯`; a selection is
   remembered as it is made, because on the phone `⋯` collapses it.
56. **Cards made in the app get `読み`, `型` and OJAD from a helper on the laptop**
   (`tools/accent_helper.py`, laptop only, EMPTY fields only). Zach, 2026-10-26: *"i
   have to fill them myself?"* and *"when i create a card it's almost always when im at
   my laptop, so can't it just use my laptop automatically?"* — he weighed the cloud and
   chose the laptop. Not the Worker: the pipeline is Python, OpenJTalk and two
   dictionaries, and a JS port would be a second, unvalidated pipeline. It serves the
   batch run's own functions on `127.0.0.1:47474` (loopback, CORS for the app's origins
   only); answers go through `loadAccents`' refusals, hand adjudications apply, UniDic
   never decides (8). **`読み`'s rule:** only on a head word with kanji, only when UniDic
   reads it as ONE token whose pronunciation equals OpenJTalk's, and then UniDic's
   WRITTEN kana. **A value present is his. Never on a phone** (127.0.0.1 is the phone);
   its cards fill when the laptop next opens the app. ~40 MB, ~0.1 ms a word.
57. **The Pinterest design system; the one colour is ruri (瑠璃).** Zach, 2026-10-27:
   *"i think every details make it looks super good for a flashcard app … build a design
   system around this … you might find documents about the decision that i have made
   about the design but you can ignore them, we'll start from scratch"*, then *"apply
   this design to the actual app"*. Its source is `design-system/` (*"so that next
   session picks it up"*) — **its README is the brand book; read it before anything
   visual.**
   * **What it is:** neutral grey grounds and three inks; ONE colour, used only on what is
     live — the replay disc, the mark's top rung, focus, the day's progress bar (48 needs a
     hue boundary beside its red) and card links; a raised card with 28px corners; pills
     and discs for controls. Noto Sans JP 400 for Japanese, Hanken Grotesk for Latin.
     Fraunces and Zen Maru retired.
   * **The colour is his: ruri over orange** — *"orange makes people think of claude
     lol"*. Five accents rendered on the same screen; it also measured best (≥4.6:1 on
     every light ground; blue against `--danger` red survives red-green colour blindness).
   * **Token names kept, values repointed:** `--indigo` resolves to ink, `--vermilion`
     to ruri. A change goes into `design-system/` AND `app/style.css`.
   * **The hero is script and length:** `heroLength()` — Japanese script, 1-4 code
     points, no cloze — sized against the card (`cqi`).
   * **Unchanged:** 23's hand, 29's audio gating, the walk (34/42), 48's red misses. No
     control changed state, place or behaviour. `--good` stays (the sync dot); red stays
     for errors and the open microphone. **Left as his:** the copy, the icons on labelled
     controls, the counter, the card's laptop width, the review screen's density.
   * The reference's greys failed contrast and were darkened; its word rail was NOT built
     (listing upcoming head words prints the answer on a mode-2 or reverse card).
58. **A mode-2 単語 card has a writing canvas on side 2** — `<draw height="240px">` under
   `<< Speech >>`, inside `<< ^Reading >>`. 2026-10-29. The 漢検 misses were
   word-specific: he wrote 波手 for 派手 while able to write both 波 and 派. A `問題` field
   with a third track kind was proposed; Zach saw it was the 漢字 card's reverse again.
   Mode 2 already asks for the whole word from its sound; it only lacked somewhere to
   write, so a half-recall survived the reveal. *"omg that sounds perfect, yes"*. Hear it,
   WRITE it, reveal. No new track; a word stays one card. It was edited live in the
   template editor, so it lives on the devices — `build/hashigo.db` lacks it.
59. **Every deploy is a release: `npm run release -- patch|minor`, then deploy.**
   2026-10-31; Zach: *"we need rules for future development too"*. The version had sat
   at 0.5.0 for ~100 commits, so the rule is enforced, not documented. What devices
   depend on is already versioned: `SCHEMA_VERSION`, `SYNC_VERSION`, `ARCHIVE_VERSION`.
   * **major** stays 0 until 1.0 (RELEASE.md: he could hand a friend the link and explain
     nothing); a bump must be asked for by name (`--one-point-oh`).
   * **minor / patch: see 65**, which replaced 59's "patch = fixes only".
   * `npm run release` bumps `package.json` and the lock, commits `release: vX.Y.Z`, and
     tags it with every commit subject since the last release — the changelog, kept by
     git. `npm run app:build:cloud` runs `scripts/release-check.ts` and refuses unless
     HEAD is that tag with a clean tree. Rules in `scripts/release-rules.ts`, pinned by
     `test/release.test.ts`. Never write a changelog by hand.
60. **A mode-2 単語 card shows its emoji on the question side**, unmasked, at the top of
   side 2 inside `<< ^Reading >>`; mode 1 keeps it behind side 4's cloze. Zach,
   2026-10-31: *"when i heard words like かんしゅう i genuinely don't know which one it is
   … if it's reading=false then the emoji is moved to the top"*. 観衆 / 慣習 / 監修 sound
   the same, and the sound is the prompt. The instruction text is unchanged, so every
   card keeps its emoji (decision 7). **Side 2, not side 1**: on side 1 it became the
   whole question, with the word and audio a press away (44). Sizing reads content only
   (`contentText`, no button labels) and counts graphemes, not code points.
61. **A field shows its KIND (type + role, `fieldKind`), and a derived kind is read-only in
   the editor.** 2026-11-05. Zach: *"the `type` wouldn't be plain text, but rather
   something like `ふりがな` … same with かな主流, the type doesn't even say boolean, and
   same with 型"*; of 読み, *"i never write there by hand"*; of 型, *"fully read only, if
   we really have problem, then we will add that, im following yagni principle"*.
   * `fieldKind()` (`src/fields/kinds.ts`) is the one answer for every screen. **Derived**
     — Reading (読み), Pitch accent (型), Accent marks (OJAD) — is the editor's whole
     read-only rule. No override; a wrong value is a script's fix (`scripts/sync-set.ts`).
   * 読み carries role `reading` (head word as input); a plain field named 読み with no
     role still counts (`effectiveRole`). Text ⇄ Reading is the one kind switch.
   * **Mochi's four unused types (Long text, Furigana, Dictionary, Image search) are
     DELETED** — *"what's the difference between plain text and long text tho?"* (none),
     then *"it's not even a spark joy lol, just delete them"* — from code and
     `schema.sql`'s CHECK, with no version bump (an existing table keeps the wider CHECK).
   * Zach: *"Filled for you, read-only, and Generated … are basically the same thing,
     what's the reason that we are dividing them?"* So generated fields read the same
     in the editor (`filled from 例文 — …`). **Editing a field empties the derived fields
     downstream of it** (`staleDerived`, through generators: 単語 → 例文 → OJAD) to `""`,
     never deleted (a deleted row does not travel), for the helper to refill. Until then:
     no label rather than a wrong one (8).
62. **A missing generated part is MADE when its card is shown — any card — and there is no
   "generate" button while it is being made.** 2026-11-05. Zach: *"when all the generated
   properties are loading, i want some skeleton are loading animation... something to let
   me know that it's not freezing, and it shows the generate button, so i might
   accidentally click them, i have to know which one
   is genuinely hasn't generated and which one is loading, i mean, generate button is
   probably useless, even, because if we can see the button it means something is not
   generated, and we might as well generate them right now"*. `autoFill` asks `cardGaps`
   for every card on screen and makes what is missing once. States: `pending` /
   `generating` pulse; `missing` (tried, still absent) carries "try again"; `ready`.
   Existing clips are never redone (CLAUDE.md's answered question 2 is about REgeneration).
   **A typed `#tag` becomes a tag** when the text lands (`src/cards/tags.ts`), add-only —
   *"the tagging is not working anymore"*: it never had for a new tag, since only the
   import wrote `tags`.
63. **An emoji line is emoji: the first run of emoji, nothing else** (`cleanGenerated` in
   `src/generate/llm.ts`). 2026-11-06, over a reversed 断片 card whose line read "Sure!
   Here is the word 断片 described using emojis: 🔪🧩": *"i want you to replace all the
   emoji section that contains text lol, like this one it just says the answer out right
   😭"*. 1,173 of 10,162 emoji generations carried letters. Keep the first run with
   its joiners; stripping only letters would double an explanation's emoji. **Cleaned on
   READ** in `storeTextResolver` (every device's stored copy, never rewritten) and by the
   Worker before it caches. A line that cleans to nothing is not there: a gap, made again.
64. **Edits travel as a delta too** (`src/sync/sent.ts`), diffed against a FINGERPRINT of
   what this device last sent. 2026-11-10: Zach saw every open download ≥5 MB and asked
   whether that was really a 差分. It was not: 51 made grades a delta and left every
   other write on the full payload (a 5.31 MB base, ~1 MB brotli, ~8 s to merge on the
   phone). The base is the right size for its job; the fix is not sending it for one card.
   * **The fingerprint**: one hash per card, template, field, deck, setting and retired
     clip; the delta's `edits` are the groups whose hash changed, merged through the same
     `mergeSync`. **A fingerprint, not a clock** — values have no clock, and a watermark
     trusts every writer to stamp; a hash needs nobody's cooperation.
   * **Merge guarantees unchanged**: no apply path deletes a row it was not sent. A card's
     values never travel without its flag row. `test/sync-edits.test.ts` asserts
     EQUIVALENCE with merging the full base, table by table.
   * The fingerprint lives in `localStorage` beside the mark (~208 KB); no fingerprint →
     the FULL payload. Re-taken after a merge only when nothing local is unsent. The
     mailbox dedupes a delta by its body. The sync button follows the same rule.
   * Full payload still when the delta passes 64 KB or the stack 512 KB; the hide-time
     `keepalive` send stays grades only.
   * **`SYNC_VERSION` 2**: a v1 device would read an edit delta as grades and lose it, so
     it refuses until reloaded; a v1 payload still merges (`OLDEST_SYNC_VERSION` 1).
   * One new card: 3.41 MB base → **784 B** (5.31 MB live → under 1 KB on the wire).
65. **A minor means "update every device" or a milestone; small features ship as
   patches.** 2026-11-11, amending 59. Zach: *"it feels like we are releasing minor version
   every other day lol"* — v0.6.0 to v0.9.0 in twelve days, because 59 defined a patch as
   "a deploy that ONLY fixes things".
   * **minor** — a change to `SCHEMA_VERSION` / `SYNC_VERSION` / `ARCHIVE_VERSION`
     (enforced: `release` refuses a patch for it), or a milestone: something he would tell
     a friend the app can now do, named in the tag message.
   * **patch** — every other deploy: fixes AND small features, one per deploy.

66. **An imported card's TEMPLATE travels in sync — set by a newer clock, healed where
   missing, never removed.** 2026-11-11. Zach, showing `dissident` on the tablet as plain
   `dissident --- a person who opposes official policy…` and on the laptop with audio, an
   example, an emoji hint and a YouGlish link: *"because this is how i see it on the
   screen, it has everything"*.
   * **The gap.** Only cards MADE in the app (`local = 1`) carried their template, in
     `archive.localCards`. An imported card moved with `setTemplate` sent its new field
     VALUES, which merge on the card clock, and not the switch. Measured in a merge of
     every device's payload that day: 47 imported cards held values for a template they
     were not on, 17 of them still template-less (dissident, dogmatic, obscene,
     substrate, vis-à-vis; すずらん, たまねぎ, 切る, 巡る, 果て, 汚い …; こだわる, たれ).
     The only card-row write the app makes that did not travel; archive, pin and voice did.
   * **Now** `CardFlags.templateId` rides on every card's flag row (present only when set;
     `templatesCarried` says absence means none — the shape `voice` already had), and
     `mergeSync` has its own rule: a set template the peer decided LATER is taken; a card
     with NO template here takes the peer's whatever the clocks say — the bug's own
     signature, and the clocks cannot settle it because the flags rule had already copied
     the laptop's clock to every device; and sync NEVER REMOVES a template, because a stale
     device's clock can be newer for an unrelated reason (a pin, a field edit's
     `touchCard`) and its "none" would undo his switch everywhere. The price, accepted:
     moving a card TO no template stays on the device where it was done.
   * `SYNC_VERSION` 3: a version-2 device would have merged the payload, ignored the
     template and never read it again. Version-1/2 payloads still merge and move no template.
   * **The repair is automatic** once the laptop — where the switches were made — sends a
     version-3 payload: every card's flag row changed, so its first send is a full one.

67. **A word clip is made from its 読み AND 型, and waits for the 読み.** 2026-11-13.
   Zach on 数隻: *"it was saying かずせき lol"*, and on the first plan (send the reading):
   *"but it wouldn't know the accent between 塔 and 問う"*.
   * **The gap.** The automatic fill (decision 62) sent the voice plain text; the reading
     travelled only on a REDO, and the accent never. 165 word clips with kanji were made that
     way in the cloud since October (none redone); 数隻's was made on 2026-10-25, before the
     helper had filled its 読み. The batch pipeline always sent `<phoneme alphabet="yomigana">`
     built from reading + accent (`speechSsml`) — the app's path never did.
   * **Now**, for the head word's clip on a card whose template has `型`
     (`wordPronunciation`, `src/review/gaps.ts`): a kanji word with no 読み WAITS — not made,
     the next showing after the helper's pass makes it; otherwise the clip carries
     `pronounce: {reading, accent}` — 読み (or the kana head word) and 型 read back by
     `accentOfLabel` (平板 0, 頭高 1, 中高 (n) n, 尾高 the last mora). No usable 型 (decision
     22's six, multi-phrase labels): no accent, no guess. Auto-fill, "try again" and redo all
     send it.
   * **Not part of the clip's identity.** The key stays text/voice/lang/options, so no stored
     clip — the ~3,900 imported ones included — looks missing because of it, and nothing is
     remade by itself. Fixing the 165 is a redo, one by one or as a batch, and only on his word.
   * Sentences are not covered: the TTS rule is no accent notation on a sentence. Their
     misread kanji (港 → こう on 数隻's own sentence) are a reading problem, separate.
68. **Text is written by Claude Haiku 5.5 first; Gemini Flash is only its fallback.**
    2026-11-15. Amends the 2026-11-10/11 order (Gemini first, Haiku when it refused).
   * His words: *"Let's use Haiku instead. Because I paid … $60 per year just to use Mochi
     flashcard … I'm tired of fighting with the cheap solution … It's time that we can
     leverage our own app and customization."*
   * The cost, measured that day: 581 text generations in the cloud store over 26 days
     (2026-10-20 to 11-14) — ~22 a day, a median of 18 on card days, 177 on the busiest.
     At Haiku 5.5's $0.10 / $0.50 per MTok and ~100 input / ≤400 output tokens per call
     (Hashigo calls it at `effort: "low"`), that is about $1.70 a year; ten times the pace
     is ~$17. Estimated, not billed — the Anthropic console has the real figure.
   * What lost on the way: Gemini's free tier is 20 a day per model, so batch days spilled
     onto Haiku anyway; local models on his RTX 5060 Ti (qwen3:8b, gpt-oss:20b, Qwen3-Swallow
     8B, LLM-jp-4.1 8B) wrote wrong or awkward example sentences — LLM-jp, the best, got 5 of
     35 wrong (著す for a note, 科す for a tax) on 2026-11-15; GPT-OSS-Swallow 20B would not
     run under Ollama. Haiku wrote 12 of 12 correctly on 2026-11-11.
   * Gemini stays behind it because it is free and independent: an Anthropic outage or
     overload still gets a line. The cache is keyed on the prompt, not the model, so no
     stored line is remade.
   * Its model was changed to Sonnet the same day: decision 69.
69. **Text is written by Claude Sonnet 5.5 first; Gemini Flash stays its fallback.**
    2026-11-15. Amends 68's model, nothing else.
   * His words: *"Let's just use Sonnet, because I cannot risk memorizing weird sentence
     using weird particles. You know, each card I will review like probably 10 times or
     something, and those sentences would stuck in my head forever. So I think it's worth
     the investment, right?"*
   * The test (same day, the 35 words of the LLM-jp test, example sentences only):
     Haiku 5.5 through the live Worker at `effort: "low"` — 33 natural; 繕う came back as
     「繕う、体裁を取り繕って、その場を何とか繕った。」 and 沁み沁み as しみじみ, so the
     card's spelling was missing. Haiku at high effort — 34; both fixed, but 浸かる became
     「疲れた体を温かい湯に浸かって癒やした」 (浸かる takes no を). Sonnet 5.5 — 35, with two
     quibbles (「専ら読書ばかり」 says it twice; a whale in an aquarium). The high-effort
     and Sonnet runs were subagents given Hashigo's exact prompt, seven words at a time,
     not the Worker itself: evidence of the model, not of the exact call.
   * The cost, MEASURED after deploying (v0.10.8): the 35 words × emoji, sentence and
     translation through the live Worker as probes (`options.probe`, which report real
     token counts — `probeEffort` in `cloud/mailbox/src/generate.ts`) averaged 98 input
     and 23 output tokens a call. At $2 / $10 per MTok and ~8,000 calls a year that is
     **about $3.40 a year**, not the ~$35 estimated before (which assumed up to 400
     output tokens of thinking). Effort barely moves it: medium $3.39, high $3.50 —
     Sonnet hardly thinks on a one-line field.
   * Through the live Worker Sonnet was NOT flawless, one run per effort: low wrote
     沁み沁み as しみじみ and 繕う as 取り繕う; high wrote 「毎週末new新しいレシピ」 (a stray
     English word) and 鯨 as クジラ; medium had nothing wrong, only quibbles (「暫時の間」).
     Every model tested slips about once or twice in 35, and the commonest slip is the
     same one: the card's word missing from its own sentence, spelled another way.
   * Why it is worth it, in his terms: a card is reviewed about ten times, so a sentence
     with a wrong particle is not a one-off cost — it is drilled. Haiku's mistakes were
     ones he could miss.

70. **A Japanese example sentence must carry the card's own word, or it is written again.**
    2026-11-15. `sentenceProblem` in `src/generate/llm.ts`, used by the Worker's chain.
   * His words: *"Add the check now."* — after the tests showed every model slipping the
     same way, and knowing it restarts publishing gate 1's week (RELEASE.md).
   * What it catches, from that day: 沁み沁み written しみじみ (Haiku low, Sonnet low), 鯨
     written クジラ (Sonnet high), 「毎週末new新しいレシピ」 (Sonnet high). Run over the 7,636
     Japanese example sentences in the dev database, it flags 19 as missing their word,
     nearly all real (需要 → 必要, 意思 → 意味, 保つ → 守る, 過ぎる → すぎる); the two
     borderline are 目が点になる → 目は点になった and the variant kanji 搔く / 掻く. Its
     English rule flags 1,986 Mochi-era lines, which appended translations; a NEW line is
     asked "Don't translate" and Sonnet broke that once in 105.
   * How it matches: the stem (trailing hiragana dropped), so 繕う passes 繕って; NFKC on
     both sides (団⼦ is a Kangxi radical); an all-hiragana word is skipped (it may be a
     reading, decision 10), as are grammar patterns (～てこそ), English words and words with
     Mochi markup left in them. Two or more lowercase Latin letters in a row are an English
     word; capitals (SNS, AI) pass.
   * What happens on a miss: one more try from the same model, then the next provider, each
     miss named in the card's "try again" when all fail (decision 62). Worst case four calls
     — a fraction of a cent.
   * Only new lines. A line already cached is served as it is: a sentence he has already
     reviewed is not swapped behind his back.

71. **Late night keeps a day's plan open past midnight, and ends itself with the plan.**
    2026-11-15. Settings → "late night"; the setting `session.late-night` holds the date.
   * His words: *"I need like an emergency mode that like for any day that I don't have time
     before midnight, I can turn on that mode and then it won't reset at midnight, so it would
     be like I can still review it as if it's still during the day. And once I finish
     reviewing, it just resets just like normal, and then it turned off that mode
     automatically."*
   * A page left open over midnight already kept its plan (`app/new-day.ts`); what reset was
     opening or reloading the app after midnight, which built the new day's plan. With the
     mode on for yesterday, `buildSession` builds from yesterday's last millisecond: the due
     cards of that day, its ten new tracks less those already met (after midnight included),
     and a count of answered that includes the grades made after midnight.
   * ~~Grades are written at their real time.~~ Changed the same night (v0.10.12): a grade
     made past midnight in the mode is written at the kept day's last millisecond, so the
     card's history says the 15th and its next interval counts from the 15th. His words:
     *"and the review will be marked on the card as 15 instead of 16 right?"* — "as if it's
     still during the day" meant the grades too. The timestamp is off by at most the hours
     he stayed up; a real-time stamp was off by a whole day in the schedule. Decided at
     grade time (`lateNightStamp`), so a plan built at 23:50 and carried past midnight gets
     it too.
   * One day back only: a setting left on does not pin the app to last week. "Go back to
     yesterday" is offered before 06:00, for the night he forgot to switch it on.
   * **It ends at 06:00, finished or not** (2026-11-16). Until then it ran through the whole
     next day, to the following midnight. His words: *"so for the emergency mode, i thought
     it would reset back to normal after 6 am?"* From 06:00 a reload builds today's plan and
     every grade is written at its real time, even on a kept plan still open on the page; the
     setting keeps its date until the done screen clears it, and Settings shows it as too
     old. `LATE_NIGHT_ENDS_HOUR` in `src/session/late-night.ts`.
   * The done screen of the WHOLE plan clears it (a deck or silent focus is a slice, and
     does not), if 06:00 has not already. Past midnight, the page then reloads into today the next time it comes into
     view, as after any finished day.
   * The setting syncs like the others, so switching it on at the laptop reaches the phone
     on its next pull, and finishing on either switches it off for both.
   * **The day after starts when the mode ends** (2026-11-16, v0.10.11). Grades made after
     midnight are dated the new day, so v0.10.10 let the kept day's late new cards use up the
     new day's ten and start its bar part-full. Switching off past midnight now stores the
     moment (`session.late-night-ended`), and that day counts only grades after it. His words
     on finding it: *"you know what i wanted but you didn't do it?"*

72. **Agents DEPLOY their own finished work without asking.** 2026-11-16. Amends 59 (which
    left the deploy to his word) and extends 24 (commit and push) one step further.
   * His words, the night after late night (71) was built and released but sat undeployed
     while he was out: *"i was on my bike, riding to the onsen already, i spoke in via mic,
     sent, and closed my phone, hoping that it would deploy before i even reach onsen, i went
     into the onsen, spent time there, coming back, and was shock..."*. Even asking up front
     would have failed: he was not looking at the phone.
   * The run: gates green, `npm run release -- patch` (or `minor`, decision 65), push the
     commit and the tag, `npm run app:build:cloud`, `npx wrangler@4 deploy` in `cloud/app/`,
     then read the live version file to confirm. Report it as live, not as waiting.
   * Why it is safe to do unasked: the release gate refuses an untagged or dirty build, and a
     running app never reloads under a card he is halfway through — it offers a bar
     (`app/update-check.ts`); away five minutes, it reloads into the boot screen's sync.
   * Not deployed: work he said to hold, and a run that ends with gates red.
73. **Settings has "fill generated parts for offline": the next 3 days' cards, made now.**
    2026-11-18. Extends 62, which only makes a card's missing parts when it is shown — so
    offline, an unfilled card stays unfilled. Zach, before a 2-hour flight: *"i want a
    button to like, fill all generated field value on my phone so that i can press it
    tonight"*. It covers every card due within 3 days plus `new.limit × 4` new cards
    (`upcomingCardIds`), three cards at a time through the same `cardGaps` path as 62, and
    stops after 5 failing cards in a row (offline). It never redoes an existing part.
    * 2026-11-25: a clip counts as present only if THIS device holds its bytes
      (`playableAudioHash`), the same test playback uses. 数隻's word and sentence clips sat
      in the Worker's cache from Nov 12, yet the phone showed "try again" offline: the fill
      had seen their addresses and skipped them. A failing part no longer stops the rest of
      its card. Without a store (`scripts/fill-generations.ts`) the old address test stays.
    * 2026-11-30: the new cards are predicted per DAY, with and without the chain (74).
      On a flight Zach met 大胆不敵 unfilled, after pressing the button: 敵 (learned 10:22)
      opened 大胆 (10:25), which opened 大胆不敵 (12:21), and the prediction had only 敵,
      because it ran the chain once from the morning's state, and with the shuffle of the
      LAST day of the window. Now each day of the window takes `new.limit × (k+1)` cards in
      that day's order, chained and unchained (the word in its own place, for when its kanji
      is learned). Measured: 211 → 263 cards, ~98 → ~136 missing parts.

74. **A new card waits for what it is made of, as a chain: kanji → word → 熟語.**
    2026-11-28. Extends 54, which gated a word only on its unlearned 漢字 cards. Zach:
    *"for the 熟語 would it let me learn the word first, but because some of the kanji in
    the words has not been learned, it will give me the kanji first? like as a chain?"* —
    yes to all. A new card in 日本語 also waits for every unlearned WORD card its
    `Reference` links to (`[[自在|id]]` in 活殺自在), and that word waits for its own kanji;
    the gate takes the card's slot, as in 54, and a link loop is cut. Goes with the 漢検
    batch rule of the same day: a 熟語 half that is a word card is linked as the word, and a
    half jisho marks common gets its own card (潔白, 出世, 大胆, 終始, 一貫, 博学); an
    uncommon one (活殺) stays as kanji links. Measured on his data that day: the next new
    tracks open with 始 (for 終始, for 終始一貫), and no 四字熟語 comes before a linked word.

75. **A deck or silent focus serves part of today's plan; it never builds its own.**
    2026-11-29. Zach: *"i thought the schedule is build, with the chain, and the silent only
    pull from that lol"* — yes please. Until then a focus applied its filter BEFORE choosing
    new cards, so it spent the day's new-card limit on cards today's plan had not chosen
    and skipped the ones the chain (74) picked to unlock words. Measured that day: the whole
    plan's new cards were 始 常 茶 多 才 四 五 立 夢 新 plus five words; silent served 洞 削 戻
    銃 筒 伏 猫 掛かる 抹 酢 穫 臭 据 裸 — none of them in the plan. Now `buildSession` builds
    the whole plan (chain, tiers, the day's limit) and keeps the items the focus covers, so
    silent serves those ten kanji and the words wait, already unlocked, for normal mode. A
    focus therefore shows fewer new cards than before, by design.

76. **四字熟語 live in 日本語/言葉, and a card can now change deck through sync.**
    2026-12-02. Zach: *"i just realized that all 四字熟語 should be in 言葉 deck"*. They keep
    the 単語 template (Reading, the drawing canvas and `Reference` for the chain, 74), as
    頭脳明晰 already did there; plain compounds (懐中電灯, 自己紹介, 国際電話, 都道府県, 行楽日和,
    社交辞令) stay in 単語. Until then a card's deck was fixed at birth: a merge inserts
    unknown cards and leaves known ones alone, and the app had no move. A card's deck now rides
    on its own flag row (`deckId`, payloads marked `decksCarried`), last writer wins by the
    card's clock, like its template. First it travelled in a separate synced setting,
    `cards.moved`, to spare each device a one-time full resend (a new field changes every
    card's sent-hash, ~5–6 MB each). 2026-12-14, Zach: *"if it's tidier and we have to sync
    only once, then it's fine"*. The 31 moves were on every live device before the switch;
    the old setting stays in their settings, unread. `scripts/sync-set.ts --move`.

77. **"Preview" is the review screen, not grading; the card window is "view".** 2026-12-04.
    Zach: *"right now the preview is not preview, it's actually viewing the card — preview
    should show the actual review screen, except that we're not reviewing anything"*. The
    view's **preview** button loads that card into the review screen itself: the same prompt
    side, audio on entry, canvas, reveal steps and Reading rule, with a "preview · not graded"
    tag. Grading, the arrows, the tag and undo all end it without writing anything — undo
    because it would otherwise take back the last REAL grade (`holdUndo` in `ops.ts`) — and
    the view reopens. Forward direction only.

78. **Mochi's Microsoft voices never play: `audio.distrusted-voices`.** 2026-12-04. まみれ's
    sentence clip, imported from Mochi in `ja-JP-NanamiNeural`, said どろまみれだ*った (high
    through だ, measured) where OJAD and the card say どろま*みれだった; Zach heard it and checked
    OJAD. *"i don't trust nami anymore."* A synced setting lists voices no lookup returns
    (`["ja-JP-NanamiNeural", "ja-JP-DaichiNeural"]` on his devices): a card falls through to the
    Google fill voice, and a missing clip is made like any gap, with the card's reading. 6,776
    Nanami clips on 3,556 live cards, ~72k characters, within Google's free monthly allowance.
    The clips stay stored and `audio-gc` keeps them; clearing the setting brings them back. A
    setting, not code, so the corpus tests (built on Mochi's audio) keep testing review logic.
    * 2026-12-05: a word clip with no 読み waited forever (分掌: "this word's clip waits for its
      reading"). 3,332 of his cards never got a 読み, because the laptop helper refuses unless
      UniDic and OpenJTalk agree, and Nanami's clips had hidden it. A code fallback to the
      stored furigana shipped first (v0.10.30); Zach: *"don't you think it's easier to just fill
      the reading field instead of letting that read two fields and decide the logic?"* So 読み
      was FILLED on 3,294 cards from their furigana (`禁(きん)じ得(え)ない` → きんじえない), sent
      through sync, and the fallback removed: the clip reads 読み alone. Checked against
      OpenJTalk: 98.8% agree, and none of the 41 differences was a wrong furigana (a random
      sample caught けが人(にん) → にん first; the per-kanji rule now runs before the whole-word
      one). 48 cards still wait: no furigana, or furigana that isn't kana.

79. **One source per fact: the simplification pass of 2026-12-05.** Zach, after the 読み fill:
    *"do you think that there are any other places that we made it harder and more
    complicated than it should be?"*, then *"we'll do it across the code base"*. A read-only
    audit (three passes, findings verified) listed eight; he took all eight, in batches.
    * **Batch A.** Templates' speech fields ask for Neural2-C instead of Mochi's Nanami/Daichi
      (`template-set.ts --voice`), so a lookup gets the voice it asked for. The head word's
      furigana is its 読み (Mochi's stored furigana only without one), and redo reads 読み
      alone (the `accents` fallback and the `readingOverride` wrapper are gone). The sidebar's
      due counts and the dashboard's "today" use `planNow`, the plan's own day, so late night
      mode no longer makes them disagree with the plan.
    * **Batch B.** "Is there a clip?" has one candidate list (`audioHashCandidates`: asked voice,
      fill voice, minus distrusted and retired) and one "does it play" (`playableAudioHash`);
      the editor's speech check and redo stopped re-coding their own. The Worker's KV lookup
      stays its own (another system). The card's head word in its example sentence takes its
      型 accent (`head_word` in `tools/accent_sentence.py`; amends 43's "not cross-checked"),
      but ONLY when every difference stays inside the word: merging it can re-join its
      neighbours (いずれ彼女に flattened 彼女), and a blunter version broke する off its noun.
      Measured: 21 of 417 sentences change (ぶどう flat, 擁護 頭高, そつなく そ*つなく); those 21
      cards were re-marked.
    * **Batch C.** The scripts that write live data read it ONE way: `scripts/lib/mailbox.ts`
      (every slot's base and deltas) with one carry-forward rule, decided by the merge's clocks.
      Moving onto it found a real bug: the old rule compared against the devices alone and so
      dropped this slot's own sends they had not pulled yet (21 fresh OJAD lines). sync-set,
      ojad-fill, cards-add and template-set use it; the three one-offs (template-heal,
      accent-push, clip-redo) keep their own reading, which their logic depends on.
      **Card titles were NOT derived from the word field**, as first planned: measured, 506 of
      508 differences are deliberate labels (器（うつわ）, めす（雌）, はたち (as in 20 years old))
      or field markup that doesn't belong in a title (cloze `{{…}}`, `[[links]]`). The real
      defect was the duplicate check reading titles only; it now also matches the word field.
    * **Cleanups.** `stampNow` is `nowInHostOffset`; the queue uses the shared `isNewTrack`
      predicate instead of writing it twice; `furiganaReading` (used once, for the 読み fill)
      is gone. Kept on purpose: the exam target parsed in both `queue.ts` and `settings.ts`
      (one reading the other would loop session → scheduler → session).

80. **Three review modes: All · Commute · Silent.** 2026-12-12. Zach records the silent-only
    cards for YouTube and reviews the rest on the train, so the plan splits three ways: *"it's
    either one of these modes … everything, or no silent cards, or silent cards."* A switch at
    the top of the review screen shows each mode's count and the device remembers the last
    one. Commute is the exact complement of Silent over the same plan (decision 75): it never
    picks a card the whole plan didn't, and skipped cards stay due, untouched. A sync replan
    keeps the mode, so a merge on the train can't quietly put the silent cards back.

81. **The dashboard says when every 優先 card will have been seen once.** 2026-12-16. Zach
    asked how many 優先 cards are left "including the entire chain, and when it is 想定 to be
    done". The queue alone hides it: on 15 Dec it showed 11 優先 cards while 26 waited behind
    their kanji and halves (decision 74). So the worker plays the new-card queue forward day
    by day inside a rolled-back savepoint, each day with that day's shuffle, until the last
    優先 forward track comes up: `優先 · 26 waiting · 27 pieces first · all seen ~Tue 22 Dec`.
    The pace is his real one (first reviews per day over 21 days, zero days included),
    capped at the limit: the limit alone promised a day early. Only "seen once", not
    learned: *"we can just ignore learned or not learned, if i wanna know that i can add
    them later"*. It is its own request (~0.4 s on the laptop), filled in after the glance.

82. **Each user's devices sync only with each other; the owner's keys never move.** 2026-12-20,
    roadmap step 1/8 on the way to the friends beta. Before it, every device merged one
    mailbox, so a friend's device would have pulled his whole collection and pushed their
    reviews into it. Now the cookie names a user (`<user>.<expires>.<hmac>`) and the
    mailbox keys are scoped by user: his stay `payload:<device>` exactly where they were,
    anyone else's are `user:<id>:payload:<device>`, which a `payload:` listing never
    reaches. Leaving his keys in place, rather than moving them under a new prefix, means
    the step touches none of his live data. His old cookies (`<expires>.<hmac>`) read as
    the owner, so no device of his is asked for the passphrase again. Other users come from
    an optional `USERS` secret (id → SHA-256 of their passphrase) until accounts (2/8);
    dropping a user from it locks their cookies out at once. A non-owner gets no seed (403:
    they start empty, 3/8) and cannot list or read the generation cache, whose records hold
    card words; `/generate/` stays shared because it is content-addressed. The bearer token
    (his scripts, the tailnet mailbox) is always the owner. Pinned by
    `test/cloud-users.test.ts`.

83. **A user other than the owner starts from an empty collection.** 2026-12-20, Zach:
    *"then can't we do the onboarding now...?"* — roadmap 3/8 pulled forward to ship with
    82. At boot the app asks the Worker `/whoami`; only an explicit `{"owner": false}`
    starts empty (no seed fetched, the schema applied to a fresh database), so a network
    error, the dev server and the tailnet build keep the owner's seed path exactly as it
    was. The empty collection gets one deck, *My cards*, and one template, *Basic*
    (Front / Back), with FIXED ids (`src/cards/starter.ts`): sync carries cards and
    templates but not deck rows, so each new device must make the very same deck for its
    cards to travel. The done screen greets an empty collection with *welcome to hashigo*
    and a *make your first card* button that opens the new-card form, where Basic is
    preselected. Not yet: ~~decks a new user makes do not reach their other devices~~ (done in
    88); a Japanese starter template; the editor's hint still names
    単語 and 言葉. `HASHIGO_DEV_USER=<id>` plays a new user on the dev server, with its
    own sync folder. Pinned by `test/empty-start.test.ts` and `test/cloud-users.test.ts`.
84. **Sign in with Google; sign out wipes the device; one account per device.** 2026-12-20,
    Zach: *"can we at least maybe able to sign in and logout?"*, then *"looks amazing"* on
    the mock. The sign-in page offers *continue with Google* when `GOOGLE_CLIENT_ID` and
    `GOOGLE_CLIENT_SECRET` are set, with the passphrase folded under *I have a passphrase*.
    Google runs in Testing mode, so its test-user list IS the beta invite list. The
    callback trusts the id_token from Google's own token endpoint after checking aud, iss,
    exp and email_verified; `GOOGLE_USERS` maps an email to an id (Zach's to `owner`),
    anyone else gets `g-<16 hex of sha256(email)>`. Settings opens with an *account* row
    and *sign out*: it pushes the whole payload first, then erases the local database and
    localStorage and posts `/auth/signout`; if the push fails it says what is lost and the
    button reads *sign out and lose them*. The local database has no owner column, so the
    account a device holds is remembered in `localStorage["hashigo.account"]`; booting as a
    different account stops at *This device holds X's cards* and never opens, merges or
    uploads them. Pinned by `test/cloud-users.test.ts` (Google sign-in).
    No sign-in without Google, for now: 2026-12-20, Zach weighed a server-issued passphrase
    and email + password, then *"let's just keep it limited to google lol"*. Both need a
    per-account cap on paid generation, and email + password also a reset email and slow
    hashing; Testing mode already keeps strangers out.

85. **A new user starts with 梯 → 子 → 梯子, the chain on day one.** 2026-12-20, Zach:
    *"it would be interesting if the first card is seeded as 梯子, with our chain rule"*,
    then *"yes please"* to the plan. An empty collection now gets 日本語/漢字 and
    日本語/単語 (reverse on, as his), his 漢字 template, his 単語 template less 型, OJAD and
    かな主流 (his laptop helper fills those), Basic (decision 83), and three cards: 梯 and
    子 as 漢字, 梯子 as 単語 with 読み はしご, Reading on and a Reference linking both, so
    decision 74 serves 梯 and 子 first and 梯子 once both have a review. *My cards* is no
    longer made. Every id is fixed (`src/cards/starter.ts`), so each of a user's devices
    seeds the same rows and sync merges them; a setting `starter.japanese` marks it done,
    so a starter card the user deletes is not put back on that device. It runs only on a
    collection holding nothing but starter decks and Basic, never the owner's. The
    new-card form preselects 日本語/単語 and 単語. Pinned by `test/empty-start.test.ts`.

86. **A friend gets 100 paid generations a Tokyo day; the owner has no cap.** 2026-12-20,
    Zach: *"i mean, they could use sonnet too, but let's set a limit anyway lol"*. Friends
    keep the same provider chain as him (Sonnet, then Gemini). The Worker counts each
    uncached 例文, translation, emoji line or clip a user other than the owner makes, in KV
    under `quota:<user>:<day>`; a cache hit is free and never counted, so the shared
    starter cards (85) cost nothing after the first friend. Past the cap `/generate/`
    answers 429 *"that's today's generations used up — more tomorrow"*, which the app shows
    like any other failure. `FRIEND_DAILY_GENERATIONS` on the Worker changes the number.
    KV is eventually consistent, so two devices at once can overshoot by a few: it caps a
    bill, it is not a meter. Pinned by `test/cloud-quota.test.ts`.

87. **Everyone's 読み, 型 and OJAD come from the same pipeline: his laptop for him, Cloud
    Run for everyone else.** 2026-12-20, Zach on a friend's card: *"and the ojad is not
    even there..."*, then *"do you think we can let the cloud use my pc workflow...?"*, and
    Cloud Run over a tunnel to his PC. `tools/accent_service.py` serves the laptop helper's
    own `derive` and `sentence` in a container with the same pinned packages and his copy of
    UniDic; locally it answered identically to the laptop helper. It refuses any request
    without `X-Hashigo-Secret`. The Worker's `/accent/derive` and `/accent/sentences`
    forward to `ACCENT_URL` with `ACCENT_SECRET`, 50 items at most; down or not set up,
    they answer 503 `offline` and the app leaves the fields for a later open. The owner
    is unchanged: his laptop helper, never the service (56). Friends now get his whole
    単語 template (型, OJAD, かな主流 back), and 梯子 ships with 型 平板, a 例文 and its
    OJAD line made by the pipeline. Two leaks this exposed, fixed for everyone: a
    generator with an empty source shows nothing rather than `<<Translate>>`, and an
    empty cloze (`{{<< Reference >>}}` with no Reference) shows nothing rather than `{{}}`.
    Deploy steps: `tools/accent-service/README.md`. Pinned by `test/cloud-accent.test.ts`,
    `test/empty-start.test.ts` and `test/generate.test.ts`.

88. **Before strangers: a ceiling on the bill, a way to say something, and decks that
    travel.** 2026-12-20, Zach on launching (*"i'm thinking about launching on product
    hunt"*), then *"sounds good"* to the list. (1) All friends together get
    `FRIENDS_DAILY_GENERATIONS` uncached generations a Tokyo day (default 1000) on top of
    each one's 100 (86): it bounds one person with ten accounts, or a loop. The owner is
    never counted. (2) *send feedback* in the sidebar and in settings opens an email with
    the app version and device filled in. The address is a placeholder
    (`feedback@hashigo.invalid`, which can never deliver) until Zach picks one (he did: 90). (3) A deck
    made on one device now reaches the others: its flag row carries name, parent and
    position; an unknown deck is made (parents first) before its cards land, a newer
    rename or move wins by the deck's clock (renames and moves now touch it), and a
    deleted deck leaves a tombstone in `decks.deleted`, a union like retired clips, so
    another device's copy doesn't bring it back; a deck that still holds cards is never
    dropped. An older build's rows carry no name and make no deck. On his collection two
    copies merge with no deck made or dropped; the first push after this sends his 39
    deck rows again (~5 KB). Pinned by `test/cloud-quota.test.ts`,
    `test/feedback.test.ts` and `test/sync-decks.test.ts`.

89. **A user other than the owner can delete their account; privacy and terms are linked.**
    2026-12-20, on the pre-launch list. *delete my account* in settings (never shown to the
    owner, and the Worker refuses him) asks once, then the Worker deletes every key it holds
    for that user (`user:<id>:`, `account:<id>`, `quota:<id>:`) and records `deleted:<id>`,
    which refuses every cookie issued before it, so a second device still signed in can't
    upload it all again. This device's copy goes as at sign-out, and the sign-in page says
    so. Signing in afresh later starts a new, empty account. The shared generation cache
    holds no one's data and stays. `/privacy` and `/terms` are open pages linked from the
    sign-in page and settings; Zach approved their text the same day; it lives in
    `cloud/app/src/legal.ts` as markdown, rendered there.
    Pinned by `test/cloud-users.test.ts`.

90. **Feedback goes to a Suisei form.** 2026-12-20: Zach pointed at his own form builder,
    Suisei, over an email address, and made the form. *send feedback* opens
    `wmcmo.github.io/suisei/app.html?form=f5d9mmdme5bkgvbj8` in a new tab, with `version`
    and `device` (the user agent) in the link, which fill the form's hidden fields of
    those names. It replaces 88's placeholder address. Suisei sends no notifications, so
    he reads the responses there. Pinned by `test/feedback.test.ts`.

91. **The owner's 読み, 型 and OJAD come from the cloud too; his laptop helper is the
    fallback.** 2026-12-20, Zach on *"what if we just upload the workflow to cloud 100%"*,
    then *"yes please"* once the service was live. Behind the Worker every device asks
    the accent service first (87); on his laptop, if it can't be reached, the helper on
    127.0.0.1 answers as before (56). His phone now fills new cards itself instead of
    waiting for the laptop. Without a Worker (dev server, tailnet build) it is the helper
    alone. The fill itself, his adjudications and the refusals all run in the app, so
    nothing about the answers changes: the service gave identical answers. The helper's
    scheduled task stays until a quiet week shows it isn't needed. Pinned by
    `test/accent-sources.test.ts`.

92. **Sentence audio and OJAD lines are checked against each other, not trusted.** 2026-12-31,
    Zach heard しゅを for 毎晩酒を and じんを for 長年人を, asked *"so you are saying that our
    ojad line could be wrong"*, then *"fix them all please"*. Google's voice and OpenJTalk each
    pick a reading, and neither sees the other's. 3,368 sentence clips were transcribed to kana
    with Whisper large-v3 (local, kana tokens only, since kanji hides a misreading) and compared
    with their lines: 44 lines, 9 Google clips and 9 読み were wrong and are fixed. Phrase fixes
    live in `READING_OVERRIDES` (`src/accent/sentence.ts`), word-class ones in
    `tools/accent_sentence.py`. Not covered: accent positions, a reading both get wrong the same
    way, and 430 sentences with no clip. The 2,632 with only a Mochi clip were then checked with
    unsaved previews in Google's voice (*"yes please"*): 33 said a word wrong, 8 used another
    real reading than the card and 7 sounded doubtful, so all 48 were made with the card's
    readings before any device asked for them. 一目's 読み is ひとめ and 疎行列's そぎょうれつ.

## Ratified 2026-08-22 — small calls an agent had made without authority

`OVERNIGHT.md` §4 (in `notes/archive/`) listed ten; five were settled by later
decisions, and Zach took the remaining five as recommended:

* **A `---` inside a field value stays a horizontal rule**, not a side break (only card
  `EPp9rse6`). His reasoning: *"it doesn't matter if I divide a card, I still have to
  remember all of them anyway, and If i fail one, i fail the whole card"* — the fix is
  splitting the CARD, which is authoring, not parsing.
* **The CommonMark emphasis deviations stay** — his corpus broke the standard rule
  (`\*` jisho wildcards, underscores in filenames, `路_線_図` italicised).
* **The dashboard keeps zero JavaScript** (battery), and no VALUE on it is hover-only:
  each heatmap year carries a `<details>` table, one row per active day.
* **The heatmap keeps 4 colour bins** — a 5-step ramp failed contrast.
* **`tags` keeps 20 rows for 19 real tags** (`Dialect` is a childless ancestor); any
  count filters `cards_direct > 0`.

`orphanFieldValues` reports **235** (143 on templated cards + 92 on cards with no
template; 137 carry real text), asserted in `test/transit.test.ts`. The values are
imported and stored; they simply have no field to render them.
93. **A new sentence clip is told how to read its kanji, by the card's OJAD line.** 2026-12-31,
   Zach, after 入れる was read はいれる: *"how are you fixing them? hard coding everything?"*, then
   *"yes please"* to sending the line's readings. Until now the voice got the plain sentence and
   chose its own readings; 41 clips had been fixed one at a time.
   * **How.** `readingsFromLine` (`src/accent/readings.ts`) fits the sentence's own kana to the
     line and gives each kanji word what is left between them; the clip request carries them as
     `readings`, each with its place in the sentence, and the voice gets `<sub alias>`. If the
     card has no line yet (a new card's clip is made before its line), the app asks the analyser
     for that one sentence first. Auto-fill, "try again", redo and offline filling all do this.
   * **Whole words.** Google returns the very same audio when a word is given the reading it had
     already chosen, but only for a whole word: 入 = い changed the sentence, 入れる = いれる did
     not. With verbs kept whole, 474 of 500 sentences came back byte-identical, so their pitch is
     untouched. Of the 26 that changed, 18 got another reading; the rest kept theirs.
   * **The price.** If the line is wrong, the clip is now wrong the same way, and comparing the
     two finds nothing. Accepted: the first full check found 41 wrong clips to 6 wrong lines.
   * No analyser in reach: the clip is made without readings, as before. A number and its
     counter are left to the voice. Clips already made are not remade by this.
94. **The laptop accent helper is gone; the cloud service is the only source.** 2026-12-31,
   Zach: *"like there are two many moving parts of our app that I don't even know what is
   going on anymore"*, then *"yes please"* to removing it if nothing needed it. Ends 56 and
   the fallback in 91.
   * **Checked first.** From 20 to 31 December the service answered all 19 of the app's
     requests with no failure. Every one was the same size, so the same card: 黄金色, whose 型 the rules leave empty,
     asked again at each start. So no new card was made in that time, and the helper had
     nothing to do either; the service has yet to fill a real new card on its own.
   * If the service can't be reached, the fields stay empty and fill the next time the app
     opens. A card he just made says so.
   * The dev server and the tailnet build have no service behind them and fill nothing.
   * The Python stays, as `tools/accent_answers.py`: the service runs it. The scheduled task
     is saved in `build/hashigo-accent-helper-task.xml`.
95. **The dashboard shows active learning time.** 2026-12-31, Zach: *"i want active learning time
   on dashboard too"*. A tile for today and a bar for each of the last 14 days.
   * **The rule** is the one behind the answer he had just been given about that day's 100 cards:
     add up the time each card was open, and leave out any card open longer than 5 minutes
     (`LEFT_OPEN_MS`). Not capped at 5 minutes: such a card adds nothing. The limit is that long
     because writing practice makes minutes on one card real study.
   * On his data that day: 1h 24m, with 6 cards left out; every card counted would say 3h 16m.
   * The full report still adds up every duration, so its hours run higher.
96. **The dashboard takes four things from Mochi's.** 2026-12-31, Zach compared the two and said
   *"agreed"* to: totals beside the period before, one range picker, the year heatmap, and
   two-tone deck bars.
   * **Range picker:** 14 days, 12 weeks, 12 months, for reviews, active time and new tracks. The
     forecast stays at 14 days. Weeks are seven days ending today, so none is part-full.
   * **The period before** is a real total. Mochi prints one point of the line there. 12 months
     compares with the same dates a year earlier, so a part month never meets a full one.
   * **The year** fits the panel without sideways scrolling, and a press prints the day.
   * **Well known = a year or more between reviews.** 21 days, the full report's "mature", was
     tried first: 8,866 of his 9,010 learned tracks passed it, so the bar said nothing. A year
     splits them 4,795 to 4,215 (the November copy of his data).
   * **One "remembered".** Every percentage on the page leaves out a new card's first press. "done
     today" and the last-30 and all-time tiles used to count it. The full report still does.
   * **Skipped, with Zach:** the interval chart, exact dates, the cumulative chart, a deck filter.
   * **Bars are 70% of their column, 36px at most.** 2027-01-02, Zach asked if they were too thick,
     then twice if the gap was too wide. 60% left gaps 80% as wide as the bars.
   * **Two columns from 1024px wide.** 2027-01-02, Zach: *"on laptop, you can even do 2 colums"*.
     The panel grows from 680 to 1080px. Reviews sits beside active time, and the long deck list
     runs down the right of the other charts. Phones keep one column in the same order.
     They were 3px apart, so 12 weeks on a laptop read as one block. The press target stays full width.
97. **A card's deck is changed from the editor's header.** 2026-12-31, Zach, with a screenshot of
   "edit · 日本語/単語": *"i should be able to edit the deck from up top right there"*. The deck's
   name there is a button. It opens a searchable list: the four decks worked in last, then all.
   * **Saves at once**, like the template and every field in that editor: there is no save
     button to wait for. Undo puts the card back.
   * **Only the deck and the card's clock change** (`moveCard`), and 76 already carries that to
     the other devices. Reviews, schedule, tags, template and values stay.
   * **Its directions stay too.** A card is given its tracks when it is made, so one moved from
     数字 (one way) to 単語 (both ways) doesn't gain a reverse, and the other way round it keeps it.
   * Archived decks aren't offered. On a phone the search box waits for a tap, because the
     keyboard would cover half the list.
   * The backup file still carries no move of a card that came from Mochi; sync does.
97. **Sheets and toasts fade in; the review loop does not.** 2027-01-01, Zach asked what motion
   could polish and said *"sounds good"* to two fades: sheets, menus, previews and the
   sidebar's dimming, then the toast. They used to appear in a single frame.
   * 150ms in, closing instant. The sidebar's dimming takes the drawer's 180ms both ways.
   * **Not on reveal or grading:** the next card shows 65-90 ms after a grade (laptop), and a
     300 ms animation on every card would be the slowest part of the loop. A fade on the next
     card, 100 ms or less, was offered as optional and is not built.
   * A sheet opened within 300 ms of another closing does not fade, or the dim would blink.
98. **A UI change is shown to Zach before it is committed.** 2027-01-02, amends 72. His words: *"if it's
   related to ui changed, then before deploying, you send me screenshot"*, then *"or rather, before a commit"*.
   * Screenshots from the local dev server, phone and laptop width, then wait for his OK before
     committing. Waiting is how the agent read it; he asked for the screenshot.
   * Everything else still commits and deploys without asking (72).
