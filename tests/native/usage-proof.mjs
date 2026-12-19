// Usage data from the packaged download on a real machine (hosted runners only). The app is told
// to send to this local receiver instead of controller.plus, on a fast schedule; runners never
// send to controller.plus. What is proven: nothing is sent before the studio has shown the Share
// usage data switch; batches name this computer's OS truly; nothing private is in them; and after
// the switch is turned off nothing more is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

/** Before the studio has ever been on screen: the app has run, and not one batch was sent. */
export async function proveSilence({a, receiver, pass, label}) {
  const status = (await a.status()).usage;
  assert.equal(status.shown, false, 'the studio has not shown the switch yet');
  assert.equal(status.available, true, 'the packaged download is an official build that may send usage data');
  assert.equal(receiver.batches.length, 0, 'nothing is sent before the Share usage data switch has been on screen');
  pass('usage data: ' + label + ', before the studio showed its Share usage data switch, nothing was sent');
}

export async function usageReceiver(port) {
  const batches = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { if (req.method === 'POST' && req.url === '/api/events') batches.push({at: Date.now(), body: JSON.parse(body)}); } catch {}
      res.writeHead(202, {'Content-Type': 'application/json'}); res.end('{"ok":true}');
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return {
    url: 'http://127.0.0.1:' + port + '/api/events',
    batches,
    // The app's environment: this receiver, a fast schedule, and none of the runner's "usage off".
    env(base) { const env = {...base, CONTROLLER_PLUS_USAGE_URL: this.url, CONTROLLER_PLUS_USAGE_TEST_INTERVAL_MS: '400'}; delete env.CONTROLLER_PLUS_USAGE; return env; },
    events: () => batches.flatMap(b => b.body.events || []),
    close: () => new Promise(r => server.close(r)),
  };
}

/** After the studio had its chance to be on screen: the app itself records whether the switch was shown. */
export async function proveUsage({a, receiver, root, pass, until, os, version, secrets = []}) {
  const record = {batchesBefore: receiver.batches.length};
  try {
    const status = (await a.status()).usage, shown = status.shown === true;
    record.status = status; record.shown = shown;
    assert.equal(status.available, true, 'the packaged download is an official build that may send usage data');
    if (!shown) {
      // The studio never opened on this machine: not one batch, however long the app ran.
      await new Promise(r => setTimeout(r, 2000));
      assert.equal(receiver.batches.length, 0, 'nothing is sent before the Share usage data switch has been on screen');
      pass('usage data: nothing is sent while the studio (and its Share usage data switch) has not been shown');
      return record;
    }
    await until(() => receiver.batches.length > 0, 'a usage batch after the switch was shown', 15000);
    const batch = receiver.batches[0].body, events = receiver.events();
    record.firstBatch = batch;
    assert.equal(batch.platform, 'desktop'); assert.equal(batch.version, version); assert.match(batch.install, /^d[0-9a-f]{32}$/); assert.match(batch.session, /^s[0-9a-f]{16}$/);
    const first = events.find(e => e.n === 'first_open'), open = events.find(e => e.n === 'app_open');
    assert.deepEqual(first?.p, {os}, 'first_open names this OS and carries no visitor on a runner');
    assert.deepEqual(open?.p, {os});
    const text = JSON.stringify(receiver.batches);
    for (const secret of secrets.filter(Boolean)) assert(!text.includes(secret), 'a usage batch carries ' + secret);
    pass('usage data: after the switch was shown, batches name ' + os + ' (first_open, app_open) and carry no names, tokens or paths');
    // Off: nothing more is sent, whatever happens next.
    const off = await a.action({action: 'usage-data', enabled: false});
    assert.equal(off.usage.enabled, false);
    const count = receiver.batches.length;
    await a.action({action: 'ask-new-phones', enabled: false}); await a.action({action: 'ask-new-phones', enabled: true});
    await new Promise(r => setTimeout(r, 2500));
    assert.equal(receiver.batches.length, count, 'no batch after the switch was turned off');
    record.batchesAfterOff = receiver.batches.length - count;
    pass('usage data: turning Share usage data off stops sending at once');
    return record;
  } finally {
    record.batches = receiver.batches.map(b => b.body);
    await fs.writeFile(path.join(root, 'usage-proof.json'), JSON.stringify(record, null, 2));
  }
}
