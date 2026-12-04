// Pipe identity checks are used by the production FrameServer source.
// Test builds skip protected image placement only; SID/session/pipe ACL checks remain.
#pragma once
#include <aclapi.h>
#include <sddl.h>
#include <shlobj.h>
#include <knownfolders.h>
#include <string>
#include <vector>
namespace belka::security {
struct AutoHandle { HANDLE h; ~AutoHandle(){if(h && h!=INVALID_HANDLE_VALUE)CloseHandle(h);} };
inline bool Privileged(PSID sid) {
 if(IsWellKnownSid(sid,WinLocalSystemSid)||IsWellKnownSid(sid,WinBuiltinAdministratorsSid))return true;
 PSID trusted=nullptr;bool okay=false;
 if(ConvertStringSidToSidW(L"S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464",&trusted)){okay=EqualSid(sid,trusted)!=FALSE;LocalFree(trusted);}
 return okay;
}
inline bool ProtectedPath(const std::wstring& path) {
 DWORD attr=GetFileAttributesW(path.c_str());
 if(attr==INVALID_FILE_ATTRIBUTES||(attr&FILE_ATTRIBUTE_REPARSE_POINT))return false;
 PSID owner=nullptr;PACL dacl=nullptr;PSECURITY_DESCRIPTOR descriptor=nullptr;
 if(GetNamedSecurityInfoW(path.c_str(),SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION|DACL_SECURITY_INFORMATION,&owner,nullptr,&dacl,nullptr,&descriptor)!=ERROR_SUCCESS)return false;
 bool okay=owner&&Privileged(owner)&&dacl;
 constexpr DWORD writeMask=FILE_WRITE_DATA|FILE_APPEND_DATA|FILE_WRITE_EA|FILE_WRITE_ATTRIBUTES|FILE_DELETE_CHILD|DELETE|WRITE_DAC|WRITE_OWNER|GENERIC_WRITE|GENERIC_ALL;
 for(DWORD n=0;okay&&n<dacl->AceCount;++n){void* raw=nullptr;if(!GetAce(dacl,n,&raw)){okay=false;break;}auto head=static_cast<ACE_HEADER*>(raw);
  if(head->AceFlags&INHERIT_ONLY_ACE)continue;
  if(head->AceType==ACCESS_ALLOWED_ACE_TYPE){auto ace=static_cast<ACCESS_ALLOWED_ACE*>(raw);if((ace->Mask&writeMask)&&!Privileged(&ace->SidStart))okay=false;}
  else if(head->AceType!=ACCESS_DENIED_ACE_TYPE&&head->AceType!=SYSTEM_AUDIT_ACE_TYPE)okay=false;
 }
 LocalFree(descriptor);return okay;
}
inline bool EqualPath(const std::wstring&a,const std::wstring&b){return CompareStringOrdinal(a.c_str(),-1,b.c_str(),-1,TRUE)==CSTR_EQUAL;}
inline bool BrokerIdentity(HANDLE pipe,const std::wstring& expectedSid,DWORD expectedSession) {
 if(expectedSid.empty()||!expectedSession)return false;
 PSID expected=nullptr;if(!ConvertStringSidToSidW(expectedSid.c_str(),&expected))return false;
 auto freeSid=wil::scope_exit([&]{LocalFree(expected);});
 if(!IsValidSid(expected)||IsWellKnownSid(expected,WinLocalSystemSid)||IsWellKnownSid(expected,WinLocalServiceSid))return false;
 ULONG pid=0,session=0;
 if(!GetNamedPipeServerProcessId(pipe,&pid)||!GetNamedPipeServerSessionId(pipe,&session)||session!=expectedSession)return false;
 AutoHandle process{OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid)};
 if(!process.h)return false;
 HANDLE rawToken=nullptr;if(!OpenProcessToken(process.h,TOKEN_QUERY,&rawToken))return false;
 AutoHandle token{rawToken};DWORD bytes=0;GetTokenInformation(token.h,TokenUser,nullptr,0,&bytes);
 if(!bytes||bytes>65536)return false;
 std::vector<BYTE> user(bytes);
 if(!GetTokenInformation(token.h,TokenUser,user.data(),bytes,&bytes)||!EqualSid(expected,reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid))return false;
 PSID pipeOwner=nullptr;PACL pipeDacl=nullptr;PSECURITY_DESCRIPTOR sd=nullptr;
 if(GetSecurityInfo(pipe,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION|DACL_SECURITY_INFORMATION,&pipeOwner,nullptr,&pipeDacl,nullptr,&sd)!=ERROR_SUCCESS)return false;
 auto freeSD=wil::scope_exit([&]{LocalFree(sd);});
 if(!pipeOwner||!EqualSid(pipeOwner,expected)||!pipeDacl)return false;
 for(DWORD n=0;n<pipeDacl->AceCount;++n){void* raw=nullptr;if(!GetAce(pipeDacl,n,&raw))return false;auto head=static_cast<ACE_HEADER*>(raw);
  if(head->AceType!=ACCESS_ALLOWED_ACE_TYPE)return false;
  auto ace=static_cast<ACCESS_ALLOWED_ACE*>(raw);PSID sid=&ace->SidStart;
  if(!EqualSid(expected,sid)&&!IsWellKnownSid(sid,WinLocalServiceSid)&&!IsWellKnownSid(sid,WinLocalSystemSid))return false;
 }
#ifndef BELKA_TEST_BUILD
 wchar_t image[32768]{};DWORD count=32768;
 if(!QueryFullProcessImageNameW(process.h,0,image,&count))return false;
 PWSTR known=nullptr;if(FAILED(SHGetKnownFolderPath(FOLDERID_ProgramFiles,KF_FLAG_DEFAULT,nullptr,&known)))return false;
 std::wstring programFiles(known);CoTaskMemFree(known);
 std::wstring app=programFiles+L"\\BelkaAvatarCam",root=app+L"\\native",broker=root+L"\\BelkaAvatarCamBroker.exe";
 if(!EqualPath(std::wstring(image,count),broker)||!ProtectedPath(programFiles)||!ProtectedPath(app)||!ProtectedPath(root)||!ProtectedPath(broker)||!ProtectedPath(root+L"\\BelkaAvatarCamSource.dll"))return false;
#endif
 return true;
}
}
