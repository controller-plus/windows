#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#include "xusb_protocol.h"
#include <fcntl.h>
#include <initguid.h>
#include <io.h>
#include <math.h>
#include <setupapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>
#include <windows.h>
#include <mmdeviceapi.h>
#include <endpointvolume.h>
#include <shellapi.h>
#include <xinput.h>

#ifndef CREATE_WAITABLE_TIMER_HIGH_RESOLUTION
#define CREATE_WAITABLE_TIMER_HIGH_RESOLUTION 2
#endif
static ULONGLONG updated[8], system_updated;
static int system_enabled;
/* The high bit gives keypad Enter an independent physical hold slot. */
#define VK_PAD_ENTER (0x100 | VK_RETURN)
static BYTE held[512], mouse[3];

/* vJoy's public C API is MIT-licensed. No vJoy driver or DLL is bundled. */
static HMODULE vjoy_library;
static BOOL (*vj_enabled)(void), (*vj_acquire)(UINT), (*vj_set_axis)(LONG, UINT, UINT),
    (*vj_set_button)(BOOL, UINT, UCHAR), (*vj_set_pov)(DWORD, UINT, UCHAR),
    (*vj_axis_exists)(UINT, UINT), (*vj_axis_min)(UINT, UINT, LONG *),
    (*vj_axis_max)(UINT, UINT, LONG *);
static VOID (*vj_release)(UINT);
static int (*vj_buttons)(UINT), (*vj_povs)(UINT);
static int vjoy_ready, vjoy_owned[8];
static LONG vjoy_previous_axes[8][6];
static int vjoy_previous_buttons[8][10];
static DWORD vjoy_previous_hat[8];
static const UINT vjoy_axes[6] = {0x30, 0x31, 0x33, 0x34, 0x32, 0x35};
static int vjoy_load(const wchar_t *explicit_path) {
    wchar_t file[MAX_PATH];
    if (explicit_path) {
        if (wcslen(explicit_path) < 3 || wcslen(explicit_path) >= MAX_PATH ||
            explicit_path[1] != L':')
            return 0;
        wcscpy(file, explicit_path);
    } else {
        DWORD size = GetEnvironmentVariableW(L"ProgramFiles", file, MAX_PATH);
        if (!size || size > MAX_PATH - 48)
            return 0;
        wcscat(file, L"\\vJoy\\x64\\vJoyInterface.dll");
    }
    vjoy_library =
        LoadLibraryExW(file, NULL, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!vjoy_library)
        return 0;
#define VJOY_LOAD(variable, name)                                                                  \
    do {                                                                                           \
        *(FARPROC *)&variable = GetProcAddress(vjoy_library, name);                                \
        if (!variable)                                                                             \
            return 0;                                                                              \
    } while (0)
    VJOY_LOAD(vj_enabled, "vJoyEnabled");
    VJOY_LOAD(vj_acquire, "AcquireVJD");
    VJOY_LOAD(vj_release, "RelinquishVJD");
    VJOY_LOAD(vj_set_axis, "SetAxis");
    VJOY_LOAD(vj_set_button, "SetBtn");
    VJOY_LOAD(vj_set_pov, "SetContPov");
    VJOY_LOAD(vj_axis_exists, "GetVJDAxisExist");
    VJOY_LOAD(vj_axis_min, "GetVJDAxisMin");
    VJOY_LOAD(vj_axis_max, "GetVJDAxisMax");
    VJOY_LOAD(vj_buttons, "GetVJDButtonNumber");
    VJOY_LOAD(vj_povs, "GetVJDContPovNumber");
    return vj_enabled() ? 1 : 0;
}
static void vjoy_update(int player, const double *a, const double *b) {
    UINT id = (UINT)player + 1;
    if (!vjoy_owned[player]) {
        if (vj_buttons(id) < 10 || vj_povs(id) < 1) {
            puts("{\"type\":\"error\",\"code\":\"vjoy_configuration_required\",\"message\":"
                 "\"Configure this vJoy device with 10 buttons, X/Y/Rx/Ry/Z/Rz axes and a "
                 "continuous POV.\"}");
            return;
        }
        for (int i = 0; i < 6; i++)
            if (!vj_axis_exists(id, vjoy_axes[i])) {
                puts("{\"type\":\"error\",\"code\":\"vjoy_configuration_required\"}");
                return;
            }
        if (!vj_acquire(id)) {
            puts("{\"type\":\"error\",\"code\":\"vjoy_busy\",\"message\":\"The vJoy device is in "
                 "use by another feeder.\"}");
            return;
        }
        vjoy_owned[player] = 1;
        for (int i = 0; i < 6; i++)
            vjoy_previous_axes[player][i] = -1;
        for (int i = 0; i < 10; i++)
            vjoy_previous_buttons[player][i] = -1;
        vjoy_previous_hat[player] = 0xfffffffe;
        printf("{\"type\":\"device\",\"player\":%d,\"created\":true,\"backend\":\"vJoy "
               "DirectInput\"}\n",
               player);
    }
    double values[6] = {(a[0] + 1) / 2, (a[1] + 1) / 2, (a[2] + 1) / 2, (a[3] + 1) / 2, b[6], b[7]};
    for (int i = 0; i < 6; i++) {
        LONG minimum = 0, maximum = 32768;
        vj_axis_min(id, vjoy_axes[i], &minimum);
        vj_axis_max(id, vjoy_axes[i], &maximum);
        LONG value = minimum + (LONG)(values[i] * (maximum - minimum));
        if (value != vjoy_previous_axes[player][i]) {
            vj_set_axis(value, id, vjoy_axes[i]);
            vjoy_previous_axes[player][i] = value;
        }
    }
    const int map[10] = {0, 1, 2, 3, 4, 5, 8, 9, 10, 11};
    for (int i = 0; i < 10; i++) {
        int down = b[map[i]] > .5;
        if (down != vjoy_previous_buttons[player][i]) {
            vj_set_button(down, id, (UCHAR)(i + 1));
            vjoy_previous_buttons[player][i] = down;
        }
    }
    int dx = (b[15] > .5) - (b[14] > .5), dy = (b[13] > .5) - (b[12] > .5);
    DWORD hat = 0xffffffff;
    if (dx || dy) {
        double angle = atan2((double)dx, (double)-dy);
        if (angle < 0)
            angle += 6.283185307179586;
        hat = (DWORD)(angle * 18000 / 3.141592653589793);
    }
    if (hat != vjoy_previous_hat[player]) {
        vj_set_pov(hat, id, 1);
        vjoy_previous_hat[player] = hat;
    }
}
static const char *value(const char *json, const char *key) {
    char term[80];
    snprintf(term, sizeof(term), "\"%s\"", key);
    const char *scan = json, *match;
    while ((match = strstr(scan, term))) {
        const char *before = match;
        while (before > json && (before[-1] == ' ' || before[-1] == '\t' || before[-1] == '\r' ||
                                 before[-1] == '\n'))
            before--;
        const char *p = match + strlen(term);
        while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n')
            p++;
        if (before > json && (before[-1] == '{' || before[-1] == ',') && *p == ':') {
            p++;
            while (*p == ' ' || *p == '\t')
                p++;
            return p;
        }
        scan = match + 1;
    }
    return NULL;
}
static int string_value(const char *j, const char *k, char *out, size_t n) {
    const char *p = value(j, k);
    if (!p || *p++ != '"')
        return 0;
    size_t i = 0;
    while (*p && *p != '"' && i + 1 < n) {
        if (*p == '\\') {
            p++;
            if (*p == 'n')
                out[i++] = '\n';
            else if (*p == 't')
                out[i++] = '\t';
            else if (*p == '"' || *p == '\\')
                out[i++] = *p;
            else
                return 0;
            p++;
        } else
            out[i++] = *p++;
    }
    out[i] = 0;
    return *p == '"';
}
#include "deck_protocol.h"

static double number(const char *j, const char *k, double fallback) {
    const char *p = value(j, k);
    if (!p)
        return fallback;
    char *end;
    double v = strtod(p, &end);
    return end == p || !isfinite(v) ? fallback : v;
}
static int json_boolean(const char *j, const char *k) {
    const char *p = value(j, k);
    return p && strncmp(p, "true", 4) == 0;
}
static int array(const char *j, const char *k, double *out, int count) {
    const char *p = value(j, k);
    if (!p || *p++ != '[')
        return 0;
    for (int i = 0; i < count; i++) {
        char *end;
        out[i] = strtod(p, &end);
        if (end == p || !isfinite(out[i]))
            return 0;
        p = end;
        while (*p == ' ')
            p++;
        if (i < count - 1) {
            if (*p++ != ',')
                return 0;
        } else if (*p != ']')
            return 0;
    }
    return 1;
}
static double bound(double v, double a, double b) { return v < a ? a : v > b ? b : v; }
static void key_event(WORD key, int down) {
    WORD vk = key & 0xff;
    INPUT in = {0};
    in.type = INPUT_KEYBOARD;
    in.ki.wVk = vk;
    in.ki.wScan = (WORD)MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
    in.ki.dwFlags = down ? 0 : KEYEVENTF_KEYUP;
    if (key == VK_PAD_ENTER || vk == VK_LWIN || vk == VK_RWIN || vk == VK_RCONTROL || vk == VK_RMENU ||
        vk == VK_LEFT || vk == VK_RIGHT || vk == VK_UP || vk == VK_DOWN || vk == VK_DELETE ||
        vk == VK_HOME || vk == VK_END || vk == VK_PRIOR || vk == VK_NEXT || vk == VK_DIVIDE || vk == VK_NUMLOCK)
        in.ki.dwFlags |= KEYEVENTF_EXTENDEDKEY;
    if (SendInput(1, &in, sizeof(in)) != 1)
        printf("{\"type\":\"error\",\"code\":\"send_input_failed\",\"win32Error\":%lu}\n", (unsigned long)GetLastError());
    held[key] = down;
}
static void mouse_event_local(DWORD flags, LONG dx, LONG dy, DWORD data) {
    INPUT in = {0};
    in.type = INPUT_MOUSE;
    in.mi.dwFlags = flags;
    in.mi.dx = dx;
    in.mi.dy = dy;
    in.mi.mouseData = data;
    SendInput(1, &in, sizeof(in));
}
static void release_system(const char *reason) {
    for (int i = 0; i < 512; i++)
        if (held[i])
            key_event(i, 0);
    if (mouse[0])
        mouse_event_local(MOUSEEVENTF_LEFTUP, 0, 0, 0);
    if (mouse[1])
        mouse_event_local(MOUSEEVENTF_RIGHTUP, 0, 0, 0);
    if (mouse[2])
        mouse_event_local(MOUSEEVENTF_MIDDLEUP, 0, 0, 0);
    mouse[0] = mouse[1] = mouse[2] = 0;
    printf("{\"type\":\"system-reset\",\"enabled\":%s,\"reason\":\"%s\"}\n",
           system_enabled ? "true" : "false", reason);
    fflush(stdout);
}
static const struct { const char *n; WORD k; } key_codes[] = {
        {"Delete", VK_DELETE},
        {"Home", VK_HOME},
        {"End", VK_END},
        {"PageUp", VK_PRIOR},
        {"PageDown", VK_NEXT},
        {"MetaLeft", VK_LWIN},
        {"MetaRight", VK_RWIN},
        {"Backslash", VK_OEM_5},
        {"CapsLock", VK_CAPITAL},
        {"Numpad0", VK_NUMPAD0},
        {"Numpad1", VK_NUMPAD1},
        {"Numpad2", VK_NUMPAD2},
        {"Numpad3", VK_NUMPAD3},
        {"Numpad4", VK_NUMPAD4},
        {"Numpad5", VK_NUMPAD5},
        {"Numpad6", VK_NUMPAD6},
        {"Numpad7", VK_NUMPAD7},
        {"Numpad8", VK_NUMPAD8},
        {"Numpad9", VK_NUMPAD9},
        {"NumpadDecimal", VK_DECIMAL},
        {"NumpadMultiply", VK_MULTIPLY},
        {"NumpadAdd", VK_ADD},
        {"NumpadSubtract", VK_SUBTRACT},
        {"NumpadDivide", VK_DIVIDE},
        {"NumpadEnter", VK_PAD_ENTER},
        {"NumLock", VK_NUMLOCK},
        {"Space", VK_SPACE},
        {"Enter", VK_RETURN},
        {"Escape", VK_ESCAPE},
        {"Tab", VK_TAB},
        {"Backspace", VK_BACK},
        {"ArrowLeft", VK_LEFT},
        {"ArrowRight", VK_RIGHT},
        {"ArrowUp", VK_UP},
        {"ArrowDown", VK_DOWN},
        {"ShiftLeft", VK_LSHIFT},
        {"ShiftRight", VK_RSHIFT},
        {"ControlLeft", VK_LCONTROL},
        {"ControlRight", VK_RCONTROL},
        {"AltLeft", VK_LMENU},
        {"AltRight", VK_RMENU},
        {"Minus", VK_OEM_MINUS},
        {"Equal", VK_OEM_PLUS},
        {"BracketLeft", VK_OEM_4},
        {"BracketRight", VK_OEM_6},
        {"Semicolon", VK_OEM_1},
        {"Quote", VK_OEM_7},
        {"Comma", VK_OEM_COMMA},
        {"Period", VK_OEM_PERIOD},
        {"Slash", VK_OEM_2},
        {"Backquote", VK_OEM_3},
        {"MediaPlayPause", VK_MEDIA_PLAY_PAUSE},
        {"MediaNext", VK_MEDIA_NEXT_TRACK},
        {"MediaPrevious", VK_MEDIA_PREV_TRACK},
        {"VolumeUp", VK_VOLUME_UP},
        {"VolumeDown", VK_VOLUME_DOWN},
        {"VolumeMute", VK_VOLUME_MUTE},
        {"KeyA", 'A'},
        {"KeyB", 'B'},
        {"KeyC", 'C'},
        {"KeyD", 'D'},
        {"KeyE", 'E'},
        {"KeyF", 'F'},
        {"KeyG", 'G'},
        {"KeyH", 'H'},
        {"KeyI", 'I'},
        {"KeyJ", 'J'},
        {"KeyK", 'K'},
        {"KeyL", 'L'},
        {"KeyM", 'M'},
        {"KeyN", 'N'},
        {"KeyO", 'O'},
        {"KeyP", 'P'},
        {"KeyQ", 'Q'},
        {"KeyR", 'R'},
        {"KeyS", 'S'},
        {"KeyT", 'T'},
        {"KeyU", 'U'},
        {"KeyV", 'V'},
        {"KeyW", 'W'},
        {"KeyX", 'X'},
        {"KeyY", 'Y'},
        {"KeyZ", 'Z'},
        {"Digit0", '0'},
        {"Digit1", '1'},
        {"Digit2", '2'},
        {"Digit3", '3'},
        {"Digit4", '4'},
        {"Digit5", '5'},
        {"Digit6", '6'},
        {"Digit7", '7'},
        {"Digit8", '8'},
        {"Digit9", '9'},
        {"F1", VK_F1},
        {"F2", VK_F2},
        {"F3", VK_F3},
        {"F4", VK_F4},
        {"F5", VK_F5},
        {"F6", VK_F6},
        {"F7", VK_F7},
        {"F8", VK_F8},
        {"F9", VK_F9},
        {"F10", VK_F10},
        {"F11", VK_F11},
        {"F12", VK_F12},
        {"F13", VK_F13},
        {"F14", VK_F14},
        {"F15", VK_F15},
        {"F16", VK_F16},
        {"F17", VK_F17},
        {"F18", VK_F18},
        {"F19", VK_F19},
        {"F20", VK_F20},
        {"F21", VK_F21},
        {"F22", VK_F22},
        {"F23", VK_F23},
        {"F24", VK_F24},
        {"Shift", VK_LSHIFT},
        {"Control", VK_LCONTROL},
        {"Alt", VK_LMENU},
    };
static WORD key_code(const char *s) {
    for (unsigned i = 0; i < sizeof(key_codes) / sizeof(key_codes[0]); i++)
        if (!strcmp(s, key_codes[i].n)) return key_codes[i].k;
    return 0;
}
/* Direct bus access follows ViGEmClient b66d02d57e32cc8595369c53418b843e958649b4
 * and ViGEmBus v1.22.0 (d986e1d93708ec9b11049542fa6027272cce716c).
 * Every request owns its OVERLAPPED, event and buffer until it completes or is
 * cancelled and drained. Device startup and notifications never block stdin.
 */
typedef struct {
    OVERLAPPED overlapped;
    int active, pending;
    DWORD error, bytes;
    ULONGLONG started;
} BusRequest;

typedef enum { PAD_UNUSED, PAD_PLUGIN, PAD_WAIT, PAD_IDLE, PAD_REPORT } PadPhase;
typedef struct {
    ULONG serial;
    PadPhase phase;
    BusRequest request, notification;
    union {
        VIGEM_PLUGIN_TARGET plugin;
        VIGEM_WAIT_DEVICE_READY wait;
        XUSB_SUBMIT_REPORT submit;
    } buffer;
    XUSB_REQUEST_NOTIFICATION feedback;
    XUSB_REPORT desired;
    int dirty, ready;
    BYTE low, high;
    int rumble_error_reported;
    ULONGLONG notification_retry, retry_after;
} XboxPad;

static HANDLE bus = INVALID_HANDLE_VALUE;
static const char *bus_status = "missing";
static XboxPad pads[8];

static void report_error(int player, const char *code, DWORD error) {
    printf("{\"type\":\"error\",\"player\":%d,\"code\":\"%s\",\"win32Error\":%lu}\n", player, code,
           (unsigned long)error);
}

static int request_init(BusRequest *request) {
    memset(request, 0, sizeof(*request));
    request->overlapped.hEvent = CreateEventW(NULL, TRUE, FALSE, NULL);
    return request->overlapped.hEvent != NULL;
}

static void request_start(BusRequest *request, DWORD ioctl, void *in, DWORD in_size, void *out,
                          DWORD out_size) {
    HANDLE event = request->overlapped.hEvent;
    memset(&request->overlapped, 0, sizeof(request->overlapped));
    request->overlapped.hEvent = event;
    ResetEvent(event);
    request->active = 1;
    request->started = GetTickCount64();
    request->bytes = 0;
    BOOL ok = DeviceIoControl(bus, ioctl, in, in_size, out, out_size, &request->bytes,
                              &request->overlapped);
    request->error = ok ? ERROR_SUCCESS : GetLastError();
    request->pending = request->error == ERROR_IO_PENDING;
}

static void request_cancel(BusRequest *request) {
    if (request->active && request->pending) {
        CancelIoEx(bus, &request->overlapped);
        /* Cancellation is asynchronous: wait for it, but never forever, or stdin and the release
         * watchdog would stop. A driver that does not finish a cancel in 2 s leaves its event open
         * (leaked on purpose) so the late completion cannot signal a recycled request. */
        if (WaitForSingleObject(request->overlapped.hEvent, 2000) == WAIT_OBJECT_0)
            GetOverlappedResult(bus, &request->overlapped, &request->bytes, FALSE);
        else
            request->overlapped.hEvent = NULL;
    }
    request->pending = request->active = 0;
}

static void request_close(BusRequest *request) {
    request_cancel(request);
    if (request->overlapped.hEvent)
        CloseHandle(request->overlapped.hEvent);
    memset(request, 0, sizeof(*request));
}

static int request_done(BusRequest *request, DWORD timeout_ms) {
    if (!request->active)
        return 0;
    if (request->pending) {
        BOOL ok = GetOverlappedResult(bus, &request->overlapped, &request->bytes, FALSE);
        DWORD error = ok ? ERROR_SUCCESS : GetLastError();
        if (error == ERROR_IO_INCOMPLETE) {
            if (!timeout_ms || GetTickCount64() - request->started < timeout_ms)
                return 0;
            request_cancel(request);
            request->error = ERROR_TIMEOUT;
            return 1;
        }
        request->error = error;
    }
    request->pending = request->active = 0;
    return 1;
}

/* Only short control operations (version, final neutral report and unplug).
 * Normal reports, plug-in, ready waits and rumble all use the polling loop. */
static DWORD bus_control(DWORD ioctl, void *buffer, DWORD size) {
    BusRequest request;
    if (!request_init(&request))
        return GetLastError();
    request_start(&request, ioctl, buffer, size, NULL, 0);
    if (request.pending)
        WaitForSingleObject(request.overlapped.hEvent, 1000);
    request_done(&request, 1000);
    DWORD error = request.error;
    request_close(&request);
    return error;
}

static int bus_connect(void) {
    if (bus != INVALID_HANDLE_VALUE)
        return 1;
    bus_status = "missing";
    HDEVINFO devices = SetupDiGetClassDevsW(&GUID_DEVINTERFACE_BUSENUM_VIGEM, NULL, NULL,
                                            DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
    if (devices == INVALID_HANDLE_VALUE) {
        bus_status = "unavailable";
        return 0;
    }
    SP_DEVICE_INTERFACE_DATA data = {0};
    data.cbSize = sizeof(data);
    for (DWORD index = 0;; index++) {
        if (!SetupDiEnumDeviceInterfaces(devices, NULL, &GUID_DEVINTERFACE_BUSENUM_VIGEM, index,
                                         &data)) {
            if (GetLastError() != ERROR_NO_MORE_ITEMS)
                bus_status = "unavailable";
            break;
        }
        bus_status = "unavailable";
        DWORD size = 0;
        SetupDiGetDeviceInterfaceDetailW(devices, &data, NULL, 0, &size, NULL);
        if (size < sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W))
            continue;
        PSP_DEVICE_INTERFACE_DETAIL_DATA_W detail = malloc(size);
        if (!detail)
            break;
        detail->cbSize = sizeof(*detail);
        if (SetupDiGetDeviceInterfaceDetailW(devices, &data, detail, size, NULL, NULL)) {
            bus = CreateFileW(detail->DevicePath, GENERIC_READ | GENERIC_WRITE,
                              FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING,
                              FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OVERLAPPED, NULL);
        }
        free(detail);
        if (bus == INVALID_HANDLE_VALUE)
            continue;
        VIGEM_CHECK_VERSION version;
        VIGEM_CHECK_VERSION_INIT(&version, VIGEM_COMMON_VERSION);
        DWORD error = bus_control(IOCTL_VIGEM_CHECK_VERSION, &version, sizeof(version));
        if (error == ERROR_SUCCESS) {
            bus_status = "ready";
            break;
        }
        bus_status = error == ERROR_NOT_SUPPORTED ? "incompatible" : "unavailable";
        CloseHandle(bus);
        bus = INVALID_HANDLE_VALUE;
    }
    SetupDiDestroyDeviceInfoList(devices);
    return bus != INVALID_HANDLE_VALUE;
}

static void emit_rumble(int player, BYTE low, BYTE high) {
    pads[player].low = low;
    pads[player].high = high;
    printf("{\"type\":\"rumble\",\"player\":%d,\"low\":%.6f,\"high\":%.6f}\n", player, low / 255.0,
           high / 255.0);
}

static void xbox_remove(int player) {
    XboxPad *pad = &pads[player];
    if (!pad->serial)
        return;
    request_close(&pad->notification);
    request_close(&pad->request);
    if (pad->ready) {
        XUSB_SUBMIT_REPORT zero;
        XUSB_SUBMIT_REPORT_INIT(&zero, pad->serial);
        bus_control(IOCTL_XUSB_SUBMIT_REPORT, &zero, sizeof(zero));
    }
    VIGEM_UNPLUG_TARGET unplug;
    VIGEM_UNPLUG_TARGET_INIT(&unplug, pad->serial);
    DWORD error = bus_control(IOCTL_VIGEM_UNPLUG_TARGET, &unplug, sizeof(unplug));
    if (error != ERROR_SUCCESS)
        report_error(player, "gamepad_remove_failed", error);
    /* busenum.cpp checks the file/session owner even when startup was cancelled.
     * Closing the bus handle on exit also removes all targets for this session. */
    emit_rumble(player, 0, 0);
    memset(pad, 0, sizeof(*pad));
    updated[player] = 0;
    printf("{\"type\":\"device\",\"player\":%d,\"created\":false}\n", player);
}

static int serial_in_use(int player, ULONG serial) {
    for (int i = 0; i < 8; i++)
        if (i != player && pads[i].serial == serial)
            return 1;
    return 0;
}

static int xbox_plugin(int player, ULONG serial) {
    XboxPad *pad = &pads[player];
    while (serial <= VIGEM_SERIAL_MAX && serial_in_use(player, serial))
        serial++;
    if (serial > VIGEM_SERIAL_MAX)
        return 0;
    pad->serial = serial;
    pad->phase = PAD_PLUGIN;
    VIGEM_PLUGIN_TARGET_INIT(&pad->buffer.plugin, serial, Xbox360Wired);
    pad->buffer.plugin.VendorId = XUSB_VENDOR_ID;
    pad->buffer.plugin.ProductId = XUSB_PRODUCT_ID;
    request_start(&pad->request, IOCTL_VIGEM_PLUGIN_TARGET, &pad->buffer.plugin,
                  sizeof(pad->buffer.plugin), NULL, 0);
    return 1;
}

static void xbox_update(int player, const double axes[4], const double buttons[16]) {
    XboxPad *pad = &pads[player];
    if (GetTickCount64() < pad->retry_after)
        return;
    pad->desired = xusb_pack(axes, buttons);
    pad->dirty = 1;
    if (pad->phase != PAD_UNUSED)
        return;
    if (!request_init(&pad->request) || !request_init(&pad->notification)) {
        DWORD error = GetLastError();
        request_close(&pad->request);
        request_close(&pad->notification);
        pad->retry_after = GetTickCount64() + 5000;
        report_error(player, "gamepad_create_failed", error);
        return;
    }
    xbox_plugin(player, 1);
}

static void notification_start(XboxPad *pad) {
    XUSB_REQUEST_NOTIFICATION_INIT(&pad->feedback, pad->serial);
    request_start(&pad->notification, IOCTL_XUSB_REQUEST_NOTIFICATION, &pad->feedback,
                  sizeof(pad->feedback), &pad->feedback, sizeof(pad->feedback));
}

static void xbox_fail(int player, const char *code, DWORD error) {
    xbox_remove(player);
    pads[player].retry_after = GetTickCount64() + 5000;
    report_error(player, code, error);
}

static void xbox_poll(int player) {
    XboxPad *pad = &pads[player];
    /* Bound immediate completions (including occupied serials) so stdin and the
     * release watchdog keep running, even with a busy bus or notification queue. */
    for (int budget = 0; pad->serial && budget < 16; budget++) {
        if (pad->phase == PAD_IDLE) {
            if (!pad->dirty)
                break;
            XUSB_SUBMIT_REPORT_INIT(&pad->buffer.submit, pad->serial);
            pad->buffer.submit.Report = pad->desired;
            pad->dirty = 0;
            pad->phase = PAD_REPORT;
            request_start(&pad->request, IOCTL_XUSB_SUBMIT_REPORT, &pad->buffer.submit,
                          sizeof(pad->buffer.submit), NULL, 0);
        }
        if (!request_done(&pad->request, pad->phase == PAD_REPORT ? 1000 : 10000))
            break;
        DWORD error = pad->request.error;
        if (pad->phase == PAD_PLUGIN && error == ERROR_INVALID_PARAMETER) {
            /* busenum.cpp maps an occupied serial to ERROR_INVALID_PARAMETER. */
            if (xbox_plugin(player, pad->serial + 1))
                continue;
            xbox_fail(player, "gamepad_create_failed", ERROR_NO_MORE_ITEMS);
            return;
        }
        if (pad->phase == PAD_WAIT && error == ERROR_INVALID_PARAMETER)
            error = ERROR_SUCCESS; /* Official pre-1.17 compatibility path. */
        if (error != ERROR_SUCCESS) {
            xbox_fail(player,
                      pad->phase == PAD_REPORT ? "gamepad_update_failed" : "gamepad_create_failed",
                      error);
            return;
        }
        if (pad->phase == PAD_PLUGIN) {
            pad->phase = PAD_WAIT;
            VIGEM_WAIT_DEVICE_READY_INIT(&pad->buffer.wait, pad->serial);
            request_start(&pad->request, IOCTL_VIGEM_WAIT_DEVICE_READY, &pad->buffer.wait,
                          sizeof(pad->buffer.wait), NULL, 0);
        } else if (pad->phase == PAD_WAIT) {
            pad->ready = 1;
            pad->phase = PAD_IDLE;
            printf("{\"type\":\"device\",\"player\":%d,\"created\":true,"
                   "\"backend\":\"Xbox 360 (ViGEmBus)\"}\n",
                   player);
            notification_start(pad);
        } else {
            pad->phase = PAD_IDLE;
        }
    }
    if (!pad->ready)
        return;
    for (int budget = 0; budget < 16; budget++) {
        if (!pad->notification.active) {
            if (GetTickCount64() < pad->notification_retry)
                break;
            notification_start(pad);
        }
        if (!request_done(&pad->notification, 0))
            break; /* May wait indefinitely. */
        DWORD error = pad->notification.error;
        /* ViGEmClient does not check the returned length either; require only the bytes up to
         * the two motors, for this pad's serial. */
        if (!error && (pad->notification.bytes < offsetof(XUSB_REQUEST_NOTIFICATION, LedNumber) ||
                       pad->feedback.SerialNo != pad->serial))
            error = ERROR_INVALID_DATA;
        if (error) {
            if (pad->low || pad->high)
                emit_rumble(player, 0, 0);
            if (!pad->rumble_error_reported)
                report_error(player, "gamepad_rumble_unavailable", error);
            pad->rumble_error_reported = 1;
            pad->notification_retry = GetTickCount64() + 1000;
            break;
        }
        if (pad->low != pad->feedback.LargeMotor || pad->high != pad->feedback.SmallMotor)
            emit_rumble(player, pad->feedback.LargeMotor, pad->feedback.SmallMotor);
        /* Always re-arm, including LED-only and zero-motor notifications. */
        notification_start(pad);
    }
}

/* Zero the pad but keep it plugged in: games see the controller stay connected while a phone
 * opens its options, reconnects or pauses. Only remove (seat gone) and exit unplug it. */
static void xbox_neutral(int player) {
    XboxPad *pad = &pads[player];
    if (!pad->serial)
        return;
    const double axes[4] = {0}, buttons[16] = {0};
    pad->desired = xusb_pack(axes, buttons);
    pad->dirty = 1;
}

static void neutral(int player) {
    if (vjoy_owned[player]) {
        double axes[4] = {0}, buttons[16] = {0};
        vjoy_update(player, axes, buttons);
        vj_release((UINT)player + 1);
        vjoy_owned[player] = 0;
        printf("{\"type\":\"device\",\"player\":%d,\"created\":false}\n", player);
    }
    xbox_neutral(player);
    updated[player] = 0;
}

static void remove_pad(int player) {
    neutral(player);
    xbox_remove(player);
}

static void controller_check(void) {
    HMODULE library = LoadLibraryExW(L"xinput1_4.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    DWORD (WINAPI *get_state)(DWORD, XINPUT_STATE *) = library ? (void *)GetProcAddress(library, "XInputGetState") : NULL;
    int confirmed = 0, first = 1;
    printf("{\"type\":\"controller-check\",\"source\":\"XInputGetState\",\"players\":[");
    for (int i = 0; get_state && bus != INVALID_HANDLE_VALUE && i < 8; i++) {
        if (!pads[i].ready) continue;
        XUSB_GET_USER_INDEX index;
        XUSB_GET_USER_INDEX_INIT(&index, pads[i].serial);
        BusRequest request;
        if (!request_init(&request)) continue;
        request_start(&request, IOCTL_XUSB_GET_USER_INDEX, &index, sizeof(index), &index, sizeof(index));
        if (request.pending) WaitForSingleObject(request.overlapped.hEvent, 1000);
        request_done(&request, 1000);
        DWORD error = request.error; request_close(&request);
        XINPUT_STATE state;
        if (!error && index.UserIndex < XUSER_MAX_COUNT && get_state(index.UserIndex, &state) == ERROR_SUCCESS) {
            printf("%s{\"player\":%d,\"slot\":%lu}", first ? "" : ",", i, (unsigned long)index.UserIndex);
            first = 0; confirmed++;
        }
    }
    printf("],\"confirmed\":%s}\n", confirmed ? "true" : "false");
    if (library) FreeLibrary(library);
}

static void probe(const wchar_t *vjoy_path) {
    if (bus_connect()) {
        for (int i = 0; i < 8; i++)
            if (vjoy_owned[i])
                neutral(i);
        vjoy_ready = 0;
    } else if (!strcmp(bus_status, "missing") && !vjoy_ready) {
        if (vjoy_library) {
            FreeLibrary(vjoy_library);
            vjoy_library = NULL;
        }
        vjoy_ready = vjoy_load(vjoy_path);
    }
    const char *name = bus != INVALID_HANDLE_VALUE ? "Xbox 360 (ViGEmBus)"
                       : vjoy_ready                ? "vJoy DirectInput"
                                                   : "No gamepad driver installed";
    printf("{\"type\":\"capabilities\",\"os\":\"Windows\",\"gamepadBackend\":\"%s\","
           "\"vigemBus\":\"%s\",\"gamepadAvailable\":%s,\"textInput\":true,\"systemAvailable\":true,\"pointerMode\":\"relative\",\"systemEnabled\":%s,\"supportedKeys\":[",
           name, bus_status, (bus != INVALID_HANDLE_VALUE || vjoy_ready) ? "true" : "false",
           system_enabled ? "true" : "false");
    for (unsigned i = 0; i < sizeof(key_codes)/sizeof(key_codes[0]); i++)
        printf("%s\"%s\"", i ? "," : "", key_codes[i].n);
    puts("]}");
}

static const wchar_t *vjoy_path;
/* Load system libraries explicitly so existing helper-only cross builds need no new link flags. */
static HMODULE deck_ole;
static HRESULT (WINAPI *deck_create)(REFCLSID, LPUNKNOWN, DWORD, REFIID, LPVOID *);
static void (WINAPI *deck_uninitialize)(void);
static int deck_com;
static int audio_init(void) {
    if (deck_create) return deck_com;
    deck_ole = LoadLibraryExW(L"ole32.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!deck_ole) return 0;
    HRESULT (WINAPI *initialize)(LPVOID, DWORD) = (void *)GetProcAddress(deck_ole, "CoInitializeEx");
    deck_create = (void *)GetProcAddress(deck_ole, "CoCreateInstance");
    deck_uninitialize = (void *)GetProcAddress(deck_ole, "CoUninitialize");
    if (!initialize || !deck_create || !deck_uninitialize) return 0;
    deck_com = SUCCEEDED(initialize(NULL, COINIT_APARTMENTTHREADED));
    return deck_com;
}
static IAudioEndpointVolume *audio_endpoint(EDataFlow flow) {
    if (!audio_init()) return NULL;
    IMMDeviceEnumerator *enumerator = NULL;
    IMMDevice *device = NULL;
    IAudioEndpointVolume *endpoint = NULL;
    if (SUCCEEDED(deck_create(&CLSID_MMDeviceEnumerator, NULL, CLSCTX_INPROC_SERVER, &IID_IMMDeviceEnumerator, (void **)&enumerator))) {
        if (SUCCEEDED(IMMDeviceEnumerator_GetDefaultAudioEndpoint(enumerator, flow, eConsole, &device))) {
            IMMDevice_Activate(device, &IID_IAudioEndpointVolume, CLSCTX_INPROC_SERVER, NULL, (void **)&endpoint);
            IMMDevice_Release(device);
        }
        IMMDeviceEnumerator_Release(enumerator);
    }
    return endpoint;
}
#include "deck_sound.h"
static void audio_command(const char *json) {
    char op[32]; if (!string_value(json, "op", op, sizeof(op))) return;
    IAudioEndpointVolume *output = audio_endpoint(eRender), *input = audio_endpoint(eCapture);
    HRESULT result = !strcmp(op, "state") ? S_OK : E_FAIL;
    BOOL muted = FALSE; float volume = 0;
    if (output && !strcmp(op, "volume-mute") && SUCCEEDED(IAudioEndpointVolume_GetMute(output, &muted)))
        result = IAudioEndpointVolume_SetMute(output, !muted, NULL);
    else if (output && (!strcmp(op, "volume-up") || !strcmp(op, "volume-down") || !strcmp(op, "volume-set")) && SUCCEEDED(IAudioEndpointVolume_GetMasterVolumeLevelScalar(output, &volume))) {
        double v = !strcmp(op, "volume-set") ? number(json, "value", -1) : bound(volume + (!strcmp(op, "volume-up") ? .05 : -.05), 0, 1);
        if (v >= 0 && v <= 1) result = IAudioEndpointVolume_SetMasterVolumeLevelScalar(output, (float)v, NULL);
    } else if (input && (!strcmp(op, "mic-toggle") || !strcmp(op, "mic-mute") || !strcmp(op, "mic-unmute")) && SUCCEEDED(IAudioEndpointVolume_GetMute(input, &muted)))
        result = IAudioEndpointVolume_SetMute(input, !strcmp(op, "mic-toggle") ? !muted : !strcmp(op, "mic-mute"), NULL);
    if (FAILED(result)) puts("{\"type\":\"error\",\"code\":\"audio_unavailable\"}");
    printf("{\"type\":\"audio-state\"");
    if (output) {
        if (SUCCEEDED(IAudioEndpointVolume_GetMasterVolumeLevelScalar(output, &volume))) printf(",\"volume\":%.6f", volume);
        if (SUCCEEDED(IAudioEndpointVolume_GetMute(output, &muted))) printf(",\"muted\":%s", muted ? "true" : "false");
        IAudioEndpointVolume_Release(output);
    }
    if (input) {
        if (SUCCEEDED(IAudioEndpointVolume_GetMute(input, &muted))) printf(",\"micMuted\":%s", muted ? "true" : "false");
        IAudioEndpointVolume_Release(input);
    }
    puts("}");
}
/* Windows can take seconds to open something, and as long as a permission question stays on screen.
 * The gamepads and keys of every phone go on meanwhile, so each opening has its own thread. Only the
 * main loop writes to the app: it reports a failure. */
static volatile LONG open_failed;
static DWORD WINAPI open_thread(void *target) {
    HMODULE shell = LoadLibraryExW(L"shell32.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE ole = LoadLibraryExW(L"ole32.dll", NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    HRESULT (WINAPI *initialize)(LPVOID, DWORD) = ole ? (void *)GetProcAddress(ole, "CoInitializeEx") : NULL;
    void (WINAPI *uninitialize)(void) = ole ? (void *)GetProcAddress(ole, "CoUninitialize") : NULL;
    BOOL (WINAPI *execute)(SHELLEXECUTEINFOW *) = shell ? (void *)GetProcAddress(shell, "ShellExecuteExW") : NULL;
    int com = initialize && uninitialize && SUCCEEDED(initialize(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE));
    /* NOASYNC: this thread ends right after, so Windows must have started the app by then. */
    SHELLEXECUTEINFOW info = {0};
    info.cbSize = sizeof(info); info.fMask = SEE_MASK_NOASYNC;
    info.lpVerb = L"open"; info.lpFile = target; info.nShow = SW_SHOWNORMAL;
    if (!execute || !execute(&info)) InterlockedExchange(&open_failed, 1);
    if (com) uninitialize();
    free(target);
    return 0; /* Both libraries stay loaded: a shell extension may still be working. */
}
static void open_tick(void) {
    if (InterlockedExchange(&open_failed, 0)) puts("{\"type\":\"error\",\"code\":\"open_failed\"}");
}
static void open_target(const char *json) {
    char target[8193]; wchar_t wide[4097];
    if (!string_value(json, "target", target, sizeof(target)) || !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, target, -1, wide, 4097)) return;
    /* A target is a single file/app or an explicitly allowed URL, never command-line arguments. */
    if (strchr(target, ':') && !(strlen(target) > 2 && target[1] == ':' && (target[2] == '\\' || target[2] == '/')) && _strnicmp(target, "https://", 8) && _strnicmp(target, "http://", 7) && _strnicmp(target, "steam://", 8)) return;
    wchar_t *copy = _wcsdup(wide);
    HANDLE thread = copy ? CreateThread(NULL, 0, open_thread, copy, 0, NULL) : NULL;
    if (thread) CloseHandle(thread);
    else { free(copy); InterlockedExchange(&open_failed, 1); }
}
static void front_app(int force) {
    static HWND previous; static DWORD previous_pid; static ULONGLONG checked;
    ULONGLONG now = GetTickCount64(); if (!force && now - checked < 500) return; checked = now;
    HWND window = GetForegroundWindow(); DWORD pid = 0; GetWindowThreadProcessId(window, &pid);
    if (!force && window == previous && pid == previous_pid) return;
    previous = window; previous_pid = pid;
    wchar_t filename[32768] = L""; DWORD size = 32768;
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (process) { if (!QueryFullProcessImageNameW(process, 0, filename, &size)) filename[0] = 0; CloseHandle(process); }
    wchar_t *base = wcsrchr(filename, L'\\'); base = base ? base + 1 : filename;
    /* explorer.exe is File Explorer and also the shell: the desktop, taskbar, Start and Task view.
       Only a File Explorer window is that app in front; the shell is no app, so pages give way. */
    wchar_t cls[64] = L"";
    if (!_wcsicmp(base, L"explorer.exe") && (!GetClassNameW(window, cls, 64) || wcscmp(cls, L"CabinetWClass"))) base = L"";
    char name[1025] = ""; WideCharToMultiByte(CP_UTF8, 0, base, -1, name, sizeof(name), NULL, NULL);
    printf("{\"type\":\"front-app\",\"id\":"); deck_json_string(name); printf(",\"name\":"); deck_json_string(name); puts("}");
}
static void owner_hotkey(const char *json) {
    char names[8][32]; int n = deck_hotkey_names(json, names), count = 0, normal = 0;
    WORD codes[8], main = 0; BYTE was_held[8];
    if (!n) return;
    for (int i = 0; i < n; i++) {
        WORD code = 0;
        if (!strcmp(names[i], "cmd") || !strcmp(names[i], "win")) code = VK_LWIN;
        else if (!strcmp(names[i], "ctrl")) code = VK_LCONTROL;
        else if (!strcmp(names[i], "alt")) code = VK_LMENU;
        else if (!strcmp(names[i], "shift")) code = VK_LSHIFT;
        else code = key_code(names[i]);
        if (!code) return;
        int modifier = code == VK_LWIN || code == VK_RWIN || code == VK_LCONTROL || code == VK_RCONTROL || code == VK_LMENU || code == VK_RMENU || code == VK_LSHIFT || code == VK_RSHIFT;
        if (!modifier) { main = code; normal++; }
        else { int duplicate = 0; for (int j = 0; j < count; j++) if (codes[j] == code) duplicate = 1; if (!duplicate) codes[count++] = code; }
    }
    if (normal != 1) return;
    /* Windows keeps Win+L for itself: injected input never reaches it. The deck's Lock key (Win+L
       and nothing else) asks Windows to lock instead, as pressing it would. */
    if (count == 1 && codes[0] == VK_LWIN && main == 'L') {
        if (!LockWorkStation()) printf("{\"type\":\"error\",\"code\":\"lock_failed\",\"win32Error\":%lu}\n", (unsigned long)GetLastError());
        else puts("{\"type\":\"system-locked\"}");
        fflush(stdout);
        return;
    }
    codes[count++] = main;
    for (int i = 0; i < count; i++) { was_held[i] = held[codes[i]]; if (!was_held[i]) key_event(codes[i], 1); }
    for (int i = count - 1; i >= 0; i--) if (!was_held[i]) key_event(codes[i], 0);
}

static void handle(const char *json) {
    char type[32], action[32], key[40];
    if (!string_value(json, "type", type, sizeof(type)))
        return;
    double slot = number(json, "player", -1);
    int player = slot >= 0 && slot <= 7 && slot == floor(slot) ? (int)slot : -1;
    if (!strcmp(type, "probe")) {
        probe(vjoy_path);
    } else if (!strcmp(type, "controller-check")) {
        controller_check();
    } else if (!strcmp(type, "input") && player >= 0) {
        double axes[4], buttons[16];
        if (!array(json, "axes", axes, 4) || !array(json, "buttons", buttons, 16))
            return;
        for (int i = 0; i < 4; i++)
            axes[i] = bound(axes[i], -1, 1);
        for (int i = 0; i < 16; i++)
            buttons[i] = bound(buttons[i], 0, 1);
        if (bus != INVALID_HANDLE_VALUE)
            xbox_update(player, axes, buttons);
        else if (vjoy_ready)
            vjoy_update(player, axes, buttons);
        else {
            puts("{\"type\":\"error\",\"code\":\"driver_required\","
                 "\"message\":\"Install the Xbox controller driver on this computer. Game keys "
                 "still work.\"}");
            return;
        }
        updated[player] = GetTickCount64();
    } else if (!strcmp(type, "neutral") && player >= 0) {
        neutral(player);
    } else if (!strcmp(type, "remove") && player >= 0) {
        remove_pad(player);
    } else if (!strcmp(type, "system-permission")) {
        system_enabled = json_boolean(json, "enabled");
        system_updated = system_enabled ? GetTickCount64() : 0;
        if (!system_enabled)
            release_system("permission");
        printf("{\"type\":\"system-permission\",\"enabled\":%s}\n",
               system_enabled ? "true" : "false");
    } else if (!strcmp(type, "sound")) {
        sound_command(json);
    } else if (!strcmp(type, "sound-stop")) {
        sound_stop_command(json);
    } else if (!strcmp(type, "audio")) {
        audio_command(json);
    } else if (!strcmp(type, "open")) {
        open_target(json);
    } else if (!strcmp(type, "front-app")) {
        front_app(1);
    } else if (!strcmp(type, "system-heartbeat") && system_enabled) {
        system_updated = GetTickCount64();
    } else if (!strcmp(type, "system") && system_enabled &&
               string_value(json, "action", action, sizeof(action))) {
        system_updated = GetTickCount64();
        if (!strcmp(action, "move")) {
            mouse_event_local(MOUSEEVENTF_MOVE, (LONG)bound(number(json, "x", 0), -200, 200),
                              (LONG)bound(number(json, "y", 0), -200, 200), 0);
        } else if (!strcmp(action, "scroll")) {
            LONG up = (LONG)floor(bound(number(json, "y", 0) * WHEEL_DELTA, -6000, 6000) + .5);
            LONG right = (LONG)floor(bound(number(json, "x", 0) * WHEEL_DELTA, -6000, 6000) + .5);
            if (up) mouse_event_local(MOUSEEVENTF_WHEEL, 0, 0, (DWORD)up);
            if (right) mouse_event_local(MOUSEEVENTF_HWHEEL, 0, 0, (DWORD)right);
        } else if (!strcmp(action, "click")) {
            int button = (int)bound(number(json, "button", 0), 0, 2), down = json_boolean(json, "down");
            mouse[button] = down;
            mouse_event_local(button == 2 ? (down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP)
                                     : button == 1 ? (down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP)
                                     : (down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP),
                              0, 0, 0);
        } else if (!strcmp(action, "key") && string_value(json, "key", key, sizeof(key))) {
            WORD code = key_code(key);
            int down = json_boolean(json, "down");
            /* A held key's repeat: one more key-down while the key stays down, which Windows
               delivers as a repeat. Nothing is pressed for a key that is not held. */
            if (code && (!json_boolean(json, "repeat") || (down && held[code])))
                key_event(code, down);
        } else if (!strcmp(action, "hotkey")) {
            owner_hotkey(json);
        } else if (!strcmp(action, "tap")) {
            if (string_value(json, "key", key, sizeof(key))) {
                WORD code = key_code(key);
                if (code && !held[code]) { key_event(code, 1); key_event(code, 0); }
            }
        } else if (!strcmp(action, "text") || !strcmp(action, "edit")) {
            char text[4097];
            wchar_t wide[4097];
            if (string_value(json, "text", text, sizeof(text))) {
                int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, -1, wide, 4097);
                if (n > 0) {
                    int count = !strcmp(action,"edit") ? (int)bound(number(json,"delete",0),0,64) : 0;
                    for (int i=0;i<count;i++) {
                        int was = held[VK_BACK]; key_event(VK_BACK,1);
                        if (!was) key_event(VK_BACK,0);
                    }
                    for (int i = 0; i < n - 1; i++) {
                        /* Enter and Tab as keys: browsers and chat apps ignore them as characters. */
                        WORD typed = wide[i] == L'\n' ? VK_RETURN : wide[i] == L'\t' ? VK_TAB : 0;
                        if (typed) {
                            int was = held[typed]; key_event(typed, 1);
                            if (!was) key_event(typed, 0);
                            continue;
                        }
                        INPUT pair[2] = {0};
                        for (int j=0;j<2;j++) {
                            pair[j].type=INPUT_KEYBOARD; pair[j].ki.wScan=wide[i];
                            pair[j].ki.dwFlags=KEYEVENTF_UNICODE | (j ? KEYEVENTF_KEYUP : 0);
                        }
                        if (SendInput(2,pair,sizeof(INPUT)) != 2)
                            printf("{\"type\":\"error\",\"code\":\"send_input_failed\",\"win32Error\":%lu}\n",(unsigned long)GetLastError());
                    }
                }
            }
        } else if (!strcmp(action, "release")) {
            release_system("release");
        }
    }
    if (!strcmp(type,"system")) {
        double id=number(json,"typingId",0);
        if(id>0 && id<=9007199254740991.0 && floor(id)==id)
            printf("{\"type\":\"typing-ack\",\"typingId\":%.0f}\n",id);
    }
}

/* A short Sleep lasts up to 16 ms on current Windows, and a player feels that on every press. While
 * messages arrive the loop waits one millisecond, with the precise timer of Windows 10 1803 or newer. */
static void wait_for_messages(ULONGLONG last_message) {
    static HANDLE timer; static int asked;
    if (!asked) { asked = 1; timer = CreateWaitableTimerExW(NULL, NULL, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS); }
    LARGE_INTEGER due; due.QuadPart = -10000; /* 1 ms, in steps of 100 ns */
    if (timer && GetTickCount64() - last_message < 3000 && SetWaitableTimer(timer, &due, 0, NULL, NULL, FALSE))
        WaitForSingleObject(timer, 16);
    else Sleep(5);
}
int wmain(int argc, wchar_t **argv) {
    if (argc > 1 && !wcscmp(argv[1], L"--self-test")) {
        double axes[4] = {-1, 0, 1, 0.5}, buttons[16] = {1, 0, 1};
        XUSB_REPORT report = xusb_pack(axes, buttons);
        if (report.wButtons != (XUSB_GAMEPAD_A | XUSB_GAMEPAD_X) || report.sThumbLX != -32768 ||
            report.sThumbRX != 32767 || report.sThumbRY != -16384)
            return 1;
        puts("{\"type\":\"self-test\",\"ok\":true}");
        return 0;
    }
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (argc > 2 && !wcscmp(argv[1], L"--vjoy-dll"))
        vjoy_path = argv[2];
    _setmode(_fileno(stdin), _O_BINARY);
    setvbuf(stdout, NULL, _IONBF, 0);
    release_system("startup");
    probe(vjoy_path);
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
    char line[16385];
    size_t used = 0;
    int dropping = 0;
    ULONGLONG last_message = 0;
    for (;;) {
        DWORD available = 0;
        if (!PeekNamedPipe(input, NULL, 0, NULL, &available, NULL))
            break;
        if (available) {
            last_message = GetTickCount64();
            char chunk[2048];
            DWORD got = 0;
            if (!ReadFile(input, chunk, available < sizeof(chunk) ? available : sizeof(chunk), &got,
                          NULL) ||
                !got)
                break;
            for (DWORD i = 0; i < got; i++) {
                if (chunk[i] == '\n') {
                    if (!dropping) {
                        line[used] = 0;
                        handle(line);
                    }
                    used = 0;
                    dropping = 0;
                } else if (used < sizeof(line) - 1 && !dropping) {
                    line[used++] = chunk[i];
                } else
                    dropping = 1;
            }
        } else
            wait_for_messages(last_message);
        sound_tick();
        open_tick();
        front_app(0);
        ULONGLONG now = GetTickCount64();
        if (system_updated && now - system_updated > 1000) {
            release_system("watchdog");
            system_updated = 0;
        }
        for (int i = 0; i < 8; i++) {
            if (updated[i] && now - updated[i] > 1000)
                neutral(i);
            else if (bus != INVALID_HANDLE_VALUE)
                xbox_poll(i);
        }
    }
    sound_shutdown();
    release_system("shutdown");
    for (int i = 0; i < 8; i++)
        neutral(i);
    if (bus != INVALID_HANDLE_VALUE)
        CloseHandle(bus);
    if (vjoy_library)
        FreeLibrary(vjoy_library);
    if (deck_com) deck_uninitialize();
    if (deck_ole) FreeLibrary(deck_ole);
    return 0;
}
