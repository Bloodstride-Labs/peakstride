import assert from 'node:assert/strict'
import {load} from '@bloodstride-labs/peakstride'
const api=await load()
assert.equal(api.envelope(Int16Array.of(-5,3),1,2)[2],34n)
import {run} from '@bloodstride-labs/peakstride/workflow'
assert.equal(typeof run,'function')
