// Loads only Belka's software source DLL directly; no device registration/camera enumeration.
#define NOMINMAX
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <wrl/client.h>
#include <propvarutil.h>
#include <sddl.h>
#include <iostream>
#include <fstream>
#include <vector>
#include <string>
#include <chrono>
#include <thread>
#include "../belka_ipc.hpp"
using Microsoft::WRL::ComPtr;
static void check(HRESULT hr,const char* operation) { if(FAILED(hr)) { std::cerr<<operation<<" HRESULT=0x"<<std::hex<<static_cast<unsigned long>(hr)<<std::endl; throw hr; } }
static ComPtr<IMFMediaEvent> nextEvent(IMFMediaEventGenerator* generator, MediaEventType desired, int timeout=3000) {
 auto deadline=GetTickCount64()+timeout;
 while(GetTickCount64()<deadline) {
  ComPtr<IMFMediaEvent> event;
  HRESULT hr=generator->GetEvent(MF_EVENT_FLAG_NO_WAIT,&event);
  if(hr==MF_E_NO_EVENTS_AVAILABLE){Sleep(5);continue;} check(hr,"GetEvent");
  MediaEventType type;check(event->GetType(&type),"GetType");
  HRESULT status;check(event->GetStatus(&status),"GetStatus");check(status,"event status");
  if(type==desired)return event;
 }
 throw E_ABORT;
}
int wmain(int argc,wchar_t** argv) {
 ComPtr<IMFMediaSourceEx> source;
 ComPtr<IMFActivate> activate;
 HMODULE module=nullptr;
 try {
  if(argc<3)throw E_INVALIDARG;
  std::wstring dll=argv[1], output=argv[2], format=argc>3?argv[3]:L"RGB32";
  UINT32 width=argc>4?_wtoi(argv[4]):640,height=argc>5?_wtoi(argv[5]):360;
  int frames=argc>6?_wtoi(argv[6]):4;
  if(frames<1||frames>120)throw E_INVALIDARG;
  check(CoInitializeEx(nullptr,COINIT_MULTITHREADED),"CoInitialize");
  check(MFStartup(MF_VERSION),"MFStartup");
  module=LoadLibraryExW(dll.c_str(),nullptr,LOAD_WITH_ALTERED_SEARCH_PATH);
  if(!module)throw HRESULT_FROM_WIN32(GetLastError());
  using GetFactory=HRESULT(WINAPI*)(REFCLSID,REFIID,void**);
  auto getFactory=reinterpret_cast<GetFactory>(GetProcAddress(module,"DllGetClassObject"));
  if(!getFactory)throw E_NOINTERFACE;
  ComPtr<IClassFactory> factory;
  const std::wstring policy=argc>7?argv[7]:L"test";
  check(getFactory(policy==L"production"?belka::ipc::kSourceClsid:belka::ipc::kTestSourceClsid,IID_PPV_ARGS(&factory)),"DllGetClassObject");
  check(factory->CreateInstance(nullptr,IID_PPV_ARGS(&activate)),"CreateInstance");
  HANDLE token=nullptr;check(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token)?S_OK:HRESULT_FROM_WIN32(GetLastError()),"token");
  DWORD count=0;GetTokenInformation(token,TokenUser,nullptr,0,&count);std::vector<BYTE> tokenBytes(count);
  check(GetTokenInformation(token,TokenUser,tokenBytes.data(),count,&count)?S_OK:HRESULT_FROM_WIN32(GetLastError()),"owner");CloseHandle(token);
  PWSTR sid=nullptr;check(ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(tokenBytes.data())->User.Sid,&sid)?S_OK:E_FAIL,"sid");
  check(activate->SetString(belka::ipc::kOwnerSidAttribute,policy==L"owner-mismatch"?L"S-1-5-21-0-0-0-1001":sid),"set owner sid");LocalFree(sid);
  DWORD sessionId=0;check(ProcessIdToSessionId(GetCurrentProcessId(),&sessionId)?S_OK:E_FAIL,"session");
  check(activate->SetUINT32(belka::ipc::kOwnerSessionAttribute,policy==L"session-mismatch"?sessionId+1:sessionId),"set owner session");  check(activate->ActivateObject(IID_PPV_ARGS(&source)),"ActivateObject software source");
  ComPtr<IMFSampleAllocatorControl> control;
  check(source.As(&control),"IMFSampleAllocatorControl");
  ComPtr<IMFVideoSampleAllocator> allocator;
  check(MFCreateVideoSampleAllocatorEx(IID_PPV_ARGS(&allocator)),"MFCreateVideoSampleAllocatorEx");
  check(control->SetDefaultAllocator(0,allocator.Get()),"SetDefaultAllocator");
  ComPtr<IMFPresentationDescriptor> pd;
  check(source->CreatePresentationDescriptor(&pd),"CreatePresentationDescriptor");
  check(pd->SelectStream(0),"SelectStream");
  BOOL selected=FALSE;
  ComPtr<IMFStreamDescriptor> sd;
  check(pd->GetStreamDescriptorByIndex(0,&selected,&sd),"GetStreamDescriptor");
  ComPtr<IMFMediaTypeHandler> handler;check(sd->GetMediaTypeHandler(&handler),"GetMediaTypeHandler");
  DWORD typeCount=0;check(handler->GetMediaTypeCount(&typeCount),"GetMediaTypeCount");
  bool found=false;
  for(DWORD i=0;i<typeCount;++i) {
   ComPtr<IMFMediaType> type;check(handler->GetMediaTypeByIndex(i,&type),"GetMediaTypeByIndex");
   GUID subtype;UINT32 w=0,h=0;check(type->GetGUID(MF_MT_SUBTYPE,&subtype),"subtype");
   check(MFGetAttributeSize(type.Get(),MF_MT_FRAME_SIZE,&w,&h),"size");
   if(subtype==MFVideoFormat_NV12) {
    UINT32 matrix=0,range=0;
    check(type->GetUINT32(MF_MT_YUV_MATRIX,&matrix),"NV12 matrix metadata");
    check(type->GetUINT32(MF_MT_VIDEO_NOMINAL_RANGE,&range),"NV12 nominal range metadata");
    if(matrix!=MFVideoTransferMatrix_BT601||range!=MFNominalRange_16_235)throw MF_E_INVALIDMEDIATYPE;
   }
   if(w==width&&h==height&&subtype==(format==L"NV12"?MFVideoFormat_NV12:MFVideoFormat_RGB32)){
    check(handler->SetCurrentMediaType(type.Get()),"SetCurrentMediaType");found=true;break;
   }
  }
  if(!found)throw MF_E_INVALIDMEDIATYPE;
  PROPVARIANT position;PropVariantInit(&position);
  check(source->Start(pd.Get(),&GUID_NULL,&position),"Start");
  auto event=nextEvent(source.Get(),MENewStream);
  PROPVARIANT value;PropVariantInit(&value);check(event->GetValue(&value),"new stream value");
  ComPtr<IMFMediaStream> stream;check(value.punkVal->QueryInterface(IID_PPV_ARGS(&stream)),"IMFMediaStream");PropVariantClear(&value);
  nextEvent(source.Get(),MESourceStarted);nextEvent(stream.Get(),MEStreamStarted);
  std::vector<BYTE> packed;
  for(int n=0;n<frames;++n) {
   check(stream->RequestSample(nullptr),"RequestSample");
   auto sampleEvent=nextEvent(stream.Get(),MEMediaSample);
   PROPVARIANT sampleValue;PropVariantInit(&sampleValue);check(sampleEvent->GetValue(&sampleValue),"sample event");
   ComPtr<IMFSample> sample;check(sampleValue.punkVal->QueryInterface(IID_PPV_ARGS(&sample)),"IMFSample");PropVariantClear(&sampleValue);
   ComPtr<IMFMediaBuffer> buffer;check(sample->GetBufferByIndex(0,&buffer),"GetBufferByIndex");
   ComPtr<IMF2DBuffer2> image;check(buffer.As(&image),"IMF2DBuffer2");
   BYTE* scan=nullptr;BYTE* start=nullptr;LONG pitch=0;DWORD length=0;
   check(image->Lock2DSize(MF2DBuffer_LockFlags_Read,&scan,&pitch,&start,&length),"Lock2DSize");
   const UINT32 rowBytes=width*(format==L"NV12"?1:4),rows=height*(format==L"NV12"?3:2)/(format==L"NV12"?2:2);
   packed.resize(static_cast<size_t>(rowBytes)*rows);
   for(UINT32 y=0;y<rows;++y)memcpy(packed.data()+static_cast<size_t>(rowBytes)*y,scan+static_cast<ptrdiff_t>(pitch)*y,rowBytes);
   check(image->Unlock2D(),"Unlock2D");
  }
  std::ofstream file(output,std::ios::binary);file.write(reinterpret_cast<const char*>(packed.data()),packed.size());file.close();if(!file)throw E_FAIL;
  uint64_t hash=1469598103934665603ULL;for(auto b:packed){hash^=b;hash*=1099511628211ULL;}
  check(source->Stop(),"Stop");nextEvent(source.Get(),MESourceStopped);
  check(source->Shutdown(),"Shutdown");
  DWORD characteristics=0; HRESULT post=source->GetCharacteristics(&characteristics);
  if(post!=MF_E_SHUTDOWN)throw E_UNEXPECTED;
  source.Reset();stream.Reset();activate->ShutdownObject();activate.Reset();factory.Reset();
  MFShutdown();CoUninitialize();
  std::cout<<"{\"event\":\"source_smoke\",\"evidence\":\"directDLL-simulatedTransport\",\"registeredDeviceUsed\":false,\"physicalCameraOpened\":false,\"width\":"<<width<<",\"height\":"<<height<<",\"mediaTypeCount\":"<<typeCount<<",\"frames\":"<<frames<<",\"bytes\":"<<packed.size()<<",\"fnv1a64\":\""<<std::hex<<hash<<"\",\"shutdownResult\":"<<std::dec<<static_cast<long>(post)<<"}"<<std::endl;
  // The C++/WinRT factory cache may retain module state until process teardown.
  // Leave the directly loaded module mapped until normal process exit.
  return 0;
 } catch(HRESULT hr) {
  if(source)source->Shutdown();if(activate)activate->ShutdownObject();
  std::cerr<<"source_smoke failed HRESULT=0x"<<std::hex<<static_cast<unsigned long>(hr)<<std::endl;
  return 1;
 }
}
