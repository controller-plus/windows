#!/usr/bin/env node
// Gives the Windows executable (a copy of node.exe that carries the app) Controller+'s own icon and
// name, so Explorer, the taskbar and Task Manager show Controller+ rather than Node.js.
// Usage: node scripts/set_identity.mjs <controller-plus.exe> <AppIcon.ico> <version>
// Runs after the app is injected (scripts/build.py), on an executable without a signature.
import fs from "node:fs";
import * as ResEdit from "resedit";
import * as PELibrary from "pe-library";

const [exe, ico, version] = process.argv.slice(2);
if (!exe || !ico || !/^\d+\.\d+\.\d+$/.test(version || "")) {
  console.error("Usage: node scripts/set_identity.mjs <exe> <ico> <major.minor.patch>");
  process.exit(2);
}
const executable = PELibrary.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const resources = PELibrary.NtExecutableResource.from(executable);

// The icon: replace node.exe's main icon group (every size in the .ico).
const icons = ResEdit.Data.IconFile.from(fs.readFileSync(ico)).icons.map((icon) => icon.data);
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(resources.entries);
const main = groups[0] || { id: 1, lang: 1033 };
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, main.id, main.lang, icons);

// The name and version Windows shows (Task Manager, file properties).
const [major, minor, patch] = version.split(".").map(Number);
const info = ResEdit.Resource.VersionInfo.fromEntries(resources.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
const languages = info.getAllLanguagesForStringValues();
for (const language of languages.length ? languages : [{ lang: 1033, codepage: 1200 }]) {
  for (const key of ["Comments", "SpecialBuild", "PrivateBuild", "LegalTrademarks"]) info.removeStringValue(language, key);
  info.setStringValues(language, {
    CompanyName: "All Blue LLC",
    FileDescription: "Controller+",
    ProductName: "Controller+",
    InternalName: "controller-plus",
    OriginalFilename: "controller-plus.exe",
    LegalCopyright: "© 2026 All Blue LLC",
    FileVersion: version,
    ProductVersion: version,
  });
  info.setFileVersion(major, minor, patch, 0, language.lang);
  info.setProductVersion(major, minor, patch, 0, language.lang);
}
info.outputToResourceEntries(resources.entries);

resources.outputResource(executable);
// GUI subsystem: Explorer double-click never creates a console window. Explicit
// inherited stdio still works for --json and --self-test automation.
executable.newHeader.optionalHeader.subsystem = 2;
fs.writeFileSync(exe, Buffer.from(executable.generate()));
console.log(`Controller+ icon (${icons.length} sizes) and version ${version} set on ${exe}`);
