"""Reproduce the native comparison. Run from the project root with the built shared library."""
import ctypes as ct
import hashlib
import importlib.metadata
import json
import platform
import random
import statistics
import sys
from pathlib import Path
from time import perf_counter_ns

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / ("peakstride" + (".dll" if sys.platform == "win32" else ".so"))
lib = ct.CDLL(str(LIB))
pointer, length, u32 = ct.c_void_p, ct.c_size_t, ct.c_uint32
rng = random.Random(481)
cases = []


def measure(case, functions, check):
    times = {name: [] for name in functions}
    keys = list(functions)
    for step in range(-6, 101):
        rng.shuffle(keys)
        for name in keys:
            fn = functions[name]
            start = perf_counter_ns()
            result = fn()
            elapsed = perf_counter_ns() - start
            check(result)
            del result
            if step >= 0:
                times[name].append(elapsed)
    cases.append(dict(case=case, times_ns=times))
    print(case, {k:round(statistics.median(v)/1000,3) for k,v in times.items()}, "us", flush=True)


def save(deps):
    report = dict(os=platform.platform(), python=platform.python_version(), cpu=platform.processor(),
                  versions={k:importlib.metadata.version(k) for k in deps},
                  binary_sha256=hashlib.sha256(LIB.read_bytes()).hexdigest(), samples=101, warmups=6,
                  shuffle_seed=481, cases=cases)
    (ROOT / "bench/results.json").write_text(json.dumps(report, indent=2)+"\n", encoding="utf8", newline="\n")

lib.ps_envelope.argtypes = [pointer, length, u32, u32, pointer, length]
lib.ps_envelope.restype = ct.c_int32


def native(a, step):
    bins = len(a)//step
    out = np.empty((bins, a.shape[1], 4), np.int64)
    n = lib.ps_envelope(a.ctypes.data, a.size, a.shape[1], step, out.ctypes.data, out.size)
    if n != bins:
        raise ValueError("Invalid summary size")
    return out


def reshape(a, step):
    frames = a.reshape(-1, step, a.shape[1])
    out = np.empty((len(frames), a.shape[1], 4), np.int64)
    out[:,:,0] = frames.min(axis=1)
    out[:,:,1] = frames.max(axis=1)
    out[:,:,2] = np.einsum("ijk,ijk->ik", frames, frames, dtype=np.int64)
    out[:,:,3] = step
    return out


def reduceat(a, step):
    starts = np.arange(0, len(a), step)
    out = np.empty((len(starts), a.shape[1], 4), np.int64)
    for j,channel in enumerate(a.T):
        out[:,j,0] = np.minimum.reduceat(channel, starts)
        out[:,j,1] = np.maximum.reduceat(channel, starts)
        out[:,j,2] = np.add.reduceat(np.square(channel,dtype=np.int32), starts, dtype=np.int64)
    out[:,:,3] = step
    return out


if __name__ == "__main__":
    for channels in (1, 2):
        pcm = np.random.default_rng(481).integers(-32768,32768,(480000,channels),dtype=np.int16)
        for width in (64, 256):
            x = pcm.astype(np.int64).reshape(-1,width,channels)
            truth = np.stack([x.min(1),x.max(1),(x*x).sum(1),np.full_like(x[:,0,:],width)],axis=2)
            measure(("Mono" if channels == 1 else "Stereo")+f" · {width} frames",
                    {"Peakstride":lambda: native(pcm,width),
                     "NumPy reshape":lambda: reshape(pcm,width),
                     "NumPy reduceat":lambda: reduceat(pcm,width)},
                    lambda actual: np.testing.assert_array_equal(actual,truth))
    save(["numpy"])
