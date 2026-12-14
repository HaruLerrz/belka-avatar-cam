import unittest,math,tempfile
from pathlib import Path
from bank_math import *
from bank import pack_atlas,rgba_hash

class BankRecipeTests(unittest.TestCase):
 def test_bank_never_reintroduces_smile_or_long_blink_hold(self):
  for clip,duration in CLIP_DURATIONS.items():
   count=round(duration*FPS)+1
   self.assertEqual(clip_controls(clip,0),zero());self.assertEqual(clip_controls(clip,count-1),zero())
   changed=False
   for i in range(count):
    p=clip_controls(clip,i)
    if clip!="idle":self.assertEqual(p["eyeClosure"],0)
    else:self.assertTrue(0<=p["eyeClosure"]<=1)
    for k in ("smile","wink","eyebrow","lipVariation0","lipVariation1","lipVariation2","lipVariation3"):self.assertEqual(p[k],0)
    changed|=any(p[k]!=0 for k in ("pitchDegrees","yawDegrees","rollDegrees","eyeballX"))
   self.assertTrue(changed)
 def test_short_B_has_one_closed_frame_per_event_and_no_blink_reference(self):
  self.assertEqual([i for i in range(97) if clip_controls("idle",i)["eyeClosure"]>.999],[25,63])
  self.assertTrue(all(clip_controls("idle",i,False)["eyeClosure"]==0 for i in range(97)))
 def test_idle_ends_with_small_slope(self):
  end=round(CLIP_DURATIONS["idle"]*FPS)
  for i in (1,end-1):
   p=clip_controls("idle",i)
   self.assertLess(abs(p["yawDegrees"]),.001)
   self.assertLess(abs(p["pitchDegrees"]),.002)
 def test_atlas_padding_and_endpoints_share_exact_rgba_anchor(self):
  from PIL import Image
  neutral=Image.new("RGBA",(320,180),(10,20,30,255))
  other=Image.new("RGBA",(320,180),(30,20,10,255))
  atlas,rows=pack_atlas([neutral,other,neutral],neutral,2)
  self.assertEqual(atlas.size,(640,360));self.assertEqual(rows,2)
  self.assertEqual(rgba_hash(atlas.crop((0,180,320,360))),rgba_hash(neutral))
  self.assertEqual(rgba_hash(atlas.crop((320,180,640,360))),rgba_hash(neutral))
 def test_short_blink_is_250ms_not_a_long_hold(self):
  samples=[short_blink(i/12) for i in range(48)]
  self.assertEqual(sum(x>.999 for x in samples),1)
  self.assertEqual(short_blink(2),0);self.assertEqual(short_blink(2.25),0)
  self.assertGreater(short_blink(2.1666667),.4);self.assertLess(short_blink(2.1666667),.7)

if __name__=="__main__":unittest.main()
