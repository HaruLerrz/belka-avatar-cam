"""Portable fixtures for source tooling only; these never execute Mac runtime binaries."""
import copy,importlib.util,io,json,pathlib,stat,struct,tarfile,tempfile,types,unittest,zipfile
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[3]
spec=importlib.util.spec_from_file_location("belka_mac_motion_runtime",ROOT/"tools/prepare-motion-runtime-macos.py")
mac=importlib.util.module_from_spec(spec);spec.loader.exec_module(mac)
MANIFEST=json.loads((ROOT/"tools/motion-runtime-macos-artifacts.json").read_text(encoding="utf8"))
def tar(items):
 data=io.BytesIO()
 with tarfile.open(fileobj=data,mode="w") as archive:
  for name,kind,target in items:
   entry=tarfile.TarInfo(name);entry.mode=0o755 if kind=="dir" else 0o555
   if kind=="dir":entry.type=tarfile.DIRTYPE;archive.addfile(entry)
   elif kind=="file":entry.size=1;archive.addfile(entry,io.BytesIO(b"x"))
   else:entry.type={"link":tarfile.SYMTYPE,"hard":tarfile.LNKTYPE,"fifo":tarfile.FIFOTYPE}[kind];entry.linkname=target;archive.addfile(entry)
 data.seek(0);return tarfile.open(fileobj=data,mode="r")
def thin(cpu=0x100000c,minimum=(13,0,0)):
 version=(minimum[0]<<16)|(minimum[1]<<8)|minimum[2]
 return struct.pack("<IIIIIIII",0xfeedfacf,cpu,0,2,1,24,0,0)+struct.pack("<IIIIII",0x32,24,1,version,version,0)
class MacMotionRuntimeSourceTests(unittest.TestCase):
 def test_manifest_matrix_is_native_mac13_and_models_are_the_same_five(self):
  for target in ("darwin-arm64","darwin-x64"):
   row=mac.validate_manifest(MANIFEST,target);self.assertEqual(len(row["wheels"]),18);self.assertEqual(row["execution"],"NOT_RUN")
  self.assertEqual(MANIFEST["targets"]["darwin-x64"]["torchVersion"],"2.2.2")
  self.assertEqual(MANIFEST["targets"]["darwin-arm64"]["torchVersion"],"2.7.1")
  wrong=copy.deepcopy(MANIFEST);wrong["targets"]["darwin-arm64"]["wheels"][0]["name"]="torch-fixture-cp311-cp311-macosx_14_0_arm64.whl"
  with self.assertRaises(ValueError):mac.validate_manifest(wrong,"darwin-arm64")
  wrong=copy.deepcopy(MANIFEST);wrong["modelsReceipt"]["files"][0]["path"]="liveportrait/landmark203.onnx"
  with self.assertRaises(ValueError):mac.validate_manifest(wrong,"darwin-arm64")
 def test_windows_host_gate_refuses_before_launching_any_command(self):
  with patch.object(mac.sys,"platform","win32"),patch.object(mac.subprocess,"run",side_effect=AssertionError("No process may launch")):
   for target in ("darwin-arm64","darwin-x64"):
    with self.assertRaises(RuntimeError):mac.host_gate(target)
 def test_wrong_arch_and_rosetta_are_refused(self):
  with patch.object(mac.sys,"platform","darwin"),patch.object(mac.platform,"machine",return_value="arm64"):
   with self.assertRaises(RuntimeError):mac.host_gate("darwin-x64")
  translated=types.SimpleNamespace(returncode=0,stdout="1\n")
  with patch.object(mac.sys,"platform","darwin"),patch.object(mac.platform,"machine",return_value="x86_64"),patch.object(mac.subprocess,"run",return_value=translated):
   with self.assertRaises(RuntimeError):mac.host_gate("darwin-x64")
 def test_python_archive_keeps_internal_links_and_executable_modes(self):
  with tar([("python","dir",""),("python/bin","dir",""),("python/bin/python3.11","file",""),("python/bin/python3","link","python3.11")]) as archive:
   entries=mac.inspect_tar(archive);self.assertEqual(entries[2][1].mode&0o777,0o555);self.assertTrue(entries[3][1].issym())
 def test_escaping_dangling_cycle_parent_writes_and_special_tar_members_are_rejected(self):
  cases=[
   [("python/bin/python3","link","../../../outside")],
   [("python/bin/python3","link","missing")],
   [("python/a","link","b"),("python/b","link","a")],
   [("python/a","link","real"),("python/real","dir",""),("python/a/file","file","")],
   [("python/a","hard","python/b")],[("python/a","fifo","")],[("../outside","file","")],
  ]
  for items in cases:
   with self.subTest(items=items),tar(items) as archive:
    with self.assertRaises(ValueError):mac.inspect_tar(archive)
 def test_zip_paths_and_special_files_are_checked_without_extracting(self):
  for name,mode,payload in [("../outside",0o100644,b"x"),("pkg/alias",stat.S_IFLNK|0o777,b"../../outside"),("pkg/fifo",stat.S_IFIFO|0o644,b"")]:
   data=io.BytesIO()
   with zipfile.ZipFile(data,"w") as archive:
    entry=zipfile.ZipInfo(name);entry.external_attr=mode<<16;archive.writestr(entry,payload)
   data.seek(0)
   with self.subTest(name=name),zipfile.ZipFile(data) as archive:
    with self.assertRaises(ValueError):mac.inspect_zip(archive)
 def test_macho_arch_and_minimum_os_checked_without_execution(self):
  with tempfile.TemporaryDirectory(prefix="belka-mac-motion-fixture-") as value:
   folder=pathlib.Path(value).resolve();self.assertEqual(folder.parent,pathlib.Path(tempfile.gettempdir()).resolve())
   file=folder/"python/bin/python3.11";file.parent.mkdir(parents=True);file.write_bytes(thin())
   self.assertEqual(mac.macho_info(file),{"arm64":(13,0,0)});self.assertEqual(len(mac.validate_native_tree(folder,"arm64")),1)
   with self.assertRaises(ValueError):mac.validate_native_tree(folder,"x64")
   file.write_bytes(thin(minimum=(14,0,0)))
   with self.assertRaises(ValueError):mac.validate_native_tree(folder,"arm64")
 def test_existing_proof_receipt_refused_before_any_neural_process(self):
  with tempfile.TemporaryDirectory(prefix="belka-mac-motion-fixture-") as value:
   folder=pathlib.Path(value).resolve();self.assertEqual(folder.parent,pathlib.Path(tempfile.gettempdir()).resolve())
   output=folder/"local-data/motion-runtime/darwin-arm64";output.mkdir(parents=True);(output/"RUNTIME.json").write_text("preserve")
   args=types.SimpleNamespace(target="darwin-arm64",output=output,image=folder/"image.png",landmarks=folder/"landmarks.json")
   with patch.object(mac,"ROOT",folder),patch.object(mac,"host_gate",return_value={}),patch.object(mac.subprocess,"run",side_effect=AssertionError("No process may launch")):
    with self.assertRaises(ValueError):mac.prove(args,MANIFEST)
   self.assertEqual((output/"RUNTIME.json").read_text(),"preserve")
if __name__=="__main__":unittest.main(verbosity=2)
