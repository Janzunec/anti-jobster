import test from 'node:test'
import assert from 'node:assert/strict'
import { publicView } from '../lib/web-analytics'

const site = 'https://anti-jobster.vercel.app'
const view = (path: string, from = '', current = path) =>
  publicView({ type: 'pageview', url: path }, site + current, from)

test('only canonical public pages can be measured', () => {
  for (const path of ['/', '/promo', '/privacy']) {
    assert.deepEqual(view(path), { type: 'pageview', url: site + path })
    assert.ok(view(path, site + '/privacy'))
    assert.ok(view(path, 'https://example.org/'))
  }
  for (const path of [
    '/sign-in',
    '/sign-up',
    '/sign-in/sso-callback',
    '/__clerk/v1/oauth_callback',
    '/api/state',
    '/jobs/one',
    '/profile',
    '/not-found',
  ])
    assert.equal(view(path), null)
})
test('drop search values, fragments, auth callbacks and unsafe referrers', () => {
  for (const suffix of [
    '?q=test',
    '?code=example&state=example',
    '?utm_source=example',
    '#example',
    '?ref=example',
  ]) {
    assert.equal(view('/promo' + suffix), null)
    assert.equal(view('/promo', '', '/promo' + suffix), null)
    assert.equal(view('/promo', site + '/' + suffix), null)
  }
  for (const ref of [
    'https://example.org/profile/123',
    site + '/sign-in',
    'https://example.org/?q=example',
    'invalid',
  ])
    assert.equal(view('/', ref), null)
})
test('reject custom events, mismatched origins, unexpected data and malformed URLs', () => {
  assert.equal(publicView({ type: 'event', url: site + '/' }, site + '/', ''), null)
  assert.equal(view('https://example.org/', '', '/'), null)
  assert.equal(view('/privacy', '', '/promo'), null)
  assert.equal(publicView({ type: 'pageview', url: '/' }, 'invalid', ''), null)
  const extra = { type: 'pageview' as const, url: site + '/', data: { job: 'example' } }
  assert.deepEqual(publicView(extra, site + '/', ''), { type: 'pageview', url: site + '/' })
})
