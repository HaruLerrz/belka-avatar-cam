import json
import unittest
from copy import deepcopy

import windows_cadence as timing


class Cadence(unittest.TestCase):
    def setUp(self):
        start = dict(sent=5, fresh=3, repeated=2, lastSeq=3, mf=1, dropped=0, sender=None)
        end = dict(sent=13, fresh=10, repeated=3, lastSeq=12, mf=30, dropped=2, sender=2)
        self.trace = dict(
            fps=4, bufferMs=200, producer=dict(seconds=2, sameOwner=True, start=start, end=end),
            receiver=dict(elapsedMs=1100, width=1280, height=720, videoTracks=1, audioTracks=0,
                          exact=True, stopped=True, samples=[
                              [10, 0, 1, 22], [260, .04, 2, 22],
                              [910, .09, 3, 33], [960, .13, 5, 22]]))

    def test_separate_windows(self):
        data = timing.parse(json.dumps(self.trace).encode())
        self.assertEqual(data["producer"]["perSecond"]["fresh"], 3.5)
        self.assertEqual(data["producer"]["delta"]["dropped"], 2)
        self.assertIsNone(data["producer"]["delta"]["sender"])
        r = data["receiver"]
        self.assertEqual((r["callbacks"], r["signatureChanges"]), (4, 2))
        self.assertEqual((r["callbackP50Ms"], r["callbackP95Ms"], r["callbackMaxMs"]), (250, 650, 650))
        self.assertEqual((r["mediaDeltaAtMaxMs"], r["presentedDeltaAtMax"]), (50, 1))
        self.assertEqual((r["callbackGapsOver250Ms"], r["presentedWithoutCallback"]), (1, 1))
        self.assertEqual((r["maxBetweenChangesMs"], r["tailMs"]), (50, 140))

    def test_receiver_only_keeps_still_frames(self):
        self.trace["producer"] = None
        for row in self.trace["receiver"]["samples"]:
            row[3] = 77
        data = timing.measure(self.trace)
        self.assertIsNone(data["producer"])
        self.assertEqual(data["receiver"]["signatureChanges"], 0)
        self.assertIsNone(data["receiver"]["maxBetweenChangesMs"])

    def test_reject_bad_inputs(self):
        for key, value in (
            ("fps", True), ("bufferMs", -1), ("private", "unexpected"),
            ("producer.sameOwner", False), ("producer.seconds", float("nan")),
            ("producer.start.sent", 15), ("producer.end.mf", 0),
            ("receiver.width", 320), ("receiver.exact", False), ("receiver.stopped", False),
            ("receiver.audioTracks", 1), ("receiver.videoTracks", True),
            ("receiver.samples", []), ("receiver.samples.1.0", 9),
            ("receiver.samples.1.1", 2), ("receiver.samples.1.2", 1),
            ("receiver.samples.1.3", 2**32), ("receiver.samples.0.0", None),
        ):
            t = deepcopy(self.trace)
            row = t
            parts = [int(x) if x.isdigit() else x for x in key.split(".")]
            for p in parts[:-1]:
                row = row[p]
            row[parts[-1]] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                timing.measure(t)

    def test_reject_duplicate_keys_and_long_inputs(self):
        raw = json.dumps(self.trace).encode()
        for payload in (b'{"fps":6,' + raw[1:], raw + b" " * timing.MAX_BYTES, b"null"):
            with self.assertRaises(ValueError):
                timing.parse(payload)


if __name__ == "__main__":
    unittest.main()
