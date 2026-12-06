import assert from 'node:assert/strict'
import { register } from 'node:module'
import { test } from 'node:test'
import { componentHarness, elementText } from './helpers/componentHarness.mjs'

register('./swc-loader.mjs', import.meta.url)
process.env.NEXT_PUBLIC_BACKEND_URL = 'https://api.example.test'

const file = new URL('../components/tutorial/TutorialVideoCard.tsx', import.meta.url)
const t = (key) => key
const hiddenKey = (id) => `fixera-tutorial-video-hidden:${id}`

function memoryStorage() {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    map,
  }
}

const realTutorialVideos = await import('@/lib/tutorialVideos')

function card(videos, { storage = memoryStorage(), locale = 'en' } = {}) {
  globalThis.window = { localStorage: storage }
  let loads = 0
  const h = componentHarness(file, {
    'next-intl': { useTranslations: () => t, useLocale: () => locale },
    '@/lib/tutorialVideos': {
      ...realTutorialVideos,
      loadTutorialVideos: async () => { loads += 1; return videos },
      tutorialVideoHiddenKey: hiddenKey,
    },
  })
  return { h, storage, loads: () => loads }
}

const VIDEO = { videoUrl: 'https://s3.example/v.mp4?sig=1', posterUrl: 'https://s3.example/p.jpg?sig=1' }
const isType = (type) => (node) => node.type === type
const byTestId = (id) => (node) => node.props?.['data-testid'] === id

test('renders nothing while loading and when the API returns null for the id', async () => {
  const { h } = card({ onboardingIntro: null, projectStep1: VIDEO })
  assert.equal(h.render({ videoId: 'onboardingIntro' }), null, 'nothing before the fetch resolves')
  await h.settle()
  assert.equal(h.render(), null, 'nothing for a null video')
  h.unmount()
})

test('renders nothing when the id is missing from the response (API outage)', async () => {
  const { h } = card({})
  h.render({ videoId: 'projectStep2' })
  await h.settle()
  assert.equal(h.render(), null)
  h.unmount()
})

test('renders a native video with controls, poster and no autoplay', async () => {
  const { h } = card({ projectStep1: VIDEO })
  h.render({ videoId: 'projectStep1' })
  await h.settle()
  h.render()
  const [video] = h.findAll(isType('video'))
  assert.ok(video, 'a video element is rendered')
  assert.equal(video.props.src, VIDEO.videoUrl)
  assert.equal(video.props.poster, VIDEO.posterUrl)
  assert.equal(video.props.controls, true)
  assert.equal(video.props.preload, 'metadata')
  assert.equal(video.props.playsInline, true)
  assert.ok(!('autoPlay' in video.props), 'never autoplays')
  assert.ok(elementText(h.render()).includes('titles.projectStep1'))
  h.unmount()
})

for (const [locale, expectedDefault] of [['en', 'en'], ['nl', 'nl'], ['fr', 'fr']]) {
  test(`renders en, nl and fr subtitle tracks with ${expectedDefault} on by default for the ${locale} page`, async () => {
    const { h } = card({ projectStep2: VIDEO }, { locale })
    h.render({ videoId: 'projectStep2' })
    await h.settle()
    h.render()
    const [video] = h.findAll(isType('video'))
    const tracks = h.findAll(isType('track'))
    assert.equal(tracks.length, 3, 'one track per app locale')
    assert.deepEqual(
      tracks.map((tr) => [tr.props.kind, tr.props.srcLang, tr.props.label, tr.props.src]),
      [
        ['subtitles', 'en', 'English', '/tutorial-videos/captions/projectStep2.en.vtt'],
        ['subtitles', 'nl', 'Nederlands', '/tutorial-videos/captions/projectStep2.nl.vtt'],
        ['subtitles', 'fr', 'Français', '/tutorial-videos/captions/projectStep2.fr.vtt'],
      ],
    )
    assert.equal([video.props.children].flat(Infinity).filter((n) => n?.type === 'track').length, 3, 'tracks sit inside the video')
    assert.deepEqual(tracks.filter((tr) => tr.props.default).map((tr) => tr.props.srcLang), [expectedDefault])
    h.unmount()
  })
}

test('caption paths are same-origin files under public/', async () => {
  const { tutorialCaptionPath, TUTORIAL_CAPTION_LOCALES } = realTutorialVideos
  assert.deepEqual(TUTORIAL_CAPTION_LOCALES.map((c) => c.locale), ['en', 'nl', 'fr'])
  assert.equal(tutorialCaptionPath('onboardingIntro', 'fr'), '/tutorial-videos/captions/onboardingIntro.fr.vtt')
})

test('omits the poster attribute when the poster is missing', async () => {
  const { h } = card({ projectStep3: { videoUrl: VIDEO.videoUrl, posterUrl: null } })
  h.render({ videoId: 'projectStep3' })
  await h.settle()
  h.render()
  assert.equal(h.findAll(isType('video'))[0].props.poster, undefined)
  h.unmount()
})

test('hiding collapses to a "show" bar and persists per video id', async () => {
  const { h, storage } = card({ projectStep1: VIDEO, projectStep2: VIDEO })
  h.render({ videoId: 'projectStep1' })
  await h.settle()
  h.render()
  h.findAll(byTestId('tutorial-video-hide'))[0].props.onClick()
  await h.settle()
  h.render()
  assert.equal(h.findAll(isType('video')).length, 0, 'video is hidden')
  const show = h.findAll(byTestId('tutorial-video-show'))
  assert.equal(show.length, 1)
  assert.ok(elementText(show[0]).includes('show'))
  assert.equal(storage.getItem(hiddenKey('projectStep1')), '1')
  assert.equal(storage.getItem(hiddenKey('projectStep2')), null, 'other videos are unaffected')

  show[0].props.onClick()
  await h.settle()
  h.render()
  assert.equal(h.findAll(isType('video')).length, 1, 'reopened')
  assert.equal(storage.getItem(hiddenKey('projectStep1')), null)
  h.unmount()
})

test('a remembered hidden state starts collapsed', async () => {
  const storage = memoryStorage()
  storage.setItem(hiddenKey('onboardingIntro'), '1')
  const { h } = card({ onboardingIntro: VIDEO }, { storage })
  h.render({ videoId: 'onboardingIntro' })
  await h.settle()
  h.render()
  assert.equal(h.findAll(isType('video')).length, 0)
  assert.equal(h.findAll(byTestId('tutorial-video-show')).length, 1)
  h.unmount()
})

test('blocked localStorage does not break the card or the toggle', async () => {
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }
  const { h } = card({ projectStep2: VIDEO }, { storage: throwing })
  h.render({ videoId: 'projectStep2' })
  await h.settle()
  h.render()
  assert.equal(h.findAll(isType('video')).length, 1)
  h.findAll(byTestId('tutorial-video-hide'))[0].props.onClick()
  await h.settle()
  h.render()
  assert.equal(h.findAll(byTestId('tutorial-video-show')).length, 1)
  h.unmount()
})

test('loadTutorialVideos shares one request between cards and never rejects', async () => {
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async (url) => {
    calls += 1
    assert.equal(String(url), 'https://api.example.test/api/tutorial-videos')
    return new Response(JSON.stringify({ videos: { onboardingIntro: VIDEO, projectStep1: null, projectStep2: { videoUrl: '' } } }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const { loadTutorialVideos } = await import('@/lib/tutorialVideos')
    const [a, b] = await Promise.all([loadTutorialVideos(), loadTutorialVideos()])
    await loadTutorialVideos()
    assert.equal(calls, 1, 'one shared fetch')
    assert.deepEqual(a, b)
    assert.deepEqual(a.onboardingIntro, VIDEO)
    assert.equal(a.projectStep1, null)
    assert.equal(a.projectStep2, null, 'malformed entries are treated as missing')

    const { invalidateClientRequest } = await import('@/lib/clientRequestCache')
    invalidateClientRequest('tutorial-videos')
    globalThis.fetch = async () => { throw new Error('offline') }
    assert.deepEqual(await loadTutorialVideos(), {})
  } finally {
    globalThis.fetch = originalFetch
  }
})
