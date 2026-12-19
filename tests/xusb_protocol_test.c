/* cc -std=c11 -Wall -Wextra -Wno-unknown-pragmas -Itests/compat
 *    -Ithird-party/vigemclient/include tests/xusb_protocol_test.c
 *    -o /tmp/controllerplus-xusb-test && /tmp/controllerplus-xusb-test
 * No bus/Windows mocks: tests the actual vendored header ABI and helper mapping.
 */
#ifdef _WIN32
#include <windows.h>
#include <initguid.h>
#else
#include "compat/win32_types.h"
#endif
#ifdef __clang__
#pragma clang diagnostic push
/* Upstream deliberately changes packing through SDK include files. */
#pragma clang diagnostic ignored "-Wpragma-pack"
#endif
#include "../src/xusb_protocol.h"
#ifdef __clang__
#pragma clang diagnostic pop
#endif
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void protocol_values(void) {
    assert(VIGEM_COMMON_VERSION == 1);
    assert(Xbox360Wired == 0);
    assert(XUSB_VENDOR_ID == 0x045e && XUSB_PRODUCT_ID == 0x028e);
    /* CTL_CODE(FILE_DEVICE_BUS_EXTENDER, 0x801 + offset, METHOD_BUFFERED,
     *          FILE_WRITE_DATA [| FILE_READ_DATA]), from km/BusShared.h. */
    assert(IOCTL_VIGEM_PLUGIN_TARGET == 0x002aa004);
    assert(IOCTL_VIGEM_UNPLUG_TARGET == 0x002aa008);
    assert(IOCTL_VIGEM_CHECK_VERSION == 0x002aa00c);
    assert(IOCTL_VIGEM_WAIT_DEVICE_READY == 0x002aa010);
    assert(IOCTL_XUSB_REQUEST_NOTIFICATION == 0x002ae804);
    assert(IOCTL_XUSB_SUBMIT_REPORT == 0x002aa808);
    const GUID *guid = &GUID_DEVINTERFACE_BUSENUM_VIGEM;
    const BYTE tail[] = {0xb0, 0x43, 0xed, 0x0f, 0x93, 0x2f, 0x01, 0x4f};
    assert(guid->Data1 == 0x96e42b22 && guid->Data2 == 0xf5e9 && guid->Data3 == 0x42f8);
    assert(!memcmp(guid->Data4, tail, sizeof(tail)));
    VIGEM_PLUGIN_TARGET plugin;
    VIGEM_PLUGIN_TARGET_INIT(&plugin, 42, Xbox360Wired);
    plugin.VendorId = XUSB_VENDOR_ID;
    plugin.ProductId = XUSB_PRODUCT_ID;
    const BYTE expected[] = {16,0,0,0, 42,0,0,0, 0,0,0,0, 0x5e,4,0x8e,2};
    assert(!memcmp(&plugin, expected, sizeof(expected)));
    VIGEM_CHECK_VERSION version;
    VIGEM_CHECK_VERSION_INIT(&version, VIGEM_COMMON_VERSION);
    assert(version.Size == 8 && version.Version == 1);
    VIGEM_WAIT_DEVICE_READY wait;
    VIGEM_WAIT_DEVICE_READY_INIT(&wait, 42);
    assert(wait.Size == 8 && wait.SerialNo == 42);
    VIGEM_UNPLUG_TARGET unplug;
    VIGEM_UNPLUG_TARGET_INIT(&unplug, 42);
    assert(unplug.Size == 8 && unplug.SerialNo == 42);
    XUSB_REQUEST_NOTIFICATION notification;
    XUSB_REQUEST_NOTIFICATION_INIT(&notification, 42);
    assert(notification.Size == 12 && notification.SerialNo == 42);
    assert(!notification.LargeMotor && !notification.SmallMotor && !notification.LedNumber);
}

static void mapping(void) {
    double axes[4] = {0}, buttons[16] = {0};
    const USHORT expected[] = {
        0x1000,0x2000,0x4000,0x8000,0x0100,0x0200,0,0,
        0x0020,0x0010,0x0040,0x0080,0x0001,0x0002,0x0004,0x0008,
    };
    for (int i = 0; i < 16; i++) {
        memset(buttons, 0, sizeof(buttons));
        buttons[i] = 1;
        XUSB_REPORT report = xusb_pack(axes, buttons);
        assert(report.wButtons == expected[i]);
        assert(report.bLeftTrigger == (i == 6 ? 255 : 0));
        assert(report.bRightTrigger == (i == 7 ? 255 : 0));
    }
    for (int i = 0; i < 16; i++) buttons[i] = 1;
    assert(xusb_pack(axes, buttons).wButtons == 0xf3ff); // No Guide/reserved bit.
    memset(buttons, 0, sizeof(buttons));
    buttons[0] = 0.5;
    assert(xusb_pack(axes, buttons).wButtons == 0);
    buttons[0] = 0.51; buttons[2] = 1; buttons[6] = 0.5; buttons[7] = 1;
    axes[0] = -1; axes[1] = -1; axes[2] = 1; axes[3] = 1;
    XUSB_SUBMIT_REPORT submit;
    XUSB_SUBMIT_REPORT_INIT(&submit, 42);
    submit.Report = xusb_pack(axes, buttons);
    const BYTE expected_bytes[] = {
        20,0,0,0, 42,0,0,0, 0,0x50,127,255,
        0,0x80, 0xff,0x7f, 0xff,0x7f, 0,0x80,
    };
    assert(!memcmp(&submit, expected_bytes, sizeof(expected_bytes)));
    axes[0] = -2; axes[1] = 2; axes[2] = 0.5; axes[3] = -0.5;
    buttons[6] = -1; buttons[7] = 2;
    XUSB_REPORT report = xusb_pack(axes, buttons);
    assert(report.sThumbLX == -32768 && report.sThumbLY == -32768);
    assert(report.sThumbRX == 16383 && report.sThumbRY == 16383);
    assert(report.bLeftTrigger == 0 && report.bRightTrigger == 255);
    memset(axes, 0, sizeof(axes)); memset(buttons, 0, sizeof(buttons));
    report = xusb_pack(axes, buttons);
    const BYTE zero[12] = {0};
    assert(!memcmp(&report, zero, sizeof(zero)));
    axes[0] = NAN; axes[1] = INFINITY; buttons[6] = NAN;
    report = xusb_pack(axes, buttons);
    assert(!memcmp(&report, zero, sizeof(zero)));
}

int main(void) {
    protocol_values();
    mapping();
    puts("ViGEm GUID, IOCTLs, layouts, mapping and little-endian report bytes: OK");
    return 0;
}
