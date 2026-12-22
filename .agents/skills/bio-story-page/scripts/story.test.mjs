import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildStory, markdown, publish, writeStoryPage } from './story.mjs'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const repo = new URL('../fixtures/sample-repo/', import.meta.url).pathname

test('counts come from the files', () => {
  const s = buildStory(repo)
  assert.deepEqual(s.counts, { stories: 3, eras: 2, photos: 1 })
})
test('nothing marked sensitive or do-not-publish appears', () => {
  const json = JSON.stringify(buildStory(repo))
  assert.ok(!json.includes('SENSITIVE-EVENT'))
  assert.ok(!json.includes('PRIVATE-QUOTE'))
  assert.ok(!json.includes('private-photo.jpg'))
})
test('eras keep life order and their events', () => {
  const s = buildStory(repo)
  assert.equal(s.eras[0].title, 'Childhood')
  assert.equal(s.eras[0].events[0].id, 'E1')
})
test('next question is the first item that is nothing but a quoted question, never words an item quotes', () => {
  assert.equal(buildStory(repo).nextQuestion, 'Who else lived in the courtyard house?')
})
test('the example era is skipped', () => {
  assert.ok(!buildStory(repo).eras.some(e => e.title.includes('Example')))
})
test('people skip the readme and the last thing told is the newest public quote', () => {
  const s = buildStory(repo)
  assert.deepEqual(s.people, ['Aunt Mei'])
  assert.equal(s.lastAdded.at, '2026-01-15')
  assert.equal(s.lastAdded.era, 'Childhood')
})
test('a marked people file is not listed, and a marked era heading drops the whole era', () => {
  const s = buildStory(repo)
  assert.deepEqual(s.people, ['Aunt Mei'])
  const json = JSON.stringify(s)
  assert.ok(!json.includes('HIDDEN-ERA-EVENT'))
  assert.ok(!json.includes('Hidden years'))
  assert.ok(!json.includes('Uncle Hidden'))
  assert.deepEqual(s.counts, { stories: 3, eras: 2, photos: 1 })
})
test('front matter is per-reader, image-off and silent, with no undocumented keys', () => {
  const fm = markdown(buildStory(repo)).split('---')[1]
  assert.match(fm, /^to: Lin$/m)
  assert.match(fm, /^images: none$/m)
  assert.match(fm, /^voice: none$/m)
  assert.ok(!/noindex/.test(fm))
})
test('the hub command quotes the file path', () => {
  const hub = publish(repo, 'hub', { dryRun: true })
  assert.ok(hub.command.endsWith(`'${hub.file}'`))
})
test('markdown has the sections in order and no em dashes', () => {
  const md = markdown(buildStory(repo))
  assert.ok(md.startsWith('---\n'))
  assert.ok(md.includes("# Lin's story so far"))
  assert.ok(md.includes('3 stories · 2 eras · 1 photo'))
  const order = ['The last thing you told me', 'Your life, so far', '## Photos', 'The people in your story', 'What I would love to ask next', 'Say pause anytime']
  let at = -1
  for (const h of order) { const i = md.indexOf(h); assert.ok(i > at, h); at = i }
  assert.ok(!md.includes('—'))
})
test('publish --dry-run prints the commands and writes nothing', () => {
  const hub = publish(repo, 'hub', { dryRun: true })
  assert.match(hub.command, /publish-artifact\/scripts\/publish\.mjs '.*projections\/story-page\.md'$/)
  const fam = publish(repo, 'family', { dryRun: true })
  assert.equal(fam.command, 'pnpm fy story put lin-example --file -')
})

test('front matter has a non-empty summary', () => {
  const fm = markdown(buildStory(repo)).split('---')[1]
  assert.match(fm, /^summary: Lin's life story, as told so far$/m)
  assert.ok(!fm.includes('—'))
})
test('rewriting the page keeps the keys the publisher wrote back and replaces the body', () => {
  const dir = mkdtempSync(join(tmpdir(), 'story-'))
  mkdirSync(join(dir, 'projections'))
  const file = join(dir, 'projections', 'story-page.md')
  writeFileSync(file, '---\ntitle: Old\nsummary: Old\nid: abc123\nurl: https://example.test/x\n---\n\nOLD-BODY\n')
  writeStoryPage(file, buildStory(repo))
  const out = readFileSync(file, 'utf8')
  const fm = out.split('---')[1]
  assert.match(fm, /^id: abc123$/m)
  assert.match(fm, /^url: https:\/\/example\.test\/x$/m)
  assert.match(fm, /^title: Lin's story so far$/m)
  assert.ok(!out.includes('OLD-BODY'))
  assert.ok(out.includes("# Lin's story so far"))
  assert.equal((fm.match(/^title:/gm) || []).length, 1)
})

test('events keep the full date as written and a four-digit year', () => {
  const ev = buildStory(repo).eras.flatMap((e) => e.events)
  const by = (id) => ev.find((x) => x.id === id)
  assert.deepEqual([by('E1').date, by('E1').year], ['1950-03-11', '1950'])
  assert.deepEqual([by('E3').date, by('E3').year], ['1968-05', '1968'])
  assert.deepEqual([by('E4').date, by('E4').year], ['1975', '1975'])
})
test('markdown shows dates readably: day, month, year, and words as written', () => {
  const md = markdown(buildStory(repo))
  assert.ok(md.includes('- **March 11, 1950**: Born'))
  assert.ok(md.includes('- **May 1968**: First job'))
  assert.ok(md.includes('- **1975**: Moved'))
  const circa = markdown({ ...buildStory(repo), eras: [{ title: 'T', span: '', events: [{ id: 'E9', date: 'circa 1958', year: 'circa 1958', text: 'x' }] }] })
  assert.ok(circa.includes('- **circa 1958**: x'))
})
test('the last thing told keeps its full date, shown readably', () => {
  const s = buildStory(repo)
  assert.equal(s.lastAdded.at, '2026-01-15')
  assert.equal(s.quotes[0].at, '2026-01-15')
  assert.ok(markdown(s).includes('Childhood, January 15, 2026'))
})

test('without a name: line the display name is the first word of Who, and name is unchanged', () => {
  const s = buildStory(repo)
  assert.equal(s.displayName, 'Lin')
  assert.equal(s.name, 'Lin Example')
})
test('a name: line under Story page sets the display name, the title and to:, and keeps the full name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'story-name-'))
  cpSync(repo, dir, { recursive: true })
  const f = join(dir, 'SUBJECT.md')
  writeFileSync(f, readFileSync(f, 'utf8').replace('target: hub', 'target: hub\nname: Sunny'))
  const s = buildStory(dir)
  assert.equal(s.displayName, 'Sunny')
  assert.equal(s.name, 'Lin Example')
  const md = markdown(s)
  assert.match(md.split('---')[1], /^title: Sunny's story so far$/m)
  assert.match(md.split('---')[1], /^to: Sunny$/m)
  assert.ok(md.includes("# Sunny's story so far"))
})
