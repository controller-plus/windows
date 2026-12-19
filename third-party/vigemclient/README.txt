ViGEmClient protocol headers (MIT)

Unmodified upstream headers from commit b66d02d57e32cc8595369c53418b843e958649b4:
https://github.com/nefarius/ViGEmClient/tree/b66d02d57e32cc8595369c53418b843e958649b4

include/ViGEm/Common.h
include/ViGEm/km/BusShared.h

The helper implements the bus protocol directly. ViGEmClient.dll is not used.
The device lifecycle and default Xbox IDs follow src/ViGEmClient.cpp at that
commit; the serial search limit follows src/Internal.h (USHRT_MAX).
Bus behavior was checked against ViGEmBus v1.22.0, commit
d986e1d93708ec9b11049542fa6027272cce716c (sys/Queue.cpp, sys/busenum.cpp,
sys/XusbPdo.cpp). See LICENSE.txt and the license notices in both headers.
