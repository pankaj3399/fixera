import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { test } from 'node:test'
register('./swc-loader.mjs', import.meta.url)

// Round 4 staging B1 (client 4.2): after uploading a profile picture, profile
// settings and the header avatar kept showing the letter. They render the
// AuthContext user, which came from /auth/me without the picture, and the
// upload handler only re-ran that same /auth/me.

const { componentHarness } = await import('./helpers/componentHarness.mjs')

const SIGNED = 'https://fixera-uploads.s3.us-east-1.amazonaws.com/profile-images/u1/new.png?X-Amz-Signature=abc'

const authHarness = () => {
  const noop = () => {}
  return componentHarness(new URL('../contexts/AuthContext.tsx', import.meta.url), {
    'next/navigation': { useRouter: () => ({ push: noop, replace: noop }), usePathname: () => '/profile' },
    'next-intl': { useTranslations: () => (key) => key },
    sonner: { toast: Object.assign(noop, { success: noop, error: noop, warning: noop, dismiss: noop }) },
    '@/lib/utils': { getAuthToken: () => null, setAuthToken: noop },
    '@/lib/i18n/useErrorMessage': { useErrorMessage: () => (_e, fallback) => fallback },
    '@/lib/projectEditorAccess': { projectWizardStripeRedirect: () => null },
    '@/lib/constants/favorites': { PENDING_FAVORITE_KEY: 'pf', LEGACY_PENDING_FAVORITE_KEY: 'lpf' },
    '@/lib/storageMigration': { getMigratedItem: () => null, removeMigratedItem: noop },
    '@/lib/anonymizeRecoveryStorage': { pruneAnonymizeRecoveryStorageForLogout: noop },
    '@/lib/auth/redirectResolver': { resolvePostAuthRedirect: () => '/' },
    '@/lib/booking/checkoutDraft': { clearAllCheckoutDrafts: noop },
    '@/lib/auth/routeAccess': {
      getAllowedRoles: () => [],
      hasRoleAccess: () => true,
      isAuthRoute: () => false,
      isProfessionalOnboardingRoute: () => false,
      isProtectedRoute: () => false,
      isPublicRoute: () => true,
    },
  })
}

test('B1: a profile picture upload updates the session user (header + profile settings) at once', async () => {
  const meUser = { _id: 'u1', name: 'Farouk', role: 'customer', profileImage: null }
  let meCalls = 0
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/auth/me')) {
      meCalls += 1
      return { ok: true, status: 200, json: async () => ({ success: true, authenticated: true, user: meUser }) }
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  try {
    const harness = authHarness()
    harness.useComponent(harness.exports.AuthProvider)
    const contextValue = () => harness.render({ children: null }).props.value
    harness.render({ children: null })
    await harness.settle()
    assert.equal(contextValue().user?.name, 'Farouk')
    assert.equal(contextValue().user.profileImage, null)

    assert.equal(typeof contextValue().updateUser, 'function', 'AuthContext exposes updateUser')
    const callsBefore = meCalls
    contextValue().updateUser({ profileImage: SIGNED })
    await harness.settle()
    assert.equal(contextValue().user.profileImage, SIGNED, 'the new picture is on the session user')
    assert.equal(contextValue().user.name, 'Farouk', 'other fields are kept')
    assert.equal(meCalls, callsBefore, 'no extra /auth/me needed')

    contextValue().updateUser({ profileImage: undefined })
    await harness.settle()
    assert.equal(contextValue().user.profileImage, undefined, 'removal shows the letter fallback again')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('B1: the profile page applies the upload response to the session user instead of only re-reading /auth/me', () => {
  const page = readFileSync(new URL('../app/[ctx]/(pages)/profile/page.tsx', import.meta.url), 'utf8')
  const upload = page.slice(page.indexOf('const handleProfileImageUpload'), page.indexOf('const handleDeleteProfileImage'))
  assert.match(upload, /result\.data\?\.profileImage/)
  assert.match(upload, /updateUser\(\{ profileImage: uploaded \}\)/)
  const remove = page.slice(page.indexOf('const handleDeleteProfileImage'), page.indexOf('// Professional profile handlers'))
  assert.match(remove, /updateUser\(\{ profileImage: undefined \}\)/)
  // Header (desktop + mobile) and profile settings render the session user's picture.
  const navbar = readFileSync(new URL('../components/Navbar.tsx', import.meta.url), 'utf8')
  assert.equal((navbar.match(/src=\{user\?\.profileImage\}/g) || []).length, 2)
  assert.match(page, /src=\{user\?\.profileImage\}/)
})
