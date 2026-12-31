ViGEmBus signed installer

Version: 1.22.0 (latest upstream release retrieved 2026-11-03)
Release: https://github.com/nefarius/ViGEmBus/releases/tag/v1.22.0
Source commit: d986e1d93708ec9b11049542fa6027272cce716c
Asset URL: https://github.com/nefarius/ViGEmBus/releases/download/v1.22.0/ViGEmBus_1.22.0_x64_x86_arm64.exe
Filename: ViGEmBus_1.22.0_x64_x86_arm64.exe
Size: 6278576 bytes
SHA-256: 89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a

Downloaded directly with curl -fL from the official release asset URL above.
The upstream installer is bundled byte-for-byte, including its original signature.
The build and runtime verify the pinned hash. On 2026-11-10 the hosted Windows 11
Arm client reported Authenticode=Valid and installer exit code 0. The same running
app received native Xbox input without restarting Windows or the app. Windows
Server 2022 refuses this installer; Keys and mouse continues. No installer was
executed on the Mac.
Evidence: the real machine workflow run on source cbc5c92, summarized in
docs/windows-release.md.

Controller+ runs this installer once, on a PC without a gamepad driver: on the
first start after one administrator approval, or when Steam installs the app.
The studio and the Windows tray offer it as well. It runs quietly. A restart is
requested only if the installer requires one. A driver that is there already is
never replaced.
ViGEmBus is archived upstream; this package uses its final published release.

Maintenance and retirement
No newer ViGEmBus release is expected. Before each Windows release, the checks in
docs/windows-release.md ("ViGEmBus maintenance and retirement") are repeated:
pinned hash, original signature, Microsoft's vulnerable driver blocklist,
Memory integrity, published advisories and an install on current Windows 11.
If ViGEmBus stops working, Controller+ falls back to an installed vJoy driver,
and keys, mouse and typing keep working without any driver. If a check fails,
the installer is removed from the next release instead of being patched or
re-signed.

Upstream license: https://github.com/nefarius/ViGEmBus/blob/d986e1d93708ec9b11049542fa6027272cce716c/LICENSE

BSD 3-Clause License

Copyright (c) 2016-2020, Nefarius Software Solutions e.U.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
