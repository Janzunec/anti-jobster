import { createHmac } from 'node:crypto'

// The Marketplace integration supplies one managed secret. Domain-separate the
// runtime login from the owner without copying a password out of the platform.
export function memberUrl(pooled) {
  const url = new URL(pooled)
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.password)
    throw Error('Invalid pool configuration')
  const password = createHmac('sha256', decodeURIComponent(url.password))
    .update('anti-jobster/pg/member/v1/' + url.host + url.pathname)
    .digest('base64url')
  url.username = 'anti_jobster_app'
  url.password = password
  url.search = ''
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
    url.searchParams.set('sslmode', 'verify-full')
    url.searchParams.set('channel_binding', 'require')
  }
  return url.href
}

export function databaseUrl() {
  const managed = process.env.AJNEON_DATABASE_URL
  return managed ? memberUrl(managed) : process.env.DATABASE_URL
}
