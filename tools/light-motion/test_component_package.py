"""Small real ZIP/selection/guard fixtures, no large runtimes or model inference."""
import hashlib,importlib.util,io,pathlib,sys,tempfile,unittest,zipfile
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('light_package_builder',HERE/'build-component-package.py');p=importlib.util.module_from_spec(spec);sys.modules[spec.name]=p;spec.loader.exec_module(p)
class LightPackageTests(unittest.TestCase):
 def test_seekable_dry_size_matches_real_no_descriptor_archive(self):
  payloads={'python/python.exe':b'PE-tiny-fixture'*30,'models/model-manifest.json':b'{"fixture":true}','source/src/config/models.yaml':b'public fixture\n'}
  entries=[p.Entry(name,len(data),hashlib.sha256(data).hexdigest(),data=data) for name,data in sorted(payloads.items())]
  counter=p.SeekCounter();p.stream_zip(entries,counter);buffer=io.BytesIO();p.stream_zip(entries,buffer);self.assertEqual(counter.length,len(buffer.getvalue()))
  with tempfile.TemporaryDirectory(prefix='belka-light-zip-fixture-') as directory:
   root=pathlib.Path(directory).resolve();self.assertEqual(root.parent,pathlib.Path(tempfile.gettempdir()).resolve());self.assertTrue(root.name.startswith('belka-light-zip-fixture-'));archive=root/'payload.zip';archive.write_bytes(buffer.getvalue());rows=[{'path':e.path,'bytes':e.bytes,'sha256':e.sha256} for e in entries];checks=p.verify_zip(archive,rows);self.assertTrue(checks['noZip64']);self.assertTrue(checks['noDataDescriptor'])
   with zipfile.ZipFile(archive) as z:self.assertTrue(all(i.compress_type==8 and not i.flag_bits&9 for i in z.infolist()));self.assertEqual(set(z.namelist()),set(payloads))
 def test_exact_hash_mismatch_is_not_accepted_as_valid_package(self):
  data=b'known';e=p.Entry('python/known.txt',len(data),hashlib.sha256(data).hexdigest(),data=data);b=io.BytesIO();p.stream_zip([e],b)
  with tempfile.TemporaryDirectory(prefix='belka-light-bad-hash-') as directory:
   root=pathlib.Path(directory).resolve();self.assertEqual(root.parent,pathlib.Path(tempfile.gettempdir()).resolve());archive=root/'p.zip';archive.write_bytes(b.getvalue())
   with self.assertRaisesRegex(ValueError,'ZIP entry SHA'):p.verify_zip(archive,[{'path':e.path,'bytes':e.bytes,'sha256':'0'*64}])
 def test_whitelist_keeps_numeric_image_runtime_and_excludes_heavy_or_unused_parts(self):
  for path in ('python/python.exe','python/DLLs/libcrypto-3-x64.dll','python/Lib/site-packages/numpy/core/x.pyd','python/Lib/site-packages/numpy.libs/blas.dll','python/Lib/site-packages/cv2/cv2.pyd','python/Lib/site-packages/PIL/_imaging.pyd','python/Lib/site-packages/sympy/core/a.py','source/src/utils/crop.py'):self.assertTrue(p.selected_runtime(path),path)
  for path in ('python/Lib/site-packages/torch/a.py','python/Lib/site-packages/scipy/a.py','python/Lib/site-packages/pip/a.py','python/Lib/site-packages/numpy-1.26.4.whl','python/Lib/site-packages/cv2/opencv_videoio_ffmpeg4100_64.dll','python/Lib/site-packages/cv2/data/haarcascade.xml','python/Lib/site-packages/PIL/_avif.cp311-win_amd64.pyd','python/Lib/site-packages/numpy/core/tests/test_a.py','python/Lib/site-packages/sympy/polys/benchmarks/test_a.py','python/Lib/tkinter/a.py','python/Lib/ensurepip/a.py'):self.assertFalse(p.selected_runtime(path),path)
 def test_zip_slip_ads_reserved_and_case_unsafe_names_rejected(self):
  for name in ('../escape','/absolute','C:/bad','x\\bad','a/../b','a/con.txt','a/trailing.','a//b'):
   with self.assertRaises(ValueError):p.safe(name)
 def test_changed_payload_fails_while_streaming(self):
  entry=p.Entry('source/test.txt',3,hashlib.sha256(b'old').hexdigest(),data=b'new')
  with self.assertRaisesRegex(ValueError,'Payload changed'):p.stream_zip([entry],io.BytesIO())
if __name__=='__main__':unittest.main()
