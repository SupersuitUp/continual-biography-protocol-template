#!/usr/bin/env node
// "Your story so far": turn a biography repo into a JSON story and a markdown page.
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const MARKER = /⚑\s*(sensitive|do-not-publish)/i

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '')

// Body lines of a "## <heading>" section, up to the next "## ".
function section(text, heading) {
  const out = []
  let on = false
  for (const line of stripComments(text).split('\n')) {
    if (/^##\s/.test(line)) {
      on = line.replace(/^##\s+/, '').trim().toLowerCase() === heading.toLowerCase()
      continue
    }
    if (on) out.push(line)
  }
  return out
}

export function parseSubject(repoDir) {
  const text = read(join(repoDir, 'SUBJECT.md'))
  const who = section(text, 'Who').map((l) => l.trim()).find(Boolean) || ''
  const name = who.split(',')[0].trim() || 'Your'
  const page = {}
  for (const l of section(text, 'Story page')) {
    const m = l.match(/^\s*([a-z_-]+):\s*(.+?)\s*$/i)
    if (m) page[m[1].toLowerCase()] = m[2]
  }
  const displayName = page.name || name.split(/\s+/)[0]
  return { name, displayName, person: page.person || null, target: page.target || null }
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// The four-digit year of a YYYY, YYYY-MM or YYYY-MM-DD date; any other text is returned as written.
function yearOf(date) {
  const m = date.match(/^(\d{4})(?:-\d{2}(?:-\d{2})?)?$/)
  return m ? m[1] : date
}

// YYYY-MM-DD becomes "March 11, 2025", YYYY-MM "March 2025"; anything else is returned as written.
export function readableDate(date) {
  const m = String(date).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)
  if (!m || +m[2] < 1 || +m[2] > 12) return date
  const month = MONTHS[+m[2] - 1]
  return m[3] ? `${month} ${+m[3]}, ${m[1]}` : `${month} ${m[1]}`
}

function parseEras(text) {
  const eras = []
  let cur = null
  for (const line of stripComments(text).split('\n')) {
    const h = line.match(/^##\s+Era:\s*(.+?)\s*$/)
    if (h) {
      const raw = h[1]
      if (/_example/.test(raw) || MARKER.test(raw)) { cur = null; continue }
      const m = raw.match(/^(.*?)\s*\(([^)]*)\)/)
      cur = { title: (m ? m[1] : raw).trim(), span: m ? m[2].trim() : '', events: [] }
      eras.push(cur)
      continue
    }
    if (/^##\s/.test(line)) { cur = null; continue }
    if (!cur || MARKER.test(line)) continue
    const e = line.match(/^\s*-\s+\*\*(.+?)\*\*\s*\((E\d+)\):\s*(.+?)\s*$/)
    if (!e) continue
    const body = e[3]
    cur.events.push({
      id: e[2],
      date: e[1],
      year: yearOf(e[1]),
      text: body.replace(/\s*\[[^\]]*\]\([^)]*\)\s*$/, '').trim(),
      _src: (body.match(/\]\(([^)]*)\)\s*$/) || [])[1] || null,
    })
  }
  return eras
}

function parseQuotes(text) {
  const lines = stripComments(text).split('\n')
  const quotes = []
  for (let i = 0; i < lines.length; i++) {
    if (!/^>/.test(lines[i])) continue
    const block = []
    while (i < lines.length && /^>/.test(lines[i])) block.push(lines[i++].replace(/^>\s?/, ''))
    while (i < lines.length && !lines[i].trim()) i++
    const dateLine = i < lines.length && !/^>/.test(lines[i]) ? lines[i] : ''
    const raw = block.join(' ').trim()
    if (MARKER.test(raw) || MARKER.test(dateLine)) continue
    quotes.push({
      text: raw.replace(/^["“]|["”]$/g, '').trim(),
      at: (dateLine.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || '',
      _src: (dateLine.match(/\]\(([^)]*)\)/) || [])[1] || null,
    })
  }
  return quotes
}

function parsePhotos(text) {
  const photos = []
  for (const line of stripComments(text).split('\n')) {
    if (!/^\s*\|/.test(line)) continue
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
    if (cells.length < 6) continue
    const [file, when, caption] = cells
    if (!/^photos\//.test(file)) continue
    if (MARKER.test(line)) continue
    if (cells[cells.length - 1] !== '') continue
    photos.push({ file, caption, when })
  }
  return photos
}

function parsePeople(repoDir) {
  const dir = join(repoDir, 'people')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md' && !f.startsWith('_example'))
    .sort()
    .map((f) => ({ f, text: read(join(dir, f)) }))
    .filter(({ text }) => !MARKER.test(text))
    .map(({ f, text }) => {
      const h = text.match(/^#\s+(.+?)\s*$/m)
      return h ? h[1] : f.replace(/\.md$/, '').replace(/-/g, ' ')
    })
}

function parseNextQuestion(text) {
  for (const line of section(text, 'Next Session')) {
    // The whole item is the quoted question. An item that quotes a message or a section name is a note, not a question.
    const m = line.match(/^\s*(?:[-*]|\d+[.)])\s+["“]([^"“”]+[?？])["”]\s*$/)
    if (m) return m[1].trim()
  }
  return null
}

export function buildStory(repoDir) {
  const { name, displayName } = parseSubject(repoDir)
  const eras = parseEras(read(join(repoDir, 'chronology.md')))
  const quotes = parseQuotes(read(join(repoDir, 'quotes.md')))
  const photos = parsePhotos(read(join(repoDir, 'media/INDEX.md')))
  const newest = [...quotes].sort((a, b) => b.at.localeCompare(a.at))[0] || null
  let lastAdded = null
  if (newest) {
    const era = eras.find((e) => e.events.some((ev) => ev._src && ev._src === newest._src))
    lastAdded = { quote: newest.text, era: era ? era.title : null, at: newest.at }
  }
  return {
    name,
    displayName,
    counts: {
      stories: eras.reduce((n, e) => n + e.events.length, 0),
      eras: eras.length,
      photos: photos.length,
    },
    lastAdded,
    eras: eras.map((e) => ({
      title: e.title,
      span: e.span,
      events: e.events.map(({ id, date, year, text }) => ({ id, date, year, text })),
    })),
    quotes: quotes.map(({ text, at }) => ({ text, at })),
    photos,
    people: parsePeople(repoDir),
    nextQuestion: parseNextQuestion(read(join(repoDir, 'STATE.md'))),
  }
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

export function markdown(story) {
  const first = story.displayName || story.name.split(/\s+/)[0]
  // Documented publish-artifact keys only: to (per-reader page), images: none (no cover
  // needed), voice: none (no narration). The host noindexes every page itself.
  const out = ['---', `title: ${first}'s story so far`, `summary: ${first}'s life story, as told so far`, `to: ${first}`, 'images: none', 'voice: none', '---', '', `# ${first}'s story so far`, '']
  const c = story.counts
  out.push(`${plural(c.stories, 'story', 'stories')} · ${plural(c.eras, 'era', 'eras')} · ${plural(c.photos, 'photo', 'photos')}`, '')
  if (story.lastAdded) {
    out.push('## The last thing you told me', '', `> "${story.lastAdded.quote}"`, '')
    const tail = [story.lastAdded.era, story.lastAdded.at && readableDate(story.lastAdded.at)].filter(Boolean).join(', ')
    if (tail) out.push(tail, '')
  }
  if (story.eras.length) {
    out.push('## Your life, so far', '')
    for (const e of story.eras) {
      out.push(`### ${e.title}${e.span ? ` (${e.span})` : ''}`, '')
      for (const ev of e.events) out.push(`- **${readableDate(ev.date ?? ev.year)}**: ${ev.text}`)
      out.push('')
    }
  }
  if (story.photos.length) {
    out.push('## Photos', '')
    for (const p of story.photos) out.push(`- ${p.caption}${p.when ? ` (${p.when})` : ''}`)
    out.push('')
  }
  if (story.people.length) {
    out.push('## The people in your story', '')
    for (const p of story.people) out.push(`- ${p}`)
    out.push('')
  }
  if (story.nextQuestion) out.push('## What I would love to ask next', '', story.nextQuestion, '')
  out.push('Reply in your text thread to add to your story. Say pause anytime and I will stop.', '')
  return out.join('\n')
}

// Keys the renderer rewrites on every run. Every other front-matter key in an existing
// page belongs to the publisher (id, url, words_hash, hub_version, links, forward, ...)
// and is carried over, so a republish updates the same page instead of making a new one.
const RENDERER_KEYS = new Set(['title', 'summary', 'to', 'images', 'voice'])

function publisherLines(existing) {
  const m = existing.match(/^---\n([\s\S]*?)\n---/)
  if (!m) return []
  const kept = []
  let keep = false
  for (const line of m[1].split('\n')) {
    const k = line.match(/^([A-Za-z_][\w-]*):/)
    if (k) keep = !RENDERER_KEYS.has(k[1])
    if (keep) kept.push(line)
  }
  return kept
}

export function writeStoryPage(file, story) {
  const md = markdown(story)
  const old = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const carry = publisherLines(old)
  if (!carry.length) { writeFileSync(file, md); return }
  const end = md.indexOf('\n---', 4)
  writeFileSync(file, `${md.slice(0, end)}\n${carry.join('\n')}${md.slice(end)}`)
}

export function hubCommand(file) {
  const base = process.env.BIO_PUBLISH_CMD ||
    '~/.supersuit/bin/supersuit-lib run .agents/skills/publish-artifact/scripts/publish.mjs'
  return `${base} '${file.replace(/'/g, `'\\''`)}'`
}

export function publish(repoDir, to, { dryRun = false } = {}) {
  const story = buildStory(repoDir)
  const subj = parseSubject(repoDir)
  to = to || subj.target
  if (to === 'hub') {
    const dir = join(repoDir, 'projections')
    const file = join(dir, 'story-page.md')
    const command = hubCommand(file)
    if (dryRun) return { to, command, file }
    mkdirSync(dir, { recursive: true })
    writeStoryPage(file, story)
    const r = spawnSync(process.env.SHELL || '/bin/sh', ['-c', command], { stdio: 'inherit' })
    if (r.status !== 0) throw new Error(`publish failed (exit ${r.status})`)
    return { to, command, file }
  }
  if (to === 'family') {
    if (!subj.person) throw new Error('SUBJECT.md has no person: line under "## Story page"')
    const cwd = process.env.FAMILY_APP_DIR || '$FAMILY_APP_DIR'
    const command = `pnpm fy story put ${subj.person} --file -`
    if (dryRun) return { to, command, cwd }
    if (!process.env.FAMILY_APP_DIR) throw new Error('FAMILY_APP_DIR is not set')
    const r = spawnSync('pnpm', ['fy', 'story', 'put', subj.person, '--file', '-'], {
      cwd, input: JSON.stringify(story), stdio: ['pipe', 'inherit', 'inherit'],
    })
    if (r.status !== 0) throw new Error(`family put failed (exit ${r.status})`)
    return { to, command, cwd }
  }
  throw new Error('--to must be hub or family (or set target: in SUBJECT.md "## Story page")')
}

function main(argv) {
  const [cmd, repo, ...rest] = argv
  if (!cmd || !repo) {
    console.error('usage: story.mjs render|markdown <repoDir> | publish <repoDir> [--to hub|family] [--dry-run]')
    return cmd === '--help' ? 0 : 2
  }
  if (cmd === 'render') console.log(JSON.stringify(buildStory(repo), null, 2))
  else if (cmd === 'markdown') process.stdout.write(markdown(buildStory(repo)))
  else if (cmd === 'publish') {
    const i = rest.indexOf('--to')
    const dry = rest.includes('--dry-run')
    const r = publish(repo, i >= 0 ? rest[i + 1] : undefined, { dryRun: dry })
    if (dry) console.log(`dry run: ${r.cwd ? `(in ${r.cwd}) ` : ''}${r.command}`)
  } else { console.error(`unknown command ${cmd}`); return 2 }
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { process.exit(main(process.argv.slice(2))) } catch (e) { console.error(e.message); process.exit(1) }
}
