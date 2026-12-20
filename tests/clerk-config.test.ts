import test from 'node:test'
import assert from 'node:assert/strict'
import { allowClerk } from '../lib/clerk-config'

// Synthetic strings only. These tests never load the SDK or read the environment.
const live = { publishableKey: 'pk_live_mock', secretKey: 'sk_live_mock' }
const dev = { publishableKey: 'pk_test_mock', secretKey: 'sk_test_mock' }

test('either Vercel production indicator requires a live pair', () => {
  for (const deployment of [
    { vercelEnv: 'production' },
    { targetEnv: 'production' },
    { vercelEnv: 'production', targetEnv: 'preview' },
    { vercelEnv: 'preview', targetEnv: 'production' },
    { vercelEnv: ' PRODUCTION ' },
  ]) {
    assert.equal(allowClerk({ ...deployment, ...live }), true)
    assert.equal(allowClerk({ ...deployment, ...dev }), false)
    assert.equal(allowClerk(deployment), false)
  }
})

test('local and preview builds can use a development pair', () => {
  assert.equal(allowClerk(dev), true)
  assert.equal(allowClerk({ ...dev, vercelEnv: 'development' }), true)
  assert.equal(allowClerk({ ...dev, vercelEnv: 'preview', targetEnv: 'staging' }), true)
})

test('missing, mixed, and malformed key pairs leave authentication disabled', () => {
  for (const pair of [
    {},
    { publishableKey: live.publishableKey },
    { secretKey: live.secretKey },
    { ...live, secretKey: dev.secretKey },
    { ...dev, secretKey: live.secretKey },
    { ...live, publishableKey: 'pk_live_' },
    { ...live, secretKey: 'sk_live_ ' },
    { ...live, secretKey: 'prefix_sk_live_mock' },
    { ...dev, publishableKey: 'pk_test_mock\n' },
  ]) {
    assert.equal(allowClerk(pair), false)
    assert.equal(allowClerk({ ...pair, vercelEnv: 'production' }), false)
  }
})
