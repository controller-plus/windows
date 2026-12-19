#ifndef CONTROLLER_PLUS_TEST_WIN32_TYPES_H
#define CONTROLLER_PLUS_TEST_WIN32_TYPES_H
/* Compile the unmodified upstream protocol headers on an LP64 host. These are
 * the Windows fixed-width types, not the host's (64-bit) unsigned long. */
#include <stdint.h>
#include <string.h>
typedef uint8_t BYTE, UCHAR;
typedef uint16_t USHORT;
typedef int16_t SHORT;
typedef uint32_t ULONG;
typedef void VOID;
typedef struct { uint32_t Data1; uint16_t Data2, Data3; uint8_t Data4[8]; } GUID;
#define DEFINE_GUID(name, a, b, c, d, e, f, g, h, i, j, k) \
    static const GUID name = {a, b, c, {d, e, f, g, h, i, j, k}}
#define IN
#define OUT
#define _In_
#define _Out_
#define _Inout_
#define FORCEINLINE static inline
#define RtlZeroMemory(p, n) memset(p, 0, n)
#define FILE_DEVICE_BUS_EXTENDER 0x0000002a
#define METHOD_BUFFERED 0
#define FILE_READ_DATA 1
#define FILE_WRITE_DATA 2
#define CTL_CODE(device, function, method, access) \
    (((device) << 16) | ((access) << 14) | ((function) << 2) | (method))
#endif
