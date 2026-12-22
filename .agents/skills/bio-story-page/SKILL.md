---
name: bio-story-page
description: Turn this biography repo into "Your story so far", a page the subject can watch grow, and publish it. Use after processing a capture, or when someone says "update the story page" or "publish the story".
---

# Story page

Reads `chronology.md`, `quotes.md`, `media/INDEX.md`, `people/` and `STATE.md`, and builds a JSON story plus a markdown page: counts, the last thing the subject told you, eras with events, photos, people, and the next question (the first **Next Session** item that is only a quoted question).

## Commands

Run from the repo root.

- `node .agents/skills/bio-story-page/scripts/story.mjs render .` prints the story as JSON.
- Story shape: `name` is the full name from `## Who`; `displayName` is the `name: <display name>` line under `## Story page` in SUBJECT.md, or the first word of `name` when there is none. The page title, the `to:` default and the headings use `displayName`. Each event is `{ id, date, year, text }`. `date` is the full date exactly as written in `chronology.md` (`2025-03-11`, `2025-03`, `2025`, `circa 1958` or words); `year` is the four-digit year, or the text as written when there is none. The markdown page shows `2025-03-11` as "March 11, 2025" and `2025-03` as "March 2025".
- `node .agents/skills/bio-story-page/scripts/story.mjs markdown .` prints the page.
- `node .agents/skills/bio-story-page/scripts/story.mjs publish . --to hub` writes `projections/story-page.md` and publishes that file with the operator's publish skill. The page updates in place at one address: a rewrite keeps every front-matter key the publisher wrote back (`id:` and the rest) and replaces only title, summary, to, images, voice and the body.
- `node .agents/skills/bio-story-page/scripts/story.mjs publish . --to family` pipes the JSON to `pnpm fy story put <person> --file -` in `$FAMILY_APP_DIR`.
- Add `--dry-run` to print the command without running it. Leave out `--to` to use `target:` from `SUBJECT.md`.

Set `BIO_PUBLISH_CMD` to change the hub publish command. Its default is `~/.supersuit/bin/supersuit-lib run .agents/skills/publish-artifact/scripts/publish.mjs`.

## Settings

`SUBJECT.md` holds a `## Story page` section with two lines: `target: hub` or `target: family`, and `person: <slug>`.

## Privacy

A line, quote or media row marked `⚑ sensitive` or `⚑ do-not-publish` never appears. A media row with anything in its rights and sensitivities cell never appears. A marker on an era heading drops the whole era, and a marker anywhere in a people file drops that person. Entries tagged `_example` never appear. The page front matter is `to: <first name>` (a private page for its reader), `images: none` and `voice: none`; the host noindexes every page. The publish skill has no way to remove the hub's own share card from the link preview.

## Test

`node --test .agents/skills/bio-story-page/scripts/story.test.mjs`
