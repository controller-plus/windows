// Disposable Windows runner fixture. No keyboard/mouse input or browser automation.
#ifndef UNICODE
#define UNICODE
#endif
#include <windows.h>
#include <stdio.h>
#include <wchar.h>
static DWORD wanted; static int close_windows, minimize_windows, first = 1;
static BOOL CALLBACK inspect(HWND window, LPARAM unused) {
    (void)unused; DWORD pid; GetWindowThreadProcessId(window,&pid);
    if(pid != wanted) return TRUE;
    wchar_t title[256]; GetWindowTextW(window,title,256);
    if(!wcsstr(title,L"Controller+")) return TRUE;
    if(close_windows) PostMessageW(window,WM_CLOSE,0,0);
    else if(minimize_windows) {
        // Supply the activation permission an Explorer click gives a real launch.
        // Only this disposable test fixture posts this input, never the app shell.
        INPUT taps[2]={0};taps[0].type=taps[1].type=INPUT_KEYBOARD;taps[0].ki.wVk=taps[1].ki.wVk=VK_MENU;taps[1].ki.dwFlags=KEYEVENTF_KEYUP;SendInput(2,taps,sizeof(INPUT));
        SetForegroundWindow(window);AllowSetForegroundWindow(ASFW_ANY);ShowWindow(window,SW_MINIMIZE);
    }
    else { printf("%s{\"pid\":%lu,\"title\":\"Controller+\",\"visible\":%s,\"icon\":%s,\"minimized\":%s,\"foreground\":%s}",first?"":",",(unsigned long)pid,IsWindowVisible(window)?"true":"false",SendMessageW(window,WM_GETICON,ICON_BIG,0)?"true":"false",IsIconic(window)?"true":"false",GetForegroundWindow()==window?"true":"false");first=0; }
    return TRUE;
}
static LRESULT CALLBACK procedure(HWND w,UINT m,WPARAM a,LPARAM b){if(m==WM_DESTROY)PostQuitMessage(0);return DefWindowProcW(w,m,a,b);}
int wmain(int argc,wchar_t **argv) {
    if(argc==2&&!wcscmp(argv[1],L"--clipboard")){
        if(!OpenClipboard(NULL))return 5;
        HANDLE data=GetClipboardData(CF_UNICODETEXT);const wchar_t *text=data?GlobalLock(data):NULL;
        if(text){int n=WideCharToMultiByte(CP_UTF8,0,text,-1,NULL,0,NULL,NULL);char *out=malloc(n);WideCharToMultiByte(CP_UTF8,0,text,-1,out,n,NULL,NULL);fwrite(out,1,n-1,stdout);free(out);GlobalUnlock(data);}CloseClipboard();return text?0:6;
    }
    if(argc==3 && (!wcscmp(argv[1],L"--inspect")||!wcscmp(argv[1],L"--close")||!wcscmp(argv[1],L"--minimize"))){wanted=wcstoul(argv[2],NULL,10);close_windows=!wcscmp(argv[1],L"--close");minimize_windows=!wcscmp(argv[1],L"--minimize");printf("[");EnumWindows(inspect,0);puts("]");return 0;}
    int app=0,profile=0,size=0;
    for(int i=1;i<argc;i++){if(!wcsncmp(argv[i],L"--app=http://",13))app=1;if(!wcsncmp(argv[i],L"--user-data-dir=",16))profile=1;if(!wcscmp(argv[i],L"--window-size=1280,900"))size=1;}
    if(!app||!profile||!size)return 3;
    WNDCLASSW cls={.lpfnWndProc=procedure,.hInstance=GetModuleHandleW(NULL),.lpszClassName=L"ControllerPlusWindowFixture"};RegisterClassW(&cls);
    HWND window=CreateWindowW(cls.lpszClassName,L"Controller+",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,1280,900,NULL,NULL,cls.hInstance,NULL);ShowWindow(window,SW_SHOW);
    MSG m;while(GetMessageW(&m,NULL,0,0)>0){TranslateMessage(&m);DispatchMessageW(&m);}return 0;
}
