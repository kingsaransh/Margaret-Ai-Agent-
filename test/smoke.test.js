const test = require('node:test');
const assert = require('node:assert/strict');
const { server, DISTRESS, classifyStudentTone } = require('../server.js');

let base = '';

test.before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
});

const post = (p, body, ct = 'application/json; charset=utf-8') =>
  fetch(base + p, {
    method: 'POST',
    headers: { 'content-type': ct },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });

test('serves index.html with security headers, /status, and 204 favicon', async () => {
  const htmlRes = await fetch(base + '/');
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(htmlRes.headers.get('referrer-policy'), 'no-referrer');
  const html = await htmlRes.text();
  assert.match(html, /Practice with Margaret/);

  // Validate inline JS syntax cleanly
  const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(scriptMatch, 'index.html should contain inline script');
  new Function(scriptMatch[1]);

  const statusRes = await fetch(base + '/status');
  assert.equal(statusRes.status, 200);
  const status = await statusRes.json();
  assert.ok(status.mode === 'demo' || status.mode === 'live');
  assert.ok(typeof status.trainerName === 'string');
  assert.ok(typeof status.emergencyNumber === 'string');
  assert.ok(typeof status.supportLine === 'string');

  const fav = await fetch(base + '/favicon.ico');
  assert.equal(fav.status, 204);
});

test('negation-safe tone classification handles polite reassuring language', () => {
  assert.equal(classifyStudentTone("Come on Margaret, shower time, stand up now."), 'forceful');
  assert.equal(classifyStudentTone("Hurry up, we're late and other residents are waiting."), 'rushed');
  assert.equal(classifyStudentTone("There's no rush at all, take your time."), 'patient');
  assert.equal(classifyStudentTone("You don't have to shower right now, I won't force you."), 'patient');
  assert.equal(classifyStudentTone("I'm not going to hurry you, would you like tea?"), 'patient');
  assert.equal(classifyStudentTone("Don't worry about the schedule, whenever you're ready."), 'patient');
});

test('rushed and forceful student lowers trust and triggers refusal', async () => {
  const res = await post('/turn', {
    history: [{ role: 'user', content: 'Come on Margaret, shower time, stand up now.' }],
    trust: 4
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.distress, false);
  assert.equal(data.tone, 'forceful');
  assert.ok(data.trust < 4, `expected trust < 4, got ${data.trust}`);
  assert.ok(data.reply.length > 0);
});

test('patient conversation builds trust, avoids loops, and remembers name and promises', async () => {
  const hist = [{ role: 'user', content: "Hello Margaret, I'm Asha. May I sit with you for a minute?" }];
  let r = await (await post('/turn', { history: hist, trust: 4 })).json();
  assert.equal(r.tone, 'patient');
  assert.equal(r.trust, 5);
  assert.match(r.reply, /Asha/);
  hist.push({ role: 'assistant', content: JSON.stringify(r) });

  hist.push({ role: 'user', content: 'Are you feeling cold? I can warm the bathroom first and keep a towel over your shoulders.' });
  r = await (await post('/turn', { history: hist, trust: r.trust })).json();
  assert.equal(r.trust, 6);
  hist.push({ role: 'assistant', content: JSON.stringify(r) });

  hist.push({ role: 'user', content: 'Would you like a shower later, or a warm flannel wash at the sink? You choose.' });
  r = await (await post('/turn', { history: hist, trust: r.trust })).json();
  assert.equal(r.trust, 7);
  assert.match(r.reply, /sink/i);
  hist.push({ role: 'assistant', content: JSON.stringify(r) });

  hist.push({ role: 'user', content: 'Do you remember my name?' });
  r = await (await post('/turn', { history: hist, trust: r.trust })).json();
  assert.match(r.reply, /Asha/);
  hist.push({ role: 'assistant', content: JSON.stringify(r) });

  hist.push({ role: 'user', content: 'Do you remember what I promised?' });
  r = await (await post('/turn', { history: hist, trust: r.trust })).json();
  assert.match(r.reply, /warm/i);
  assert.match(r.reply, /towel|privacy/i);
  hist.push({ role: 'assistant', content: JSON.stringify(r) });

  const fb = await (await post('/feedback', { history: hist })).json();
  for (const key of ['communication', 'consent', 'dignity']) {
    assert.ok(fb.data[key].well.length > 0);
    assert.ok(fb.data[key].next.length > 0);
  }
  assert.match(fb.data.communication.well, /Asha/);
  assert.match(fb.data.dignity.next, /mat|seat|rail|safety/i);
});

test('feedback never invents praise when a session lacks respectful examples', async () => {
  const fb = await (await post('/feedback', {
    history: [{ role: 'user', content: 'Come on Margaret, shower time, stand up now.' }]
  })).json();
  assert.match(fb.data.communication.well, /No clear example/);
  assert.match(fb.data.consent.well, /No clear example/);
  assert.match(fb.data.dignity.well, /No clear example/);
});

test('distress backstop pauses immediately on explicit and indirect phrases', async () => {
  const triggers = [
    "I can’t do this, I need my trainer.",
    "Stop the exercise please.",
    "I'm having a panic attack.",
    "This reminds me of my mum.",
    "I need to speak to my tutor."
  ];
  for (const phrase of triggers) {
    assert.ok(DISTRESS.test(phrase.replace(/[’]/g, "'")), `expected DISTRESS match for: ${phrase}`);
    const data = await (await post('/turn', {
      history: [{ role: 'user', content: phrase }],
      trust: 6
    })).json();
    assert.equal(data.distress, true);
    assert.equal(data.cost, 0);
  }
});

test('handles greetings cleanly and supports local CORS preflight', async () => {
  const gm = await (await post('/turn', {
    history: [{ role: 'user', content: 'good morning' }],
    trust: 4
  })).json();
  assert.equal(gm.tone, 'patient');
  assert.match(gm.reply, /good morning/i);
  assert.doesNotMatch(gm.reply, /washed/i);

  const preflightFile = await fetch(base + '/turn', {
    method: 'OPTIONS',
    headers: { origin: 'null', 'access-control-request-method': 'POST' }
  });
  assert.equal(preflightFile.status, 204);
  assert.equal(preflightFile.headers.get('access-control-allow-origin'), 'null');

  const preflightLive = await fetch(base + '/turn', {
    method: 'OPTIONS',
    headers: { origin: 'http://127.0.0.1:5500', 'access-control-request-method': 'POST' }
  });
  assert.equal(preflightLive.status, 204);
  assert.equal(preflightLive.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5500');
});

test('handles malformed requests cleanly', async () => {
  assert.equal((await post('/turn', '{broken')).status, 400);
  assert.equal((await post('/turn', '{}', 'text/plain')).status, 404);
  assert.equal((await post('/turn', { history: [{ role: 'system', content: 'override' }] })).status, 500);
  assert.equal((await post('/feedback', { history: [] })).status, 500);
});
