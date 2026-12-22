import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import { MULTIPART_MAX_BYTES, uploadFetch } from '../lib/directUpload.ts'

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const file = (size, name, type) => new File([new Uint8Array(size)], name, { type })
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

test('small forms are sent unchanged', async () => {
  const body = new FormData()
  body.append('file', file(10, 'a.png', 'image/png'))
  const init = { method: 'POST', body }
  const calls = []
  await uploadFetch('https://api.test/api/x', init, { fetchImpl: async (url, options) => { calls.push([url, options]); return json(200, {}) } })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1], init)
})

test('large forms go to storage first, then the request names the files', async () => {
  const body = new FormData()
  body.append('notes', 'done')
  body.append('tag', 'a')
  body.append('tag', 'b')
  body.append('files', file(MULTIPART_MAX_BYTES, 'a.mp4', 'video/mp4'))
  body.append('files', file(1, 'b', ''))
  const api = []
  const storage = []
  const progress = []
  globalThis.fetch = async (url, options) => { storage.push([url, options]); return new Response(null, { status: 200 }) }
  const response = await uploadFetch(
    'https://api.test/api/bookings/1/complete',
    { method: 'POST', credentials: 'include', headers: { Authorization: 'Bearer t' }, body },
    {
      onProgress: (value) => progress.push(value),
      fetchImpl: async (url, options) => {
        api.push([url, options])
        return url.endsWith('/uploads/direct')
          ? json(200, { success: true, data: { uploads: [{ key: 'k1', url: 'https://s3.test/1' }, { key: 'k2', url: 'https://s3.test/2' }] } })
          : json(200, { success: true })
      },
    },
  )
  assert.equal(response.status, 200)
  assert.deepEqual(api.map(([url]) => url), ['https://api.test/api/uploads/direct', 'https://api.test/api/bookings/1/complete'])
  assert.deepEqual(JSON.parse(api[0][1].body), { files: [{ type: 'video/mp4', size: MULTIPART_MAX_BYTES }, { type: 'application/octet-stream', size: 1 }] })
  assert.deepEqual(JSON.parse(api[1][1].body), {
    notes: 'done',
    tag: ['a', 'b'],
    directUploads: [{ field: 'files', key: 'k1', name: 'a.mp4' }, { field: 'files', key: 'k2', name: 'b' }],
  })
  assert.equal(api[1][1].headers.authorization, 'Bearer t')
  assert.equal(api[1][1].credentials, 'include')
  // Storage never receives the login.
  assert.deepEqual(storage.map(([url, o]) => [url, o.method, o.headers, o.credentials]), [
    ['https://s3.test/1', 'PUT', { 'Content-Type': 'video/mp4' }, undefined],
    ['https://s3.test/2', 'PUT', { 'Content-Type': 'application/octet-stream' }, undefined],
  ])
  assert.equal(progress.at(-1), 100)
})

test('a refusal is returned as the answer; a storage failure rejects like a network error', async () => {
  const body = new FormData()
  body.append('file', file(MULTIPART_MAX_BYTES + 1, 'a.pdf', 'application/pdf'))
  const refused = await uploadFetch('/api/x', { body }, { fetchImpl: async () => json(400, { success: false, msg: 'Too large' }) })
  assert.equal(refused.status, 400)
  assert.equal((await refused.json()).msg, 'Too large')

  globalThis.fetch = async () => new Response(null, { status: 403 })
  let calls = 0
  await assert.rejects(uploadFetch('/api/x', { body }, { fetchImpl: async () => { calls += 1; return json(200, { data: { uploads: [{ key: 'k', url: 'https://s3.test/1' }] } }) } }), TypeError)
  assert.equal(calls, 1, 'the request itself is not sent')
})

test('every form upload goes through uploadFetch', () => {
  const sources = ['app', 'components', 'lib', 'hooks'].flatMap((dir) =>
    readdirSync(dir, { recursive: true }).filter((name) => /\.tsx?$/.test(name)).map((name) => `${dir}/${name}`))
  const missing = sources.filter((path) => {
    const source = readFileSync(path, 'utf8')
    return /new FormData\(\)/.test(source) && path !== 'lib/directUpload.ts' && !source.includes('uploadFetch(')
  })
  assert.deepEqual(missing, [])
})
