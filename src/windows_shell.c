// Native tray and app-window lifecycle. Uses only Windows system libraries.
#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <tlhelp32.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

static HWND tray_window, studio;
static HICON icon;
static NOTIFYICONDATAW tray;
static wchar_t **arguments;
static int argument_count;
static DWORD descendants[1024];
static unsigned descendant_count;
static UINT taskbar_created;
static ULONGLONG launching_until;
static int activate_pending;

// Fixed UI strings supplied by our parent. These never enter argv or the command dispatcher.
static wchar_t labels[10][512];
static const wchar_t *label(int index, const wchar_t *fallback) {
    return labels[index][0] ? labels[index] : fallback;
}
static void update_tip(void) {
    wchar_t text[600];
    swprintf(text, 600, L"Controller+ · %ls", label(9, L"Phone input is running"));
    lstrcpynW(tray.szTip, text, 128);
}
static void emit(const char *text) { puts(text); fflush(stdout); }
static void balloon(const wchar_t *text) {
    tray.uFlags = NIF_INFO; tray.dwInfoFlags = NIIF_INFO;
    lstrcpynW(tray.szInfoTitle, L"Controller+", 64);
    lstrcpynW(tray.szInfo, text, 256); Shell_NotifyIconW(NIM_MODIFY, &tray);
}
static void append(wchar_t *out, const wchar_t *value) {
    // CommandLineToArgvW quoting, including trailing backslashes. No shell.
    wcscat(out, L" \"");
    for (const wchar_t *p = value; *p;) {
        unsigned slashes = 0;
        while (*p == L'\\') { slashes++; p++; }
        unsigned count = (*p == L'"' || !*p) ? slashes * 2 : slashes;
        while (count--) wcscat(out, L"\\");
        if (*p == L'"') wcscat(out, L"\\");
        if (*p) { size_t n = wcslen(out); out[n] = *p++; out[n + 1] = 0; }
    }
    wcscat(out, L"\"");
}
static int known(DWORD pid) {
    for (unsigned i = 0; i < descendant_count; i++) if (descendants[i] == pid) return (int)i;
    return -1;
}
static int is_studio(HWND window) {
    DWORD pid = 0; GetWindowThreadProcessId(window, &pid);
    wchar_t title[512] = L""; GetWindowTextW(window, title, 512);
    return pid && known(pid) >= 0 && wcsstr(title, L"Controller+");
}
// Set again on every look: the browser puts the page's icon there when it has loaded. A window that
// does not answer must not hold up the tray.
static void set_icon(void) {
    SendMessageTimeoutW(studio, WM_SETICON, ICON_BIG, (LPARAM)icon, SMTO_ABORTIFHUNG, 200, NULL);
    SendMessageTimeoutW(studio, WM_SETICON, ICON_SMALL, (LPARAM)icon, SMTO_ABORTIFHUNG, 200, NULL);
}
static BOOL CALLBACK find_window(HWND window, LPARAM unused) {
    (void)unused;
    if (!is_studio(window)) return TRUE;
    studio = window; set_icon();
    return FALSE;
}
static void locate(void) {
    if (studio && is_studio(studio)) { set_icon(); return; }
    studio = NULL;
    if (!descendant_count) return;
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot != INVALID_HANDLE_VALUE) {
        static unsigned char running[1024];
        memset(running, 0, sizeof(running));
        for (int round = 0; round < 6; round++) {
            PROCESSENTRY32W entry = {.dwSize = sizeof(entry)};
            if (Process32FirstW(snapshot, &entry)) do {
                int i = known(entry.th32ProcessID);
                if (i < 0 && known(entry.th32ParentProcessID) >= 0 && descendant_count < 1024) {
                    i = (int)descendant_count; descendants[descendant_count++] = entry.th32ProcessID;
                }
                if (i >= 0) running[i] = 1;
            } while (Process32NextW(snapshot, &entry));
        }
        CloseHandle(snapshot);
        // While the browser starts, keep ended processes: Chromium's launcher may exit before its
        // window's process is found. Afterwards forget them. Windows gives their numbers to other
        // programs, and quitting must close no window but the studio.
        if (GetTickCount64() >= launching_until) {
            unsigned kept = 0;
            for (unsigned i = 0; i < descendant_count; i++) if (running[i]) descendants[kept++] = descendants[i];
            descendant_count = kept;
        }
    }
    EnumWindows(find_window, 0);
}
static void open_studio(void) {
    locate();
    if (studio) { ShowWindow(studio, SW_RESTORE); SetForegroundWindow(studio); emit("activated"); return; }
    if (GetTickCount64() < launching_until) { activate_pending = 1; return; }
    for (int i = 5; i < argument_count; i++) {
        wchar_t command[32768] = L"", app[4096];
        append(command, arguments[i]);
        swprintf(app, 4096, L"--app=%ls", arguments[1]); append(command, app);
        swprintf(app, 4096, L"--user-data-dir=%ls", arguments[2]); append(command, app);
        append(command, L"--window-size=1280,900"); append(command, L"--no-first-run");
        append(command, L"--no-default-browser-check"); append(command, L"--disable-background-mode");
        // CI uses headless Chrome only. Production always uses a visible app window.
        wchar_t ci[8], headless[8];
        if (GetEnvironmentVariableW(L"GITHUB_ACTIONS", ci, 8) && !wcscmp(ci,L"true") &&
            GetEnvironmentVariableW(L"CONTROLLER_PLUS_SHELL_HEADLESS", headless, 8)) {
            append(command, L"--headless=new"); append(command, L"--no-sandbox");
            append(command, L"--remote-debugging-port=49809");
        }
        STARTUPINFOW start = {.cb = sizeof(start)}; PROCESS_INFORMATION process;
        if (CreateProcessW(arguments[i], command, NULL, NULL, FALSE, 0, NULL, NULL, &start, &process)) {
            if (known(process.dwProcessId) < 0 && descendant_count < 1024) descendants[descendant_count++] = process.dwProcessId;
            launching_until = GetTickCount64() + 20000;
            CloseHandle(process.hThread); CloseHandle(process.hProcess); emit("opened"); return;
        }
    }
    wchar_t ci_only[8], fixture_only[32768];
    if (GetEnvironmentVariableW(L"GITHUB_ACTIONS", ci_only, 8) && !wcscmp(ci_only,L"true") &&
        GetEnvironmentVariableW(L"CONTROLLER_PLUS_SHELL_BROWSER", fixture_only, 32768)) {
        emit("browser-failed"); DestroyWindow(tray_window); return;
    }
    if ((INT_PTR)ShellExecuteW(NULL, L"open", arguments[1], NULL, NULL, SW_SHOWNORMAL) <= 32)
        balloon(label(0, L"The studio could not open. Install Microsoft Edge or Chrome, then choose Open Controller+ here."));
    else balloon(label(1, L"The studio opened in your browser. Controller+ keeps running here. Choose Quit to stop phone input."));
    emit("browser-fallback");
}
static void copy_report(void) {
    HANDLE file = CreateFileW(arguments[4], GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (file == INVALID_HANDLE_VALUE) return;
    DWORD size = GetFileSize(file, NULL), got;
    if (size > 2 * 1024 * 1024) { CloseHandle(file); return; }
    char *bytes = calloc(size + 1, 1); ReadFile(file, bytes, size, &got, NULL); CloseHandle(file);
    int length = MultiByteToWideChar(CP_UTF8, 0, bytes, got, NULL, 0);
    HGLOBAL memory = GlobalAlloc(GMEM_MOVEABLE, (length + 1) * sizeof(wchar_t));
    if (memory) {
        wchar_t *value = GlobalLock(memory);
        MultiByteToWideChar(CP_UTF8, 0, bytes, got, value, length); value[length] = 0; GlobalUnlock(memory);
        if (OpenClipboard(tray_window)) { EmptyClipboard(); if (SetClipboardData(CF_UNICODETEXT, memory)) memory = NULL; CloseClipboard(); }
        if (memory) GlobalFree(memory); else balloon(label(2, L"Report copied. Paste it into an email to hello@controller.plus."));
    }
    free(bytes); emit("copied");
}
static void menu(void) {
    HMENU m = CreatePopupMenu(); POINT point; GetCursorPos(&point);
    AppendMenuW(m, MF_STRING, 1, label(3, L"Open Controller+"));
    AppendMenuW(m, MF_STRING, 2, label(4, L"Install Xbox controller driver"));
    AppendMenuW(m, MF_STRING, 3, label(5, L"Check controller"));
    AppendMenuW(m, MF_STRING, 4, label(6, L"Copy a report"));
    AppendMenuW(m, MF_SEPARATOR, 0, NULL); AppendMenuW(m, MF_STRING, 5, label(7, L"Quit Controller+"));
    SetForegroundWindow(tray_window);
    int chosen = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON, point.x, point.y, 0, tray_window, NULL);
    DestroyMenu(m);
    if (chosen == 1) open_studio();
    else if (chosen == 2) emit("install");
    else if (chosen == 3) emit("check");
    else if (chosen == 4) emit("report");
    else if (chosen == 5) { emit("quit"); DestroyWindow(tray_window); }
}
static LRESULT CALLBACK procedure(HWND window, UINT message, WPARAM w, LPARAM l) {
    if (message == taskbar_created) { tray.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP; Shell_NotifyIconW(NIM_ADD, &tray); }
    if (message == WM_APP + 1) {
        if (l == WM_LBUTTONDBLCLK) open_studio();
        if (l == WM_RBUTTONUP || l == WM_CONTEXTMENU) menu();
    } else if (message == WM_TIMER) {
        static int seen = 0;
        locate(); if (studio && !seen) { launching_until = 0; emit("window-ready"); seen = 1; }
        if (studio && activate_pending) { activate_pending = 0; ShowWindow(studio, SW_RESTORE); SetForegroundWindow(studio); emit("activated"); }
        if (!studio) seen = 0;
    } else if (message == WM_DESTROY) { locate(); if (studio) PostMessageW(studio, WM_CLOSE, 0, 0); Shell_NotifyIconW(NIM_DELETE, &tray); PostQuitMessage(0); }
    return DefWindowProcW(window, message, w, l);
}
int wmain(int argc, wchar_t **argv) {
    if (argc == 2 && !wcscmp(argv[1], L"--ui-languages")) {
        // Ordered BCP 47 language names only. This path creates no window or tray.
        WCHAR names[4096] = {0};
        ULONG count = 0, length = 4096;
        if (!GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &count, names, &length)) return 1;
        for (const WCHAR *p = names; *p && count; p += wcslen(p) + 1, --count) {
            if (wcslen(p) < 97 && wcsspn(p, L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-") == wcslen(p))
                printf("%ls\n", p);
        }
        return 0;
    }
    if (argc == 3 && !wcscmp(argv[1], L"--allow-foreground"))
        return AllowSetForegroundWindow(wcstoul(argv[2], NULL, 10)) ? 0 : 1;
    if (argc < 5) return 2;
    arguments = argv; argument_count = argc; setvbuf(stdout, NULL, _IONBF, 0);
    icon = LoadImageW(NULL, argv[3], IMAGE_ICON, 0, 0, LR_LOADFROMFILE | LR_DEFAULTSIZE);
    WNDCLASSW cls = {.lpfnWndProc = procedure, .hInstance = GetModuleHandleW(NULL), .lpszClassName = L"ControllerPlusTray", .hIcon = icon};
    RegisterClassW(&cls); taskbar_created = RegisterWindowMessageW(L"TaskbarCreated");
    tray_window = CreateWindowW(cls.lpszClassName, L"Controller+", WS_OVERLAPPED, 0, 0, 0, 0, NULL, NULL, cls.hInstance, NULL);
    if (!tray_window) return 3;
    tray.cbSize = sizeof(tray); tray.hWnd = tray_window; tray.uID = 1;
    tray.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP; tray.uCallbackMessage = WM_APP + 1; tray.hIcon = icon;
    for (int i = 0; i < 10; i++) {
        wchar_t key[48]; swprintf(key, 48, L"CONTROLLER_PLUS_TRAY_%d", i);
        DWORD size = GetEnvironmentVariableW(key, labels[i], 512);
        if (!size || size >= 512) labels[i][0] = 0;
    }
    update_tip();
    if (!Shell_NotifyIconW(NIM_ADD, &tray)) return 4;
    SetTimer(tray_window, 1, 500, NULL); emit("tray-ready"); open_studio();
    balloon(label(8, L"Phone input keeps running when you close the studio. Right-click this icon to open it or quit."));
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE); char line[8192]; size_t used = 0;
    for (;;) {
        MSG message;
        while (PeekMessageW(&message, NULL, 0, 0, PM_REMOVE)) {
            if (message.message == WM_QUIT) return 0;
            TranslateMessage(&message); DispatchMessageW(&message);
        }
        DWORD available = 0;
        if (!PeekNamedPipe(input, NULL, 0, NULL, &available, NULL)) { DestroyWindow(tray_window); continue; }
        while (available--) {
            char c; DWORD got; if (!ReadFile(input, &c, 1, &got, NULL) || !got) break;
            if (c == '\n') {
                line[used] = 0;
                if (!strcmp(line, "activate")) open_studio();
                else if (!strcmp(line, "quit")) { emit("quit"); DestroyWindow(tray_window); }
                else if (!strcmp(line, "copy")) copy_report();
                else if (!strcmp(line, "report")) emit("report");
                else if (!strncmp(line, "label ", 6) && line[6] >= '0' && line[6] <= '9' && line[7] == ' ') {
                    int slot = line[6] - '0';
                    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, line + 8, -1, labels[slot], 512)) labels[slot][0] = 0;
                    if (slot == 9) { update_tip(); tray.uFlags = NIF_TIP; Shell_NotifyIconW(NIM_MODIFY, &tray); }
                }
                else if (!strncmp(line, "message ", 8)) { wchar_t text[2048]; MultiByteToWideChar(CP_UTF8, 0, line + 8, -1, text, 2048); balloon(text); }
                used = 0;
            } else if (used < sizeof(line) - 1) line[used++] = c;
        }
        Sleep(20);
    }
}
