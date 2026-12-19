#ifndef CONTROLLER_PLUS_XUSB_PROTOCOL_H
#define CONTROLLER_PLUS_XUSB_PROTOCOL_H

// clang-format off
#ifdef _WIN32
#include <windows.h>
#include <winioctl.h>
#include <initguid.h>
#endif
#include <math.h>
#include <stddef.h>
#include <ViGEm/km/BusShared.h>
// clang-format on

/* Official ViGEmClient definitions, vendored unchanged at
 * b66d02d57e32cc8595369c53418b843e958649b4 (Common.h, km/BusShared.h).
 * Lifecycle, VID/PID: src/ViGEmClient.cpp at that commit.
 * Driver: ViGEmBus v1.22.0, d986e1d93708ec9b11049542fa6027272cce716c.
 * XUSB is naturally aligned, NOT packed to one byte. Windows ULONG is 32-bit.
 */
#define XUSB_VENDOR_ID 0x045E
#define XUSB_PRODUCT_ID 0x028E
#define VIGEM_SERIAL_MAX 65535 /* ViGEmClient src/Internal.h: USHRT_MAX */

#define CHECK_SIZE(type, bytes) _Static_assert(sizeof(type) == (bytes), #type " size")
#define CHECK_OFFSET(type, field, offset)                                                          \
    _Static_assert(offsetof(type, field) == (offset), #type "." #field " offset")
CHECK_SIZE(VIGEM_TARGET_TYPE, 4);
CHECK_SIZE(VIGEM_PLUGIN_TARGET, 16);
CHECK_OFFSET(VIGEM_PLUGIN_TARGET, Size, 0);
CHECK_OFFSET(VIGEM_PLUGIN_TARGET, SerialNo, 4);
CHECK_OFFSET(VIGEM_PLUGIN_TARGET, TargetType, 8);
CHECK_OFFSET(VIGEM_PLUGIN_TARGET, VendorId, 12);
CHECK_OFFSET(VIGEM_PLUGIN_TARGET, ProductId, 14);
CHECK_SIZE(VIGEM_UNPLUG_TARGET, 8);
CHECK_OFFSET(VIGEM_UNPLUG_TARGET, SerialNo, 4);
CHECK_SIZE(VIGEM_CHECK_VERSION, 8);
CHECK_OFFSET(VIGEM_CHECK_VERSION, Version, 4);
CHECK_SIZE(VIGEM_WAIT_DEVICE_READY, 8);
CHECK_OFFSET(VIGEM_WAIT_DEVICE_READY, SerialNo, 4);
CHECK_SIZE(XUSB_REPORT, 12);
CHECK_OFFSET(XUSB_REPORT, wButtons, 0);
CHECK_OFFSET(XUSB_REPORT, bLeftTrigger, 2);
CHECK_OFFSET(XUSB_REPORT, bRightTrigger, 3);
CHECK_OFFSET(XUSB_REPORT, sThumbLX, 4);
CHECK_OFFSET(XUSB_REPORT, sThumbLY, 6);
CHECK_OFFSET(XUSB_REPORT, sThumbRX, 8);
CHECK_OFFSET(XUSB_REPORT, sThumbRY, 10);
CHECK_SIZE(XUSB_SUBMIT_REPORT, 20);
CHECK_OFFSET(XUSB_SUBMIT_REPORT, SerialNo, 4);
CHECK_OFFSET(XUSB_SUBMIT_REPORT, Report, 8);
CHECK_SIZE(XUSB_REQUEST_NOTIFICATION, 12);
CHECK_OFFSET(XUSB_REQUEST_NOTIFICATION, SerialNo, 4);
CHECK_OFFSET(XUSB_REQUEST_NOTIFICATION, LargeMotor, 8);
CHECK_OFFSET(XUSB_REQUEST_NOTIFICATION, SmallMotor, 9);
CHECK_OFFSET(XUSB_REQUEST_NOTIFICATION, LedNumber, 10);
#undef CHECK_SIZE
#undef CHECK_OFFSET

static inline double xusb_clamp(double value, double low, double high) {
    if (!isfinite(value))
        return 0;
    return value < low ? low : value > high ? high : value;
}

static inline SHORT xusb_axis(double value) {
    value = xusb_clamp(value, -1, 1);
    return (SHORT)(value * (value < 0 ? 32768 : 32767));
}

/* Controller+ axes are left X/Y, right X/Y, with down positive. */
static inline XUSB_REPORT xusb_pack(const double axes[4], const double buttons[16]) {
    static const USHORT bits[16] = {
        XUSB_GAMEPAD_A,
        XUSB_GAMEPAD_B,
        XUSB_GAMEPAD_X,
        XUSB_GAMEPAD_Y,
        XUSB_GAMEPAD_LEFT_SHOULDER,
        XUSB_GAMEPAD_RIGHT_SHOULDER,
        0,
        0,
        XUSB_GAMEPAD_BACK,
        XUSB_GAMEPAD_START,
        XUSB_GAMEPAD_LEFT_THUMB,
        XUSB_GAMEPAD_RIGHT_THUMB,
        XUSB_GAMEPAD_DPAD_UP,
        XUSB_GAMEPAD_DPAD_DOWN,
        XUSB_GAMEPAD_DPAD_LEFT,
        XUSB_GAMEPAD_DPAD_RIGHT,
    };
    XUSB_REPORT report = {0};
    for (int i = 0; i < 16; i++)
        if (buttons[i] > 0.5)
            report.wButtons |= bits[i];
    report.bLeftTrigger = (BYTE)(xusb_clamp(buttons[6], 0, 1) * 255);
    report.bRightTrigger = (BYTE)(xusb_clamp(buttons[7], 0, 1) * 255);
    report.sThumbLX = xusb_axis(axes[0]);
    report.sThumbLY = xusb_axis(-axes[1]);
    report.sThumbRX = xusb_axis(axes[2]);
    report.sThumbRY = xusb_axis(-axes[3]);
    return report;
}
#endif
