import unittest
from speaking_math import controls,FRAME_COUNT,MAX_LIP_RATIO,calm_idle_controls,calm_blink_schedule,CALM_IDLE_FRAME_COUNT,photo_lip_peak

class SpeakingMathTest(unittest.TestCase):
 def test_neutral_endpoints_and_bounded_non_smiling_pulses(self):
  rows=[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)]
  self.assertEqual(rows[0]['lipTargetRatio'],.02);self.assertEqual(rows[-1]['lipTargetRatio'],.02)
  self.assertTrue(all(.02<=r['lipTargetRatio']<=MAX_LIP_RATIO and r['smile']==0 and not r['audioSynchronized'] for r in rows))
  self.assertGreater(sum(r['mouthOpening']>.3 for r in rows),8);self.assertGreater(sum(r['mouthOpening']==0 for r in rows),8)
  self.assertEqual(sum(r['eyeClosure']>=.999 for r in rows),1)
  self.assertTrue(all(all(r[k]==0 for k in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','bodyMotion')) for r in rows))
 def test_source_specific_timing_and_repeatable_output(self):
  a=[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)];b=[controls(i,'2'*64,.02) for i in range(FRAME_COUNT)]
  self.assertNotEqual(a,b);self.assertEqual(a,[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)])
 def test_refuse_invalid_calibration(self):
  for args in [(-1,'1'*64,.02,.13),(49,'1'*64,.02,.13),(0,'x'*64,.02,.13),(0,'1'*64,.09,.13),(0,'1'*64,.02,.25)]:
   with self.assertRaises(ValueError):controls(*args)
 def test_calm_idle_is_mostly_exact_neutral_with_sparse_seeded_blinks(self):
  rows=[calm_idle_controls(i,'1'*64) for i in range(CALM_IDLE_FRAME_COUNT)]
  self.assertEqual(CALM_IDLE_FRAME_COUNT,193);self.assertEqual(rows[0]['eyeClosure'],0);self.assertEqual(rows[-1]['eyeClosure'],0)
  self.assertEqual(sum(r['eyeClosure']>0 for r in rows),6);self.assertEqual(sum(r['eyeClosure']==1 for r in rows),2)
  self.assertTrue(all(all(r[k]==0 for k in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','bodyMotion','smile')) for r in rows))
  a,b=calm_blink_schedule('1'*64);self.assertGreater(abs((b-a)-(192-(b-a))),10)
  self.assertNotEqual(calm_blink_schedule('1'*64),calm_blink_schedule('2'*64))
 def test_photo_only_budget_uses_own_baseline_with_cap_and_delta(self):
  for baseline in (0.,.0118178,.0482217,.079,.08):
   expected=min(.10,baseline+.04);self.assertEqual(photo_lip_peak(baseline),expected)
   rows=[controls(i,'1'*64,baseline) for i in range(FRAME_COUNT)]
   self.assertTrue(all(baseline<=r['lipTargetRatio']<=expected for r in rows))
   self.assertEqual(rows[0]['lipTargetRatio'],baseline);self.assertEqual(rows[-1]['lipTargetRatio'],baseline)
  for invalid in (-.01,.081,float('nan'),float('inf')):
   with self.assertRaises(ValueError):photo_lip_peak(invalid)
 def test_debug_override_is_explicit_and_does_not_change_default(self):
  normal=[controls(i,'1'*64,.02) for i in range(FRAME_COUNT)]
  debug=[controls(i,'1'*64,.02,.18) for i in range(FRAME_COUNT)]
  self.assertLessEqual(max(r['lipTargetRatio'] for r in normal),.06)
  self.assertGreater(max(r['lipTargetRatio'] for r in debug),.1)
if __name__=='__main__':unittest.main()
