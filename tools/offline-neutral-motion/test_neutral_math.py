import unittest,math
from neutral_math import *

class NeutralProofMathTests(unittest.TestCase):
 def test_low_fps_blinks_have_two_fully_closed_frames_each(self):
  data=[controls(i) for i in range(FRAME_COUNT)]
  for label in ("blink-one","blink-two"):
   self.assertEqual(sum(x["label"]==label and x["eyeClosure"]>.999 for x in data),2)
 def test_neutral_endpoints_and_no_smile_or_lip_controls(self):
  for i in range(FRAME_COUNT):
   p=controls(i)
   self.assertTrue(0<=p["eyeClosure"]<=1)
   self.assertTrue(0<=p["pitchDegrees"]<=6)
   self.assertTrue(abs(p["eyeballX"])<=14)
   for key in ("smile","wink","eyebrow","lipVariation0","lipVariation1","lipVariation2","lipVariation3"):self.assertEqual(p[key],0)
   self.assertFalse(p["lipRetargeting"])
  for i in (0,95):
   p=controls(i)
   for key in ("pitchDegrees","yawDegrees","rollDegrees","eyeClosure","eyeballX","eyeballY"):self.assertEqual(p[key],0)
 def test_pose_and_gaze_are_distinct_held_events(self):
  self.assertGreater(controls(33)["pitchDegrees"],5.9)
  self.assertEqual(controls(54)["eyeballX"],-14)
  self.assertEqual(controls(69)["eyeballX"],14)
  self.assertEqual(controls(54)["pitchDegrees"],0)
 def test_invalid_frame_and_bad_landmarks_fail(self):
  for i in (-1,96,.5):
   with self.assertRaises(ValueError):controls(i)
  with self.assertRaises(ValueError):points_from_json({"landmarks":[]},100,100)
  points=[{"x":.5,"y":.5}]*478
  with self.assertRaises(ValueError):points_from_json({"landmarks":points,"width":100},200,100)
  with self.assertRaises(ValueError):baseline_ratios([(0,0)]*478)
 def test_crop_keeps_eye_axis_horizontal_and_has_inverse(self):
  pts=[(500.,400.) for _ in range(478)]
  for k,i in enumerate(FACE_OVAL):
   a=k/len(FACE_OVAL)*2*math.pi;pts[i]=(500+90*math.cos(a),400+120*math.sin(a))
  pts[33]=(450,370);pts[133]=(470,372);pts[263]=(530,378);pts[362]=(550,380)
  g=crop_geometry(pts,1000,900)
  a=apply_affine(g["originalToCrop"],(460,371));b=apply_affine(g["originalToCrop"],(540,379))
  self.assertAlmostEqual(a[1],b[1])
  center=apply_affine(g["originalToCrop"],g["center"])
  self.assertAlmostEqual(center[0],256);self.assertAlmostEqual(center[1],256)
  for point in ((100,200),(500,400)):
   restored=apply_affine(g["cropToOriginal"],apply_affine(g["originalToCrop"],point))
   self.assertAlmostEqual(restored[0],point[0]);self.assertAlmostEqual(restored[1],point[1])
 def test_affine_roundtrip(self):
  m=[[1.2,.3,44],[-.3,1.2,-10],[0,0,1]];inv=inverse_affine(m)
  for p in ((0,0),(500,700),(100,-20)):
   q=apply_affine(inv,apply_affine(m,p))
   self.assertAlmostEqual(q[0],p[0]);self.assertAlmostEqual(q[1],p[1])

if __name__=="__main__":unittest.main()
