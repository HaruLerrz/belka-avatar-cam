import unittest
from speaking_math import controls,FRAME_COUNT,MAX_LIP_RATIO

class SpeakingMathTest(unittest.TestCase):
 def test_neutral_endpoints_and_bounded_non_smiling_pulses(self):
  rows=[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)]
  self.assertEqual(rows[0]['lipTargetRatio'],.02);self.assertEqual(rows[-1]['lipTargetRatio'],.02)
  self.assertTrue(all(.02<=r['lipTargetRatio']<=MAX_LIP_RATIO and r['smile']==0 and not r['audioSynchronized'] for r in rows))
  self.assertGreater(sum(r['mouthOpening']>.3 for r in rows),8);self.assertGreater(sum(r['mouthOpening']==0 for r in rows),8)
  self.assertEqual(sum(r['eyeClosure']>=.999 for r in rows),1)
 def test_source_specific_timing_and_repeatable_output(self):
  a=[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)];b=[controls(i,'2'*64,.02) for i in range(FRAME_COUNT)]
  self.assertNotEqual(a,b);self.assertEqual(a,[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)])
 def test_refuse_invalid_calibration(self):
  for args in [(-1,'1'*64,.02,.13),(49,'1'*64,.02,.13),(0,'x'*64,.02,.13),(0,'1'*64,.09,.13),(0,'1'*64,.02,.25)]:
   with self.assertRaises(ValueError):controls(*args)
if __name__=='__main__':unittest.main()
