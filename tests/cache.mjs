import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {createViewportCache, remoteViewport, saveIndex, viewport} from '@bloodstride-labs/peakstride'
import {createViewportCache as browserCache} from '@bloodstride-labs/peakstride/browser'

assert.equal(browserCache, createViewportCache)
for (const bad of [0, -1, 1.5, NaN, 134217729]) assert.throws(() => createViewportCache(bad))
const original = Int16Array.from({length: 128}, (_, i) => i * 7 - 50)
const files = []
for (const [i, pcm] of [original, original.map(x => x + 500)].entries()) {
  await saveIndex('audio' + i + '.peaks', pcm, 1, 1)
  files.push(await readFile('audio' + i + '.peaks'))
}

let revision = 0, failure, unblock
const calls = []
const server = createServer((req, res) => {
  const [start, stop] = req.headers.range.slice(6).split('-').map(Number)
  const tag = '"generation-' + revision + '"'
  const file = files[revision]
  const body = file.subarray(start, stop + 1)
  calls.push([req.url, start, stop, req.headers['if-match']])
  if (start && req.headers['if-match'] !== tag) {
    res.writeHead(412).end()
    return
  }
  const headers = {'Content-Range':'bytes ' + start + '-' + stop + '/' + file.length, ETag:tag}
  if (start && failure === 'hold') {
    failure = null
    unblock = () => res.writeHead(206, headers).end(body)
    server.emit('waiting')
    return
  }
  if (start && failure === 'tag') headers.ETag = '"different"'
  res.writeHead(206, headers)
  res.end(start && failure === 'short' ? body.subarray(1) : body)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
const cache = createViewportCache(256)
function read(start, end, path = '/track', options = {}) {
  return remoteViewport(url + path, {start, end, cache, ...options})
}
try {
  const one = await read(0, 4)
  assert.equal(cache.bytes, 128)
  one.records.fill(0n)
  calls.length = 0
  const pan = await read(2, 6)
  assert.deepEqual(pan, await viewport(new Blob([files[0]]), {start:2, end:6}))
  assert.deepEqual(calls, [['/track',0,23,undefined], ['/track',152,215,'"generation-0"']])
  calls.length = 0
  await read(1, 6)
  assert.equal(calls.length, 1)
  await assert.rejects(read(1, 6, '/track', {maxBytes:24}), /budget/)
  await assert.rejects(read(1, 6, '/track', {cache:{}}), /createViewportCache/)
  calls.length = 0
  await read(2, 4, '/second')
  assert.equal(calls.length, 2)
  assert.equal(cache.bytes, 256)

  // LRU ordering across URLs. Touch the first block before evicting the second.
  cache.clear()
  await read(0, 4)
  await read(0, 4, '/second')
  await read(0, 4)
  await read(0, 4, '/third')
  calls.length = 0
  await read(0, 4)
  assert.equal(calls.length, 1)
  await read(0, 4, '/second')
  assert.equal(calls.length, 3)

  cache.clear()
  await read(0, 2)
  await read(4, 6)
  calls.length = 0
  await read(0, 6)
  assert.deepEqual(calls[1].slice(1,3), [88,151])
  revision = 1
  const newer = await read(0, 2)
  assert.deepEqual(newer, await viewport(new Blob([files[1]]), {start:0, end:2}))
  assert.equal(cache.bytes, 64)
  for (const problem of ['short','tag']) {
    failure = problem
    await assert.rejects(read(2, 4), /Truncated|ETag/)
    assert.equal(cache.bytes, 64)
  }

  const controller = new AbortController()
  failure = 'hold'
  const waiting = once(server, 'waiting')
  const aborted = assert.rejects(read(1, 4, '/track', {signal:controller.signal}), {name:'AbortError'})
  await waiting
  controller.abort()
  unblock()
  await aborted
  assert.equal(cache.bytes, 64)
  calls.length = 0
  await read(0, 2)
  assert.equal(calls.length, 1)

  // A late request cannot overwrite a cache refreshed by a newer revision.
  failure = 'hold'
  const stalled = once(server, 'waiting')
  const slow = read(2, 4)
  await stalled
  revision = 0
  await read(2, 4)
  unblock()
  await slow
  calls.length = 0
  const current = await read(2, 4)
  assert.equal(calls.length, 1)
  assert.deepEqual(current, await viewport(new Blob([files[0]]), {start:2, end:4}))

  // A clear while the body is pending must not repopulate the cache.
  cache.clear()
  failure = 'hold'
  const clearing = once(server, 'waiting')
  const pending = read(0, 4)
  await clearing
  cache.clear()
  unblock()
  await pending
  assert.equal(cache.bytes, 0)

  const small = createViewportCache(16)
  await read(0, 1, '/track', {cache:small})
  assert.equal(small.bytes, 0)
  for (let i = 0; i < 100; ++i) {
    const start = (i * 7) % 110, end = start + 1 + (i % 10)
    const result = await read(start, end)
    assert.deepEqual(result, await viewport(new Blob([files[0]]), {start,end}))
    assert.ok(cache.bytes <= cache.maxBytes)
  }
  cache.clear()
  assert.equal(cache.bytes, 0)
} finally {
  server.closeAllConnections()
  server.close()
}
