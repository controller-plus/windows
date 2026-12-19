// Only the downloads from controller.plus send usage data: the packaged app built --official.
// A self-build (packaged without --official), a source run and a recording run send nothing.
import './support/reserved-ports.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {officialBuild, usageEndpoint} from '../runtime/usage.mjs';

test('only an official download reports usage data to controller.plus', async () => {
  const official = {version: '1.13.0', official: true}, self = {version: '1.13.0', official: false}, older = {version: '1.13.0'};
  assert.equal(officialBuild({isSea: true, manifest: official, env: {}}), true);
  assert.equal(officialBuild({isSea: true, manifest: self, env: {}}), false, 'a self-build');
  assert.equal(officialBuild({isSea: true, manifest: older, env: {}}), false, 'a manifest that does not say official');
  assert.equal(officialBuild({isSea: false, manifest: official, env: {}}), false, 'a source run');
  assert.equal(officialBuild({isSea: true, manifest: official, env: {CONTROLLER_PLUS_HELPER_RECORD: '1'}}), false, 'a recording run');
  assert.equal(usageEndpoint({official: officialBuild({isSea: true, manifest: self, env: {}}), env: {}}), null, 'a self-build has nowhere to send');
  assert.equal(usageEndpoint({official: officialBuild({isSea: true, manifest: official, env: {}}), env: {}}), 'https://controller.plus/api/events');
  // The app takes the decision from its own manifest, and the build marks only --official downloads.
  const main = await fs.readFile(new URL('../runtime/main.mjs', import.meta.url), 'utf8');
  assert.match(main, /usageEndpoint\(\{ official: officialBuild\(\{ isSea, manifest \}\)/);
  const build = await fs.readFile(new URL('../scripts/build.py', import.meta.url), 'utf8');
  assert.match(build, /'official':bool\(args\.official\)/);
});
