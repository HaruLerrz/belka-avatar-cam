"""Offline Windows QA arithmetic. Only accepts numeric, redacted records on stdin.
No device access, product launch, network, or acceptance verdict. See the Windows
frame timing report for input units and how to collect two independent windows.
"""
import json
import math
import sys

MAX_BYTES = 1024 * 1024
COUNTERS = ("sent", "fresh", "repeated", "lastSeq", "mf", "dropped", "sender")


def require(ok):
    if not ok:
        raise ValueError("invalid measurement")


def fields(record, names):
    require(type(record) is dict and record.keys() == set(names.split()))


def number(value, upper=2**53 - 1):
    require(type(value) in (int, float) and 0 <= value <= upper)


def integer(value, upper=2**53 - 1):
    require(type(value) is int and 0 <= value <= upper)


def producer(window):
    fields(window, "seconds sameOwner start end")
    seconds = window["seconds"]
    number(seconds, 3600)
    require(seconds >= 1 and window["sameOwner"] is True)
    first, last = window["start"], window["end"]
    for row in (first, last):
        fields(row, " ".join(COUNTERS))
        for name in COUNTERS:
            if row[name] is not None or name in ("sent", "fresh", "repeated"):
                integer(row[name])
        require(row["sent"] == row["fresh"] + row["repeated"])
    delta = {}
    for name in COUNTERS:
        a, b = first[name], last[name]
        if a is None or b is None:
            delta[name] = None
        else:
            require(b >= a)
            delta[name] = b - a
    rates = {k: round(n / seconds, 4) if n is not None else None for k, n in delta.items()}
    return {"seconds": seconds, "delta": delta, "perSecond": rates}


def receiver(window):
    fields(window, "elapsedMs width height videoTracks audioTracks exact stopped samples")
    for key, expected in (("width", 1280), ("height", 720), ("videoTracks", 1), ("audioTracks", 0)):
        integer(window[key])
        require(window[key] == expected)
    require(window["exact"] is True and window["stopped"] is True)
    span = window["elapsedMs"]
    number(span, 3600000)
    rows = window["samples"]
    require(span >= 1000 and type(rows) is list and 2 <= len(rows) <= 16000)
    for row in rows:
        require(type(row) is list and len(row) == 4)
        number(row[0], span)  # callback elapsed ms
        number(row[1], 86400)  # mediaTime in seconds
        integer(row[2])  # presentedFrames
        integer(row[3], 2**32 - 1)  # sampled signature, never emitted
    gaps, changes = [], []
    skipped = 0
    for a, b in zip(rows, rows[1:]):
        require(b[0] > a[0] and b[1] >= a[1] and b[2] > a[2])
        gaps.append((b[0] - a[0], (b[1] - a[1]) * 1000, b[2] - a[2]))
        skipped += b[2] - a[2] - 1
        if b[3] != a[3]:
            changes.append(b[0])
    times = sorted(g[0] for g in gaps)
    longest = max(gaps, key=lambda g: g[0])
    return {
        "elapsedMs": round(span, 3),
        "callbacks": len(rows),
        "callbacksPerSecond": round(len(rows) * 1000 / span, 4),
        "signatureChanges": len(changes),
        "changesPerSecond": round(len(changes) * 1000 / span, 4),
        "firstCallbackMs": round(rows[0][0], 3),
        "tailMs": round(span - rows[-1][0], 3),
        "callbackP50Ms": round(times[math.ceil(len(times) * .50) - 1], 3),
        "callbackP95Ms": round(times[math.ceil(len(times) * .95) - 1], 3),
        "callbackMaxMs": round(longest[0], 3),
        "callbackGapsOver250Ms": sum(t > 250 for t in times),
        "mediaDeltaAtMaxMs": round(longest[1], 3),
        "presentedDeltaAtMax": longest[2],
        "presentedWithoutCallback": skipped,
        "maxBetweenChangesMs": round(max(b - a for a, b in zip(changes, changes[1:])), 3)
        if len(changes) >= 2 else None,
    }


def measure(record):
    fields(record, "fps bufferMs producer receiver")
    integer(record["fps"])
    integer(record["bufferMs"])
    require(record["fps"] in (4, 6, 8) and record["bufferMs"] in (0, 100, 200))
    require(record["producer"] is not None or record["receiver"] is not None)
    return {
        "fps": record["fps"], "bufferMs": record["bufferMs"],
        "producer": None if record["producer"] is None else producer(record["producer"]),
        "receiver": None if record["receiver"] is None else receiver(record["receiver"]),
    }


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs))
    return obj


def parse(raw):
    require(0 < len(raw) <= MAX_BYTES)
    return measure(json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique))


if __name__ == "__main__":
    try:
        print(json.dumps(parse(sys.stdin.buffer.read(MAX_BYTES + 1)), allow_nan=False))
    except (ValueError, RecursionError, OverflowError):
        sys.exit("Rejected trace. Check redaction, units, counters, sample order and track closure.")
