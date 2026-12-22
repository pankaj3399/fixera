/**
 * The API's host rejects request bodies over 4.5 MB. `uploadFetch` is `fetch`
 * for a form with files: larger forms send their files straight to storage
 * first, and the request then names them. The server applies the same checks
 * and answers in the same way, so callers need no other change.
 */

/** Below the host's 4.5 MB, leaving room for the other fields and multipart framing. */
export const MULTIPART_MAX_BYTES = 4 * 1024 * 1024

type FetchImpl = (url: string, init: RequestInit) => Promise<Response>

const fileEntries = (form: FormData): Array<[string, File]> =>
  Array.from(form.entries()).filter((entry): entry is [string, File] => typeof entry[1] !== 'string')

export const needsDirectUpload = (form: FormData): boolean =>
  fileEntries(form).reduce((total, [, file]) => total + file.size, 0) > MULTIPART_MAX_BYTES

const contentType = (file: File) => file.type || 'application/octet-stream'

const apiOrigin = (url: string): string => {
  const index = url.indexOf('/api/')
  if (index < 0) throw new TypeError('Uploads must go to an /api/ address')
  return url.slice(0, index)
}

export async function uploadFetch(
  url: string,
  init: RequestInit & { body: FormData },
  { fetchImpl = (input, options) => fetch(input, options), onProgress }: {
    /** Sends the API requests (e.g. `authFetch`); storage is always called without credentials. */
    fetchImpl?: FetchImpl
    /** Percentage of the files sent to storage. */
    onProgress?: (percent: number) => void
  } = {},
): Promise<Response> {
  const { body: form, ...rest } = init
  if (!needsDirectUpload(form)) return fetchImpl(url, init)

  const files = fileEntries(form)
  const headers = new Headers(rest.headers)
  headers.set('Content-Type', 'application/json')
  const jsonInit = (body: unknown): RequestInit => ({
    ...rest,
    method: 'POST',
    headers: Object.fromEntries(headers.entries()),
    body: JSON.stringify(body),
  })

  const signed = await fetchImpl(
    `${apiOrigin(url)}/api/uploads/direct`,
    jsonInit({ files: files.map(([, file]) => ({ type: contentType(file), size: file.size })) }),
  )
  // A refusal (too large, signed out, rate limit) reads like the upload's own answer.
  if (!signed.ok) return signed
  const uploads = ((await signed.json()) as { data?: { uploads?: Array<{ key: string; url: string }> } }).data?.uploads
  if (!uploads || uploads.length !== files.length) throw new TypeError('Upload could not be prepared')

  const total = files.reduce((sum, [, file]) => sum + file.size, 0)
  let sent = 0
  await Promise.all(
    files.map(async ([, file], index) => {
      const response = await fetch(uploads[index].url, {
        method: 'PUT',
        headers: { 'Content-Type': contentType(file) },
        body: file,
        signal: rest.signal,
      })
      if (!response.ok) throw new TypeError(`Upload to storage failed (${response.status})`)
      sent += file.size
      onProgress?.(Math.round((sent * 100) / total))
    }),
  )

  const fields: Record<string, unknown> = {}
  for (const [name, value] of form.entries()) {
    if (typeof value !== 'string') continue
    // Repeated fields become a list, as they do in a multipart form.
    fields[name] = name in fields ? [fields[name], value].flat() : value
  }
  return fetchImpl(url, jsonInit({
    ...fields,
    directUploads: files.map(([field, file], index) => ({ field, key: uploads[index].key, name: file.name })),
  }))
}
