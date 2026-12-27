<img src="web/mark.svg" width="66" alt="">

# Peakstride

Build **multichannel PCM16 waveform summaries** for editors and audio previews. Zoom out by merging existing windows without rereading the original samples. Preserve exact integer energy and count, including short final windows.

[![Verify](https://github.com/Bloodstride-Labs/peakstride/actions/workflows/verify.yml/badge.svg)](https://github.com/Bloodstride-Labs/peakstride/actions/workflows/verify.yml)
[![GitHub stars](https://img.shields.io/github/stars/Bloodstride-Labs/peakstride?style=flat&label=Star%20on%20GitHub&color=ef4b37)](https://github.com/Bloodstride-Labs/peakstride)

[Interactive demo](https://bloodstride-labs.vercel.app/peakstride) · [Getting involved](CONTRIBUTING.md) · [Kernel](native/lib.blood) · [C header](peakstride.h)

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
- Output is a flat BigInt64Array ordered by window, then channel. Each four-word record is [minimum, maximum, sum of squares, sample count]. For RMS use the square root of energy divided by count, with a floating-point division. Keep energy in integer form until conversion to avoid premature rounding. Across unequal windows (for example a short final window), add the energy and count fields from every record first and divide once by the total count; do not average the per-window RMS values, which would weight the short window too heavily. Records with energy 25 over 2 frames and energy 0 over 1 frame give `sqrt((25 + 0) / (2 + 1)) = sqrt(25 / 3) ≈ 2.887`.
- `reduce(records, channels, factor)` combines consecutive groups of windows independently per channel. Each input window must have the same positive count across channels. Merging complete uniform windows with an optional short final window equals computing the coarser windows directly. For nonuniform records, grouping is by record position.
- The kernel checks shape, count, extrema ordering, PCM range and energy bounds. It cannot establish that records came from real samples. Empty input gives an empty result. The limit is 2,147,483,647 input elements and at most that many summarized frames per channel. This interface consumes decoded samples. It does not parse media containers.
- For C, allocate 4 × channels × ceil(input frames / frames per bin) int64 elements. For reduction, substitute the input window count and reduction factor. Both exports return the number of output windows per channel, or −1 on invalid input. Only the written prefix is valid.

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

## Measurement

Run `node tests/bench.mjs`. It prints host details, raw samples, median and p95 in milliseconds for summarizing ten seconds of synthetic 48 kHz stereo in 256-frame windows and reducing those records eightfold. The 51 timed calls per case include adapter copies and allocation. Initialization, input generation and ten warmups are excluded. Compare like workloads on the same host. These figures describe the local setup only.

[MIT license](LICENSE) · [Bloodstride Labs](https://github.com/Bloodstride-Labs)
