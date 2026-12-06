import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const VIDEO_IDS = ['onboardingIntro', 'projectStep1', 'projectStep2', 'projectStep3']
const LOCALES = ['en', 'nl', 'fr']
/** Durations of the uploaded mp4s in seconds (ffprobe format=duration, 2026-12-05). */
const DURATIONS = { onboardingIntro: 183.893, projectStep1: 118.656, projectStep2: 243.626, projectStep3: 143.616 }
const MAX_LINE = 48 // ~42 target; a little slack for long words.

const captionFile = (id, locale) => new URL(`../public/tutorial-videos/captions/${id}.${locale}.vtt`, import.meta.url)

const toSeconds = (stamp) => {
  const m = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(stamp)
  assert.ok(m, `valid timestamp: ${stamp}`)
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000
}

/** Minimal WebVTT parser: header, then blank-line separated cues with an optional id line. */
function parseVtt(text, name) {
  assert.ok(!text.startsWith('﻿') || text.slice(1).startsWith('WEBVTT'), `${name}: header`)
  const body = text.replace(/^﻿/, '').replace(/\r\n/g, '\n')
  assert.match(body, /^WEBVTT(?:[ \t][^\n]*)?\n/, `${name}: starts with WEBVTT`)
  const blocks = body.split(/\n{2,}/).slice(1).map((b) => b.trim()).filter(Boolean)
  return blocks.filter((b) => !b.startsWith('NOTE')).map((block, i) => {
    const lines = block.split('\n')
    const timingIndex = lines.findIndex((l) => l.includes('-->'))
    assert.ok(timingIndex === 0 || timingIndex === 1, `${name} cue ${i + 1}: timing line`)
    const [start, end] = lines[timingIndex].split(/\s+-->\s+/).map((s) => s.trim().split(/\s+/)[0])
    const textLines = lines.slice(timingIndex + 1)
    return { start: toSeconds(start), end: toSeconds(end), startStamp: start, endStamp: end, lines: textLines }
  })
}

const read = (id, locale) => parseVtt(readFileSync(captionFile(id, locale), 'utf8'), `${id}.${locale}`)

test('all 12 caption files exist (4 videos x en, nl, fr)', () => {
  for (const id of VIDEO_IDS) for (const locale of LOCALES) {
    assert.ok(existsSync(captionFile(id, locale)), `${id}.${locale}.vtt exists`)
  }
})

for (const id of VIDEO_IDS) for (const locale of LOCALES) {
  test(`${id}.${locale}.vtt parses with monotonic, readable, non-empty cues`, () => {
    const cues = read(id, locale)
    assert.ok(cues.length >= 5, 'has cues')
    let previousEnd = 0
    cues.forEach((cue, i) => {
      const where = `cue ${i + 1} (${cue.startStamp})`
      assert.ok(cue.end > cue.start, `${where}: end after start`)
      assert.ok(cue.start >= previousEnd, `${where}: no overlap with the previous cue`)
      const length = cue.end - cue.start
      assert.ok(length >= 1 && length <= 7, `${where}: 1-7 s long, got ${length.toFixed(3)}`)
      assert.ok(cue.lines.length >= 1 && cue.lines.length <= 2, `${where}: 1 or 2 lines`)
      for (const line of cue.lines) {
        assert.ok(line.trim().length > 0, `${where}: no empty line`)
        assert.ok(line.length <= MAX_LINE, `${where}: line under ${MAX_LINE} chars: "${line}"`)
      }
      previousEnd = cue.end
    })
  })

  test(`${id}.${locale}.vtt ends before the video does (${DURATIONS[id]} s)`, () => {
    const cues = read(id, locale)
    assert.ok(cues.at(-1).end < DURATIONS[id])
  })
}

for (const id of VIDEO_IDS) for (const locale of ['nl', 'fr']) {
  test(`${id}.${locale}.vtt has the same cues and timings as English`, () => {
    const en = read(id, 'en')
    const other = read(id, locale)
    assert.equal(other.length, en.length, 'cue count')
    assert.deepEqual(other.map((c) => [c.startStamp, c.endStamp]), en.map((c) => [c.startStamp, c.endStamp]))
  })
}

test('the locale middleware does not run on the caption files', () => {
  const source = readFileSync(new URL('../middleware.ts', import.meta.url), 'utf8')
  const matcher = /matcher:\s*\[[\s\S]*?"([^"]+)"/.exec(source)?.[1]
  assert.ok(matcher, 'matcher found')
  // Next compiles a matcher like this one to an anchored regular expression.
  const matches = new RegExp(`^${matcher.replace(/\\\\/g, '\\')}$`)
  assert.equal(matches.test('/projects/create'), true, 'pages still go through the middleware')
  for (const id of VIDEO_IDS) for (const locale of LOCALES) {
    assert.equal(matches.test(`/tutorial-videos/captions/${id}.${locale}.vtt`), false, `${id}.${locale}.vtt skips the middleware`)
  }
})
