#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>
#include <stdio.h>
#include <string.h>
static HWND edit,window;
static HHOOK hook;
static int focus_receiver(void){
 DWORD foreground=GetWindowThreadProcessId(GetForegroundWindow(),NULL),current=GetCurrentThreadId();
 BOOL attached=foreground&&foreground!=current&&AttachThreadInput(current,foreground,TRUE);
 ShowWindow(window,SW_RESTORE);SetWindowPos(window,HWND_TOPMOST,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE);
 SetForegroundWindow(window);SetActiveWindow(window);SetFocus(edit);
 // Hosted jobs have no Explorer click granting foreground permission. This
 // disposable input harness can establish it with an Alt tap; app code never does.
 if(GetForegroundWindow()!=window){INPUT taps[2]={0};taps[0].type=taps[1].type=INPUT_KEYBOARD;taps[0].ki.wVk=taps[1].ki.wVk=VK_MENU;taps[1].ki.dwFlags=KEYEVENTF_KEYUP;SendInput(2,taps,sizeof(INPUT));SetForegroundWindow(window);SetFocus(edit);}
 int focused=GetForegroundWindow()==window&&GetFocus()==edit;
 DWORD foreground_pid=0;GetWindowThreadProcessId(GetForegroundWindow(),&foreground_pid);
 // Which program holds the foreground when this window cannot take it (its file name only).
 wchar_t image[MAX_PATH]=L"";DWORD size=MAX_PATH;HANDLE process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,foreground_pid);
 if(process){if(!QueryFullProcessImageNameW(process,0,image,&size))image[0]=0;CloseHandle(process);}
 const wchar_t *base=wcsrchr(image,L'\\');base=base?base+1:image;
 wchar_t cls[64]=L"";GetClassNameW(GetForegroundWindow(),cls,64);
 printf("{\"type\":\"focus-diagnostic\",\"foregroundPid\":%lu,\"foregroundProgram\":\"%ls\",\"foregroundClass\":\"%ls\",\"ownPid\":%lu,\"attached\":%s,\"foregroundExists\":%s,\"localFocus\":%s}\n",foreground_pid,base,cls,GetCurrentProcessId(),attached?"true":"false",GetForegroundWindow()?"true":"false",GetFocus()==edit?"true":"false");
 if(attached)AttachThreadInput(current,foreground,FALSE);
 return focused;
}
static LRESULT CALLBACK keyboard(int n,WPARAM w,LPARAM l){
 if(n==HC_ACTION){KBDLLHOOKSTRUCT *k=(KBDLLHOOKSTRUCT*)l;
  printf("{\"type\":\"key\",\"vk\":%lu,\"scan\":%lu,\"extended\":%s,\"down\":%s,\"injected\":%s}\n",k->vkCode,k->scanCode,(k->flags&LLKHF_EXTENDED)?"true":"false",(w==WM_KEYDOWN||w==WM_SYSKEYDOWN)?"true":"false",(k->flags&LLKHF_INJECTED)?"true":"false");
 }
 return CallNextHookEx(hook,n,w,l);
}
static LRESULT CALLBACK wheel(int n,WPARAM w,LPARAM l){
 if(n==HC_ACTION&&(w==WM_MOUSEWHEEL||w==WM_MOUSEHWHEEL))printf("{\"type\":\"wheel\",\"horizontal\":%s,\"delta\":%d}\n",w==WM_MOUSEHWHEEL?"true":"false",(int)(short)HIWORD(((MSLLHOOKSTRUCT*)l)->mouseData));
 return CallNextHookEx(NULL,n,w,l);
}
static LRESULT CALLBACK handler(HWND h,UINT m,WPARAM w,LPARAM l){
 if(m==WM_APP){SetWindowTextW(edit,L"");printf("{\"type\":\"cleared\",\"focused\":%s}\n",focus_receiver()?"true":"false");return 0;}
 // The deck proof opens Windows overlays (snipping, Task view, search); Escape closes the one in front.
 // Which desktop takes input: "Default" normally, "Winlogon" while the computer is locked (then it
 // cannot be opened at all from this session).
 if(m==WM_APP+2){HDESK d=OpenInputDesktop(0,FALSE,DESKTOP_READOBJECTS);wchar_t name[64]=L"";DWORD got=0,error=d?0:GetLastError();if(d){GetUserObjectInformationW(d,UOI_NAME,name,sizeof(name),&got);CloseDesktop(d);}printf("{\"type\":\"input-desktop\",\"name\":\"%ls\",\"error\":%lu}\n",name,error);return 0;}
 if(m==WM_APP+1){INPUT taps[2]={0};taps[0].type=taps[1].type=INPUT_KEYBOARD;taps[0].ki.wVk=taps[1].ki.wVk=VK_ESCAPE;taps[1].ki.dwFlags=KEYEVENTF_KEYUP;SendInput(2,taps,sizeof(INPUT));puts("{\"type\":\"escaped\"}");return 0;}
 if(m==WM_DESTROY){PostQuitMessage(0);return 0;}return DefWindowProcW(h,m,w,l);
}
static DWORD WINAPI commands(void *unused){char line[64];while(fgets(line,sizeof(line),stdin))PostMessageW(window,!strncmp(line,"escape",6)?WM_APP+1:!strncmp(line,"desktop",7)?WM_APP+2:WM_APP,0,0);PostMessageW(window,WM_CLOSE,0,0);return 0;}
int main(void){
 setvbuf(stdout,NULL,_IONBF,0);HINSTANCE instance=GetModuleHandleW(NULL);
 WNDCLASSW cls={0};cls.lpfnWndProc=handler;cls.hInstance=instance;cls.lpszClassName=L"ControllerPlusNativeTest";RegisterClassW(&cls);
 window=CreateWindowW(cls.lpszClassName,L"Controller+ native input test",WS_OVERLAPPEDWINDOW|WS_VISIBLE,100,100,600,250,NULL,NULL,instance,NULL);
 edit=CreateWindowW(L"EDIT",L"",WS_CHILD|WS_VISIBLE|ES_MULTILINE,10,10,550,180,window,NULL,instance,NULL);
 SetForegroundWindow(window);SetFocus(edit);hook=SetWindowsHookExW(WH_KEYBOARD_LL,keyboard,instance,0);if(!hook||!SetWindowsHookExW(WH_MOUSE_LL,wheel,instance,0))return 1;
 CreateThread(NULL,0,commands,NULL,0,NULL);puts("{\"type\":\"ready\"}");
 POINT last={-1,-1};wchar_t previous[4096]=L"";BYTE keys[256]={0};XINPUT_STATE old[4]={0};int found[4]={0};
 for(;;){MSG msg;while(PeekMessageW(&msg,NULL,0,0,PM_REMOVE)){if(msg.message==WM_QUIT)return 0;TranslateMessage(&msg);DispatchMessageW(&msg);}
  POINT p;if(GetCursorPos(&p)&&(p.x!=last.x||p.y!=last.y)){last=p;printf("{\"type\":\"pointer\",\"x\":%ld,\"y\":%ld}\n",p.x,p.y);}
  for(int k=1;k<256;k++){BYTE down=(GetAsyncKeyState(k)&0x8000)!=0;if(down!=keys[k]){keys[k]=down;printf("{\"type\":\"async-key\",\"vk\":%d,\"down\":%s}\n",k,down?"true":"false");}}
  wchar_t text[4096];GetWindowTextW(edit,text,4096);if(wcscmp(text,previous)){wcscpy(previous,text);printf("{\"type\":\"text\",\"value\":\"");for(int i=0;text[i];i++){unsigned c=text[i];if(c=='"'||c=='\\')putchar('\\');if(c<32||c>126)printf("\\u%04x",c);else putchar(c);}puts("\"}");}
  for(DWORD i=0;i<4;i++){XINPUT_STATE state={0};DWORD result=XInputGetState(i,&state);if(result==ERROR_SUCCESS){if(!found[i]||memcmp(&old[i].Gamepad,&state.Gamepad,sizeof(state.Gamepad))){old[i]=state;found[i]=1;printf("{\"type\":\"xinput\",\"index\":%lu,\"buttons\":%u,\"lx\":%d,\"ly\":%d,\"rx\":%d,\"ry\":%d}\n",i,state.Gamepad.wButtons,state.Gamepad.sThumbLX,state.Gamepad.sThumbLY,state.Gamepad.sThumbRX,state.Gamepad.sThumbRY);}}else found[i]=0;}
  Sleep(10);
 }
}
