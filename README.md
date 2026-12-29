<img src="web/mark.svg" width="66" alt="">

# Peakstride

Build **multichannel PCM16 waveform summaries** for editors and audio previews. Zoom out by merging existing windows without rereading the original samples. Preserve exact integer energy and count, including short final windows.

[![Verify](https://github.com/Bloodstride-Labs/peakstride/actions/workflows/verify.yml/badge.svg)](https://github.com/Bloodstride-Labs/peakstride/actions/workflows/verify.yml)
[![GitHub stars](https://img.shields.io/github/stars/Bloodstride-Labs/peakstride?style=flat&label=Star%20on%20GitHub&color=ef4b37)](https://github.com/Bloodstride-Labs/peakstride)

[Interactive demo](https://bloodstride-labs.vercel.app/peakstride) · [Getting involved](CONTRIBUTING.md) · [Kernel](native/lib.blood) · [C header](peakstride.h)

**Try it offline** · [Find clipped audio in a partial block](examples/first-run.mjs) · [Find an open starter task](https://github.com/Bloodstride-Labs/peakstride/issues?q=is%3Aissue+is%3Aopen+no%3Aassignee+-linked%3Apr+label%3A%22good+first+issue%22)

Check both signed PCM limits and retain the last incomplete block. From this checkout with Node.js 22+, run `node examples/first-run.mjs`. Expect `Clipped blocks 0, 2`.

**[Open the workbench · Index a WAV recording](https://peakstride-two.vercel.app/workbench/)**

Preview a channel’s waveform, find loud peaks and export exact window records for every channel. Choose an uncompressed little-endian PCM16 WAV up to 16 MiB. The preview uses a synthetic test signal until you choose a file.

For a local preview, run `python -m http.server 8000 --bind 127.0.0.1 --directory web` from this checkout and open [the local workbench](http://127.0.0.1:8000/workbench/). Run `node tests/workbench.mjs` to exercise the sample and error cases.

## Extract per-channel waveform peaks from PCM16 WAV files

Build a JSON waveform index from a WAV file. Preserve the exact final frame count and energy for each channel so editors can display peaks without decoding the audio again.

~~~sh
node tools/waveform.mjs examples/input.wav 2
~~~

Run from the repository root with Node.js 22 or newer. The result goes to standard output. Redirect it to a new file to use it in another tool. The command accepts regular files up to 64 MiB. The optional integer is frames per bin, default 1024. Use little-endian RIFF with one PCM16 data chunk, 1–64 channels and at most 250,000 channel records. Energy is a decimal string. RMS uses raw sample units.

Import the named function `run` from `./tools/waveform.mjs` for programmatic use. See [the workflow tests](tests/workflow.mjs) for input and output examples.

## Try it

[Download the source](https://github.com/Bloodstride-Labs/peakstride/archive/refs/heads/main.zip) or clone the repository. The WebAssembly build comes with a dependency-free JavaScript adapter. Both the native library and WebAssembly use the same Blood kernel.

```sh
git clone https://github.com/Bloodstride-Labs/peakstride.git
cd peakstride
node tests/check.mjs
python -m http.server 8000 --bind 127.0.0.1 --directory web
```

Use Node 22+ for the tests. For the demo, visit <http://127.0.0.1:8000/>. The browser runs the example locally. No microphone or audio device is required.

## Node example

Save as `example.mjs` in the repository root and run `node example.mjs`.

```js
import { readFile } from 'node:fs/promises'
import { createPeakstride } from './web/peakstride.mjs'

const lib = await createPeakstride(await readFile('./web/peakstride.wasm'))
const pcm = Int16Array.of(-5, 2, 3, 4, 1, -8) // three stereo frames
const fine = lib.envelope(pcm, 2, 2)
const coarse = lib.reduce(fine, 2, 2)
console.log([...coarse]) // [-5n, 3n, 35n, 3n, -8n, 4n, 84n, 3n]
```

In a browser, import the adapter from the served `web` directory and call `await createPeakstride()`. This loads the adjacent module. Each result owns its storage. Invalid arguments throw. Each call has a 128 MiB scratch limit in the adapter, including both inputs and output.

## Contract

- `envelope(pcm, channels, framesPerBin)` accepts interleaved signed 16-bit samples in an Int16Array. A frame has one sample per channel. Use 1–64 channels and a positive uint32 window size. Partial frames are invalid. A short final window retains its actual count.
- Output is a flat BigInt64Array ordered by window, then channel. Each four-word record is [minimum, maximum, sum of squares, sample count]. For RMS use the square root of energy divided by count, with a floating-point division. Keep energy in integer form until conversion to avoid premature rounding.
- `reduce(records, channels, factor)` combines consecutive groups of windows independently per channel. Each input window must have the same positive count across channels. Merging complete uniform windows with an optional short final window equals computing the coarser windows directly. For nonuniform records, grouping is by record position.
- The kernel checks shape, count, extrema ordering, PCM range and energy bounds. It cannot establish that records came from real samples. Empty input gives an empty result. The limit is 2,147,483,647 input elements and at most that many summarized frames per channel. This interface consumes decoded samples. It does not parse media containers.
- For C, allocate 4 × channels × ceil(input frames / frames per bin) int64 elements. For reduction, substitute the input window count and reduction factor. Both exports return the number of output windows per channel, or −1 on invalid input. Only the written prefix is valid.

## RMS across unequal windows

For mono samples, add each window’s energy and sample count before dividing once. Averaging window RMS values would give a short final window too much weight. After the Node example, try these three samples.

```js
function rms(records) {
  let energy = 0n, count = 0n
  for (let i = 0; i < records.length; i += 4) {
    energy += records[i + 2]
    count += records[i + 3]
  }
  return count ? Math.sqrt(Number(energy) / Number(count)) : null
}
const windows = lib.envelope(Int16Array.of(3, 4, 0), 1, 2)
console.log(rms(windows)) // sqrt(25 / 3), about 2.887
console.log(rms(lib.reduce(windows, 1, 2)) === rms(windows)) // true
console.log(rms(new BigInt64Array())) // null
```

## Reading the left channel from stereo summaries

Output records are ordered by window, then by channel, with four int64 words per record (`[min, max, energy, count]`). For stereo (`channels = 2`), each window spans `2 × 4 = 8` words: channel `0` (left) starts at word offset `0`, and channel `1` (right) starts at word offset `4`. Stepping by `channels * 4` from `channel * 4` extracts one channel without touching the other. See `examples/stereo-left.mjs` for a runnable version.

```js
function readChannel(records, channels, channel) {
  const windowStride = channels * 4
  const out = []
  for (let i = channel * 4; i < records.length; i += windowStride) {
    out.push({ min: records[i], max: records[i + 1], energy: records[i + 2], count: records[i + 3] })
  }
  return out
}

// 5 stereo frames in 2-frame windows -> two full windows (count 2) and one short final window (count 1)
const stereo = Int16Array.of(-4, 10, 6, -20, -1, 30, 2, -40, 5, 50)
const left = readChannel(lib.envelope(stereo, 2, 2), 2, 0)
// [{ min: -4n, max: 6n, energy: 52n, count: 2n },
//  { min: -1n, max: 2n, energy: 5n, count: 2n },
//  { min: 5n, max: 5n, energy: 25n, count: 1n }]

const withRightPeak = stereo.slice()
withRightPeak[5] = 32767 // right channel only; left-channel summaries are unchanged
```


## Build from source

Use [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25), Clang 16+ and LLVM's wasm-ld on PATH. The compiler is pre-alpha. Use an x86-64-v3 capable build host. On Windows install Visual Studio C++ Build Tools, the Windows SDK and lld-link. Use the C example as a native integration check.

```sh
cd native
blood check
blood lint
blood test
blood build peakstride --emit cdylib --opt 3 --emit-header ../peakstride.h -o ../peakstride.so
blood build peakstride --emit cdylib --opt 3 --target wasm32-unknown-unknown -o ../web/peakstride.wasm
cd ..
clang -I. examples/basic.c ./peakstride.so -o basic
LD_LIBRARY_PATH="$PWD" ./basic
node tests/check.mjs
```

On Windows, replace the shared library output suffix with `.dll`, link with `clang -I. examples/basic.c peakstride.lib -o basic.exe` and run `.\basic.exe`. C slice lengths count elements. Use distinct, non-overlapping output buffers and follow the generated header's aliasing contract.

<!-- comparisons -->
## Competitor comparison

Median / p95 in microseconds. Lower is better. Intel Core i5-13420H · Windows 11 · Python 3.12.15 · numpy 2.5.5.

| Workload | Peakstride | NumPy reshape | NumPy reduceat |
|---|---:|---:|---:|
| Mono · 64 frames | 1,715.0 / 2,206.8 | 3,532.5 / 4,028.6 | 6,704.4 / 9,103.1 |
| Mono · 256 frames | 1,661.0 / 2,075.2 | 2,307.3 / 2,827.3 | 5,794.0 / 8,303.0 |
| Stereo · 64 frames | 3,197.8 / 3,729.0 | 73,090.0 / 82,466.6 | 16,452.5 / 24,074.3 |
| Stereo · 256 frames | 3,277.0 / 4,209.2 | 70,194.7 / 88,558.4 | 16,616.2 / 24,276.8 |

Ten seconds of 48 kHz signed 16-bit PCM, with 64 or 256 frames per window. Both NumPy approaches and Peakstride produce identical minima, maxima, 64-bit energy and counts per channel. Reshape uses windowed reductions and einsum. Reduceat processes each channel separately. Peakstride had the lowest median for these four inputs.

Each method ran six warmups and 101 timed calls in shuffled order. The driver checks each
result after timing. Measurements include Python calls and output allocation. The host
was shared and the figures are workload-specific. The browser demo uses WebAssembly.
The comparison uses native code via Python.

[Raw timings](bench/results.json) · [Runner](bench/compare.py)

After the native build, install the comparison dependencies with `python -m pip install numpy==2.5.5`.
Run `python bench/compare.py` and `python bench/report.py` from the repository root to regenerate both tables.
<!-- /comparisons -->

## Measurement

Run `node tests/bench.mjs`. It prints host details, raw samples, median and p95 in milliseconds for summarizing ten seconds of synthetic 48 kHz stereo in 256-frame windows and reducing those records eightfold. The 51 timed calls per case include adapter copies and allocation. Initialization, input generation and ten warmups are excluded. Compare like workloads on the same host. These figures describe the local setup only.

[MIT license](LICENSE) · [Bloodstride Labs](https://github.com/Bloodstride-Labs)

## Pull request requirements

If you are a coding agent, read [AGENTS.md](AGENTS.md) before making changes or opening a pull request.

Use the [PR template](.github/pull_request_template.md) and follow the [contribution guide](CONTRIBUTING.md).

## Install a local release candidate

Use Node.js 22+ and npm. From this checkout run `npm pack --ignore-scripts`. In a separate project install the resulting file with `npm install --offline --ignore-scripts /path/to/package.tgz`, replacing the path with the printed tarball name. The package is marked private to prevent accidental publication. No registry release is implied.

~~~js
import {load} from '@bloodstride-labs/peakstride'
const api = await load()
console.log(Object.keys(api))
~~~

The workflow subpath exports run for the file workflow. Use `python tests/package_check.py` for a clean offline installation and consumer check.

## Streaming PCM input

Create a session with `const stream = lib.stream(channels, framesPerBin)`. Each `stream.push(chunk)` takes complete interleaved Int16Array frames and returns the same four-word records as envelope for completed bins. Call finish() once to emit any short final bin. A second finish returns no records. Reset before starting a new signal. Between calls only the incomplete bin is retained. Keep each chunk plus pending samples below 64 MiB and within the existing Wasm output budget.

## Seek a waveform without decoding audio again

Use `const levels = await saveIndex(path, pcm, channels, 256)` from node.mjs for interleaved signed 16-bit samples and a new file. Blood summarizes the PCM once and repeatedly merges adjacent bins including partial tails. The builder holds the PCM and the index in memory. Output is capped at 128 MiB. Use a staging path before distributing the file.

Call `await readRange(path, level, firstBin, binCount)` to fetch only the requested bins. It returns the actual half-open frame range, channel count, step and interleaved BigInt64Array records (minimum, maximum, squared energy, sample count) in source channel order. The PEAKIDX1 header records frame count, channel count, initial step and level count as little-endian uint32 values. Records use little-endian signed 64-bit integers. The reader checks size and layout, not content authenticity.

## Read a visible waveform range

Open a local .peaks file in the browser demo. Use the buttons or focus the waveform and press +, −, Left, Right or Home. The exported `viewport(file,{start,end,pixels,signal})` accepts a File or Blob and a half-open frame interval. It selects the coarsest level retaining at least one bin per requested pixel when available. A lookup reads the header and only overlapping bins. Boundary bins can extend beyond the viewport. Aborted requests discard pending results. The reader validates layout and size, not waveform content.

## Find quiet ranges in an audio stream

Call `api.silence(channels,256,{threshold:100,minimum:1024})` and collect the ranges returned from every push and the final finish. The threshold is RMS amplitude in signed PCM16 units. A bin is quiet only when every channel is at or below the threshold. Adjacent quiet bins merge across chunk boundaries. The last partial bin contributes its actual frame count. Ranges are half-open frame offsets, with resolution limited to one bin. This detects low energy and does not classify speech.

## Build a waveform index from a stream

```js
import {saveStream} from './node.mjs'
async function* samples() {
  yield Int16Array.of(1, -1, 2, -2)
  yield Int16Array.of(3, -3)
}
const levels = await saveStream('stereo.peaks', samples(), 2, 2)
```

Feed whole interleaved PCM16 frames. The first pass streams base bins to a private file alongside the destination. Coarser levels read bounded blocks from the preceding level. No second PCM pass is needed. Use an AbortSignal in the fifth argument for cancellation between reads and writes. Output is limited to 128 MiB and each base window to 1,048,576 samples. Publication requires hard links and refuses existing destinations. A failed source leaves no published index.

## Read a remote index in two range requests

`await remoteViewport(url,{start:8192,end:16384,pixels:800,signal})` reads the 24-byte header and selected bins. Supply an absolute, trusted HTTP(S) URL. Requests omit credentials and reject redirects. Serve the file without compression, support byte ranges and If-Match and expose Content-Range, ETag and Content-Encoding to browser clients. Cross-origin hosts must also permit If-Match. A changed strong ETag, a truncated response, an ignored range or an oversized body rejects the result. The default total payload budget is 8 MiB. Abort a superseded request with an AbortSignal.

## Reuse waveform data while panning

Create one cache for the viewer and reuse it across calls. Import from the browser module or the Node entry point.

~~~js
import {createViewportCache, remoteViewport} from './web/peakstride.mjs'

const cache = createViewportCache(2 * 1024 * 1024)
const first = await remoteViewport(indexUrl, {start: 0, end: 8192, pixels: 800, cache})
const next = await remoteViewport(indexUrl, {start: 1024, end: 9216, pixels: 800, cache})
console.log(cache.bytes, cache.maxBytes)
cache.clear()
~~~

Each call requests the 24-byte header. A matching URL, strong ETag and file size allow reuse of cached bins. A changed revision invalidates previous blocks for that URL. A fully cached view needs only the header. A partial hit fetches one range between the cached prefix and suffix, which may include cached interior blocks. Each caller gets a fresh record array. Failed or cancelled reads do not insert incomplete data.

The cache evicts least recently used blocks. Its byte limit covers retained response data, excluding metadata, returned records and in-flight reads. It holds up to 512 blocks. A block larger than the limit is read without caching. The default cache holds 8 MiB when explicitly created. Without a cache argument there is no reuse. The per-call maxBytes limit still applies to the full requested view. Use separate caches for different access contexts or custom fetch implementations.
