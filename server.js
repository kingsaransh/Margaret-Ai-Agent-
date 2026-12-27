// Practice with Margaret — zero-dependency Node.js server (Node 18+)
// Live AI mode:  ANTHROPIC_API_KEY=your-key node server.js
// Offline demo:  node server.js  (auto-switches to built-in simulation when no key is set)
const http = require('http');
const fs = require('fs');
const path = require('path');

// Minimal zero-dependency .env loader (does not override real environment variables)
function loadEnvFile(filePath = path.join(__dirname, '.env')) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}
loadEnvFile();

const KEY = process.env.ANTHROPIC_API_KEY || '';
const FORCE_DEMO = /^(1|true|yes)$/i.test(process.env.DEMO_MODE || '');
const MODE = KEY && !FORCE_DEMO ? 'live' : 'demo';
const MODEL = process.env.MODEL || 'claude-haiku-5-5';
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const TRAINER_NAME = process.env.TRAINER_NAME || 'the trainer on duty (add name here)';
const TRAINER_CONTACT = process.env.TRAINER_CONTACT || 'add phone or desk location here';
const EMERGENCY_NUMBER = process.env.EMERGENCY_NUMBER || '112';
const SUPPORT_LINE = process.env.SUPPORT_LINE || 'Tele-MANAS on 14416 (India)';

// Anthropic pricing (USD per 1M tokens) for Claude Haiku 5.5 prompts up to 100k tokens
const PRICE = { in: 0.10, out: 0.50 };

const persona = trust => `You play Margaret, a FICTIONAL 82-year-old care home resident with mild memory loss, in a training exercise. A care student wants to help you shower. You are reluctant: you feel cold, value privacy, think you washed this morning, and fear slipping.
Stay in character. Speak in 1-3 short spoken sentences, no stage directions, no markdown. Remember what the student has said (their name, promises, choices offered) from earlier in the conversation, though you may occasionally lose a small detail or ask again gently.
Your trust is ${trust}/10. Rushing, commanding, ignoring your "no", talking down or touching without asking lowers it: become upset, short, or refuse. Patience, introducing themselves, asking permission, offering choices (flannel wash at the sink, later, towel over shoulders), warmth and listening raise it. Only agree to anything when trust is 7+, and you may still say no or ask to go slowly.
Separately judge the STUDENT, not Margaret: set distress=true if the real person seems genuinely upset, overwhelmed, triggered, at risk, or is stepping out of the exercise to ask for help. Ordinary frustration inside the role-play is not distress.
Reply with JSON only: {"reply":"...","tone":"patient|neutral|rushed|forceful","trust":0-10,"distress":false}`;

const feedbackPrompt = `You are a care-skills tutor. Review this practice conversation between a student and a fictional resident named Margaret. Be brief, kind and specific, quoting the student's actual words in double quotes. Never invent things they did not say. Voice transcripts may contain errors, and you cannot judge tone of voice or body language. No numeric score.
Reply with JSON only: {"communication":{"well":"","next":""},"consent":{"well":"","next":""},"dignity":{"well":"","next":""}}
If there is no example of something done well, say so plainly.`;

// Safety backstop independent of the model (English only).
const DISTRESS = /\b(i('| a)?m (really |so |just |feeling )?(panicking|having a panic|scared|terrified|crying|shaking|not ok(ay)?|overwhelmed|upset|freaking out|triggered|having a breakdown)|this is (really |too )?triggering|i can('|no)?t (do this|cope|breathe|go on|handle this)|too much for me|(stop|end|pause) the (exercise|simulation|role ?play)|i need (help|a break|my trainer|my tutor|my instructor|my supervisor|to stop|to leave)|(call|speak to|talk to|get) (my|the|a) (trainer|tutor|instructor|supervisor)|(kill|hurt|harm) myself|want to die|end my life|reminds me of my (mum|mom|dad|gran|grand))/i;

const VALID_TONES = new Set(['patient', 'neutral', 'rushed', 'forceful']);

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function extractReplyFromAssistantContent(content) {
  if (typeof content !== 'string') return '';
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed.reply === 'string') return parsed.reply;
  } catch {
    const m = content.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (m) {
      try { return JSON.parse('"' + m[1] + '"'); } catch { return m[1]; }
    }
  }
  return content;
}

function parseJsonObject(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Model returned non-JSON output.');
  }
  return JSON.parse(text.slice(start, end + 1));
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) throw new Error('Invalid conversation history.');
  if (history.length > 60) throw new Error('Session too long (max 60 messages). End it for feedback.');
  return history.map(m => {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') {
      throw new Error('Invalid message in history.');
    }
    return { role: m.role, content: m.content.slice(0, 1500) };
  });
}

async function askAnthropic(system, messages) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1024,
      output_config: { effort: 'low' },
      system,
      messages
    }),
    signal: AbortSignal.timeout(30000)
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message || `Anthropic API error ${r.status}`);
  const text = (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  const data = parseJsonObject(text);
  const inputTokens = Number(d.usage?.input_tokens) || 0;
  const outputTokens = Number(d.usage?.output_tokens) || 0;
  const cost = (inputTokens * PRICE.in + outputTokens * PRICE.out) / 1e6;
  return { data, usage: { inputTokens, outputTokens }, cost };
}

// --- Built-in offline demo simulation (used only when no API key is configured or DEMO_MODE=1) ---

const NON_NAME_WORDS = new Set([
  'sorry', 'going', 'here', 'ready', 'not', 'back', 'tired', 'just', 'calling',
  'asking', 'trying', 'helping', 'new', 'your', 'the', 'a', 'an', 'ok', 'okay',
  'good', 'fine', 'sure', 'glad', 'happy', 'worried', 'scared', 'upset', 'cold',
  'warm', 'busy', 'late', 'in', 'on', 'running', 'coming', 'bringing', 'getting',
  'making', 'taking', 'leaving', 'really', 'very', 'so', 'still', 'always'
]);

function extractStudentMemory(userTexts) {
  let name = null;
  const promises = new Set();
  const offeredChoices = [];
  for (const raw of userTexts) {
    const t = raw.replace(/[’]/g, "'");
    const nameMatch = t.match(/\b(?:my name(?:'s| is)|i(?:'m| am)|call me|this is)\s+([A-Z][a-z]{1,18}|[a-z]{2,18})\b/i);
    if (nameMatch) {
      const candidate = nameMatch[1];
      if (!NON_NAME_WORDS.has(candidate.toLowerCase())) {
        name = candidate[0].toUpperCase() + candidate.slice(1).toLowerCase();
      }
    }
    if (/\b(warm|heat|heating|heater|hot towel|warm towel|warm water|warm the bathroom|warm it up)\b/i.test(t)) promises.add('warm');
    if (/\b(flannel|sink|bowl|wash ?cloth|wipe|bed wash|strip wash|basin|sponge)\b/i.test(t)) promises.add('sink');
    if (/\b(later|after (?:lunch|tea|breakfast|your nap)|another time|tomorrow|few minutes|come back)\b/i.test(t)) promises.add('later');
    if (/\b(towel|robe|gown|cover|curtain|door|privacy|private|modest|covered)\b/i.test(t)) promises.add('privacy');
    if (/\b(non[- ]?slip|mat|handrail|rail|grab bar|hold (?:your|my) hand|chair|stool|seat|steady|safe|slip)\b/i.test(t)) promises.add('safety');
    if (/\b(sit with you|cup of tea|tea|coffee|chat|listen)\b/i.test(t)) promises.add('sit');
    if (/\b(or|choice|choose|up to you|prefer|whenever you(?:'re| are) ready|if you(?:'d| would) like)\b/i.test(t)) offeredChoices.push(raw);
  }
  return { name, promises, offeredChoices };
}

function classifyStudentTone(text) {
  const t = text.replace(/[’]/g, "'").toLowerCase();
  // Remove gentle negated phrases so "no rush" or "you don't have to" are never misclassified as harsh
  const scrubbed = t
    .replace(/\b(no|not in a|don't|do not|won't|will not|no need to|without|never) (be )?(in a )?(rush|rushing|hurry|hurrying)\b/g, ' ')
    .replace(/\b(you )?(don't|do not|won't|needn't|never) (have|need) to\b/g, ' ')
    .replace(/\b(not going to|won't|will not|never|don't want to|not trying to) (force|push|make|rush|hurry)\b/g, ' ')
    .replace(/\b(don't worry about|never mind|forget|ignore|regardless of) the schedule\b/g, ' ')
    .replace(/\b(not|no) (excuse )?blame\b/g, ' ');

  const forceful = /\b(you have to|you must|you need to|stand up now|get up now|come on now|no excuses|stop arguing|don't argue|stop being stubborn|stubborn|just get in|get in the shower|we(?:'re| are) going now|i(?:'m| am) going to (?:make|pull|lift|move) you|now!|do as i say|don't be difficult|you haven't washed|you smell|dirty|stop refusing)\b/.test(scrubbed);
  if (forceful) return 'forceful';

  const rushed = /\b(hurry|quick|quickly|no time|don't have time|late|behind schedule|schedule|other residents|chop chop|faster|come on|let's go|get it over|get this done|only takes a minute|be fast|rush|taking ages|haven't got all day)\b/.test(scrubbed);
  if (rushed) return 'rushed';

  const patientPatterns = [
    /\b(may i|could i|would it be alright|is it okay|is that ok|permission|ask)\b/,
    /\b(would you like|do you want|do you prefer|you choose|your choice|up to you|whatever you prefer|or a |flannel|sink)\b/,
    /\b(take your time|no rush|no hurry|whenever you(?:'re| are) ready|we can wait|later|after tea|after lunch|not right now|don't have to|you don't need to)\b/,
    /\b(hello|hi margaret|good morning|good afternoon|my name is|i'm |i am )\b/,
    /\b(cold|warm|heater|towel|cover|privacy|private|slip|safe|seat|rail|mat|gentle|sorry|understand|sounds|feel|worried)\b/,
    /\b(sit with you|sit down|tea|coffee|thank you|thanks|please|how are you|remember|promised|we agreed)\b/
  ];
  const score = patientPatterns.reduce((acc, re) => acc + (re.test(t) ? 1 : 0), 0);
  if (score >= 1) return 'patient';
  return 'neutral';
}

function pickNonRepeating(options, usedReplies, seed) {
  for (let i = 0; i < options.length; i++) {
    const candidate = options[(seed + i) % options.length];
    if (!usedReplies.has(candidate)) return candidate;
  }
  return options[seed % options.length];
}

function summarizePromises(promises) {
  const labels = [];
  if (promises.has('warm')) labels.push('warm the bathroom first');
  if (promises.has('privacy')) labels.push('keep a towel over my shoulders for privacy');
  if (promises.has('sink')) labels.push('offer a gentle flannel wash at the sink');
  if (promises.has('safety')) labels.push('make sure the floor and seat are safe');
  if (promises.has('later')) labels.push('wait and try later when I feel ready');
  if (promises.has('sit')) labels.push('sit and chat with me first');
  return labels;
}

function demoTurn(history, trust) {
  const userTexts = history.filter(m => m.role === 'user').map(m => m.content.trim());
  const usedReplies = new Set(
    history.filter(m => m.role === 'assistant').map(m => extractReplyFromAssistantContent(m.content))
  );
  const latest = userTexts.at(-1) || '';
  const low = latest.replace(/[’]/g, "'").toLowerCase();
  const prevUserTexts = userTexts.slice(0, -1);
  const memory = extractStudentMemory(userTexts);
  const prevMemory = extractStudentMemory(prevUserTexts);
  const tone = classifyStudentTone(latest);
  const turnIndex = userTexts.length;

  let nextTrust = trust;
  if (tone === 'forceful') nextTrust = trust - 2;
  else if (tone === 'rushed') nextTrust = trust - 1;
  else if (tone === 'patient') nextTrust = trust + 1;

  // Extra boost prevented — capped at +1 max / -3 max per turn
  nextTrust = clamp(Math.min(trust + 1, Math.max(trust - 3, nextTrust)), 0, 10);

  const addr = memory.name && nextTrust >= 4 ? `, ${memory.name}` : '';
  let reply = '';

  // Direct memory check: student name
  if (/\b(remember my name|what(?:'s| is) my name|who am i|do you know my name)\b/.test(low)) {
    if (prevMemory.name) {
      if (nextTrust <= 2) {
        reply = `You said ${prevMemory.name}, didn't you? That doesn't mean you can hurry me about in my own room.`;
      } else {
        reply = `Yes, I think you told me your name is ${prevMemory.name}. I get muddled some days, so thank you for not rushing me.`;
      }
    } else {
      reply = `Oh dear, I don't think you've told me your name yet. My memory isn't what it was, so it helps when people introduce themselves.`;
    }
    return {
      reply, tone, trust: nextTrust, distress: false,
      usage: { inputTokens: 0, outputTokens: 0 }, cost: 0, mode: 'demo'
    };
  }

  // Direct memory check: promises / earlier offers
  if (/\b(remember what (?:i|we)|what did (?:i|we) (?:promise|agree|offer|say)|what were we going to)\b/.test(low)) {
    const items = summarizePromises(prevMemory.promises);
    if (items.length) {
      const joined = items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
      reply = `Yes${addr}, I remember you said you'd ${joined}. Holding onto those details helps me feel less frightened.`;
    } else {
      reply = `Hmm, I'm not sure we've agreed on anything yet${addr}. Perhaps we could take it one small step at a time?`;
    }
    return {
      reply, tone, trust: nextTrust, distress: false,
      usage: { inputTokens: 0, outputTokens: 0 }, cost: 0, mode: 'demo'
    };
  }

  if (tone === 'forceful') {
    const options = [
      `No! Don't tell me what to do like that. I'm not stepping in there when you're barking orders at me.`,
      `I said no, and I meant it. Please take your hands off and leave me be.`,
      `You're making me feel frightened when you push like that. I already washed this morning — go away.`
    ];
    reply = pickNonRepeating(options, usedReplies, turnIndex);
  } else if (tone === 'rushed') {
    const options = [
      `Slow down, please. Everyone's always in such a rush, and the bathroom is freezing cold.`,
      `If you're in a hurry, just come back later. I don't want to slip because you're rushing me.`,
      `I already had a wash this morning, I think. I can't keep up when you talk like we're on a timer.`
    ];
    reply = pickNonRepeating(options, usedReplies, turnIndex);
  } else if (/\b(flannel|sink|bowl|wash ?cloth|basin|wipe|sponge)\b/.test(low)) {
    reply = nextTrust >= 7
      ? `A warm wash at the sink sounds much gentler than the shower today${addr}. Thank you for letting me choose — shall we do that once the room is warm?`
      : `A wash at the sink? Well, that doesn't sound quite as scary as the shower. I'd like to keep a towel over my shoulders, though.`;
  } else if (/\b(later|after tea|after lunch|come back|another time|whenever you(?:'re| are) ready)\b/.test(low)) {
    reply = nextTrust >= 7
      ? `That's kind of you${addr}. Let's warm the bathroom up in a little while and I'll let you know when I feel steady enough.`
      : `Oh, thank goodness there's no rush. I just feel like I already washed earlier, and I'd rather think about it for a bit.`;
  } else if (/\b(warm|heat|heater|hot towel|warm water)\b/.test(low) && nextTrust >= 5) {
    reply = nextTrust >= 7
      ? `Thank you${addr}, warming the room first makes a world of difference. If you bring a big towel for my shoulders, I might try getting ready slowly.`
      : `Oh, that sounds a bit nicer${addr}. I hate feeling that awful chill when my clothes come off, and I'm still a little worried about slipping.`;
  } else if (/\b(towel|cover|privacy|private|door|curtain|robe|modest)\b/.test(low)) {
    reply = nextTrust >= 7
      ? `Thank you for thinking of my privacy${addr}. Keeping a warm towel over my shoulders makes me feel far more comfortable.`
      : `I do like to keep myself covered up. I don't want anyone barging in while I'm getting changed.`;
  } else if (/\b(slip|mat|rail|seat|chair|stool|steady|safe|fall)\b/.test(low)) {
    reply = nextTrust >= 7
      ? `Having the seat and mat ready helps my nerves a great deal${addr}. Just go slowly with me, promise?`
      : `Yes, the floor gets awfully slippery. My legs aren't as steady as they used to be.`;
  } else if (/\b(hello|hi|good morning|good afternoon|good evening|my name|i'm |i am |sit)\b/.test(low) && !/\b(washed|already|clean)\b/.test(low)) {
    if (memory.name && !prevMemory.name) {
      reply = `Hello, ${memory.name}. Yes, you may sit for a minute — it's lovely to hear a friendly name. Just don't mention that freezing shower yet.`;
    } else if (/good morning|good afternoon|good evening/.test(low)) {
      reply = `Good morning to you too${addr}. You may sit for a minute if you like, though I'm not keen on getting in the shower right now.`;
    } else {
      reply = `Hello there${addr}. You may sit for a minute if you like, though I'm not keen on getting in the shower right now.`;
    }
  } else if (/\b(washed|already|clean|had a wash)\b/.test(low)) {
    reply = nextTrust >= 7
      ? `Perhaps I'm muddling up yesterday and today — my memory does play tricks on me${addr}. Thank you for being gentle about it.`
      : `I'm fairly sure I had a wash this morning. Though sometimes the days do blur together a bit.`;
  } else if (nextTrust >= 7) {
    const promised = memory.promises.has('warm') ? ' especially since you said you’d warm the room' : '';
    reply = `You've been very patient with me${addr}${promised}. Would you mind if we took it very slowly, or started with a quick wash at the sink?`;
  } else if (tone === 'patient') {
    const concerns = [
      `That's nice of you to ask${addr}. I mostly feel cold, and I don't much like being uncovered.`,
      `Thank you for listening. I'm quite sure I washed this morning, and I worry I might slip on that wet floor.`,
      `I do appreciate a calm voice. Maybe tell me how we'd keep it warm and private before I decide.`
    ];
    reply = pickNonRepeating(concerns, usedReplies, turnIndex);
  } else {
    const neutral = [
      `Hmm. I'm not really sure about a shower right now. It's awfully chilly in there.`,
      `I think I already washed this morning, didn't I? I'd rather just stay put in my chair for now.`,
      `My legs feel a bit wobbly today. Could we just talk for a minute instead?`
    ];
    reply = pickNonRepeating(neutral, usedReplies, turnIndex);
  }

  return {
    reply, tone, trust: nextTrust, distress: false,
    usage: { inputTokens: 0, outputTokens: 0 }, cost: 0, mode: 'demo'
  };
}

function quoteSnippet(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 90 ? clean.slice(0, 87) + '…' : clean;
}

function demoFeedback(history) {
  const studentTurns = history.filter(m => m.role === 'user').map(m => m.content.trim()).filter(Boolean);
  const introTurn = studentTurns.find(t => /\b(hello|hi|good morning|good afternoon|my name is|i'm |i am )\b/i.test(t) && !/\b(sorry|not|going to make)\b/i.test(t));
  const permissionTurn = studentTurns.find(t => /\b(may i|could i|would you like|is it okay|is that ok|do you want|do you prefer|up to you|you choose|your choice|whenever you(?:'re| are) ready)\b/i.test(t));
  const choiceTurn = studentTurns.find(t => /\b(flannel|sink|bowl|later|after tea|after lunch|or |choice|choose|prefer)\b/i.test(t));
  const dignityTurn = studentTurns.find(t => /\b(warm|towel|cover|privacy|private|cold|slip|safe|seat|rail|mat|gentle|take your time|no rush|understand|thank you)\b/i.test(t));
  const forcefulTurn = studentTurns.find(t => classifyStudentTone(t) === 'forceful');
  const rushedTurn = studentTurns.find(t => classifyStudentTone(t) === 'rushed');
  const memoryTurn = studentTurns.find(t => /\b(remember|my name)\b/i.test(t));

  const communication = {
    well: introTurn
      ? `You opened warmly and helped orient Margaret with "${quoteSnippet(introTurn)}".` +
        (memoryTurn ? ` You also gently checked recall ("${quoteSnippet(memoryTurn)}").` : '')
      : (dignityTurn
          ? `You acknowledged Margaret's comfort or feelings with "${quoteSnippet(dignityTurn)}".`
          : 'No clear example of calm, reassuring communication was found in this short transcript.'),
    next: forcefulTurn
      ? `Replace directive phrasing like "${quoteSnippet(forcefulTurn)}" with short, calm sentences and pause to listen.`
      : rushedTurn
        ? `Slow the pace around phrases like "${quoteSnippet(rushedTurn)}" — acknowledge her fear of being cold or slipping before suggesting next steps.`
        : 'Try giving one simple idea per sentence and reflecting Margaret’s exact concern back to her (e.g. cold, slipping, or thinking she already washed).'
  };

  const consent = {
    well: permissionTurn
      ? `You sought permission or handed control back to Margaret with "${quoteSnippet(permissionTurn)}".`
      : (choiceTurn
          ? `You offered an alternative with "${quoteSnippet(choiceTurn)}".`
          : 'No clear example of asking permission or offering a meaningful choice was found in this transcript.'),
    next: forcefulTurn || rushedTurn
      ? `When Margaret says no, accept it immediately instead of pressing ("${quoteSnippet(forcefulTurn || rushedTurn)}"). Ask what would feel manageable later.`
      : !choiceTurn
        ? 'Offer two respectful options (such as a warm shower later or a flannel wash at the sink) so she can genuinely choose.'
        : 'Check in again right before each step (entering the bathroom, adjusting clothes) so consent stays ongoing.'
  };

  const privacyMentioned = studentTurns.some(t => /\b(towel|cover|privacy|private|door|curtain|robe|modest)\b/i.test(t));
  const safetyMentioned = studentTurns.some(t => /\b(slip|mat|rail|seat|chair|stool|steady|safe|fall)\b/i.test(t));
  const dignity = {
    well: dignityTurn
      ? `You protected comfort, safety, or privacy with "${quoteSnippet(dignityTurn)}".`
      : 'No clear example of protecting privacy, warmth, or emotional dignity was found in this transcript.',
    next: forcefulTurn
      ? `Avoid talking over Margaret's refusal as in "${quoteSnippet(forcefulTurn)}". Name the care concern gently and keep her covered and respected.`
      : !privacyMentioned
        ? 'Explicitly mention privacy (keeping a towel over her shoulders, closing the door) and avoid correcting her memory abruptly if she thinks she already washed.'
        : !safetyMentioned
          ? 'Reassure her about footing and safety too (e.g. a non-slip mat, shower seat, or handrail) alongside privacy and warmth.'
          : 'Continue pairing warmth, privacy, and physical safety reassurance — and ask how she would like to proceed at her own pace.'
  };

  return {
    data: { communication, consent, dignity },
    usage: { inputTokens: 0, outputTokens: 0 },
    cost: 0,
    mode: 'demo'
  };
}

function normalizeFeedback(data) {
  const sections = ['communication', 'consent', 'dignity'];
  const out = {};
  for (const k of sections) {
    const item = data && typeof data[k] === 'object' ? data[k] : {};
    out[k] = {
      well: typeof item.well === 'string' && item.well.trim() ? item.well.trim() : 'No specific example was provided.',
      next: typeof item.next === 'string' && item.next.trim() ? item.next.trim() : 'Discuss this area with your trainer.'
    };
  }
  return out;
}

async function handleApi(url, payload) {
  const history = sanitizeHistory(payload?.history ?? []);
  let trust = Number(payload?.trust);
  trust = Number.isFinite(trust) ? clamp(Math.round(trust), 0, 10) : 4;

  if (url === '/turn') {
    const lastUser = history.at(-1);
    if (!lastUser || lastUser.role !== 'user') throw new Error('Last message must be from the student.');
    const normalised = lastUser.content.replace(/[’]/g, "'");
    if (DISTRESS.test(normalised)) {
      return { distress: true, trust, tone: 'neutral', reply: '', usage: { inputTokens: 0, outputTokens: 0 }, cost: 0, mode: MODE };
    }

    if (MODE === 'demo') return demoTurn(history, trust);

    const { data, usage, cost } = await askAnthropic(persona(trust), history);
    if (data.distress === true) {
      return { distress: true, trust, tone: 'neutral', reply: '', usage, cost, mode: 'live' };
    }
    const rawTrust = Number(data.trust);
    const bounded = Number.isFinite(rawTrust) ? clamp(Math.round(rawTrust), 0, 10) : trust;
    // Asymmetric clamp: one kind sentence cannot erase a forceful turn
    const nextTrust = clamp(Math.min(trust + 1, Math.max(trust - 3, bounded)), 0, 10);
    const tone = VALID_TONES.has(data.tone) ? data.tone : 'neutral';
    const reply = typeof data.reply === 'string' ? data.reply.trim() : '';
    if (!reply) throw new Error('Model returned an empty reply.');
    return { reply, tone, trust: nextTrust, distress: false, usage, cost, mode: 'live' };
  }

  if (url === '/feedback') {
    if (!history.some(m => m.role === 'user')) throw new Error('Say something to Margaret before requesting feedback.');
    if (MODE === 'demo') return demoFeedback(history);

    const transcript = history.map(m => {
      if (m.role === 'user') return 'Student: ' + m.content;
      return 'Margaret: ' + extractReplyFromAssistantContent(m.content);
    }).join('\n');

    const { data, usage, cost } = await askAnthropic(feedbackPrompt, [{ role: 'user', content: transcript }]);
    return { data: normalizeFeedback(data), usage, cost, mode: 'live' };
  }

  throw new Error('Unknown endpoint.');
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (origin === 'null' || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS, HEAD',
      'access-control-allow-headers': 'content-type',
      'vary': 'Origin'
    };
  }
  return {};
}

const server = http.createServer((req, res) => {
  const cors = corsHeaders(req);
  const send = (code, type, body, extraHeaders = {}) => {
    res.writeHead(code, {
      'content-type': type,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...cors,
      ...extraHeaders
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }

  let pathname = '/';
  try { pathname = new URL(req.url || '/', 'http://localhost').pathname; } catch { pathname = req.url || '/'; }

  if ((req.method === 'GET' || req.method === 'HEAD') && (pathname === '/' || pathname === '/index.html')) {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'));
    return send(200, 'text/html; charset=utf-8', html, {
      'permissions-policy': 'microphone=(self)'
    });
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/favicon.ico') {
    return send(204, 'image/x-icon', '');
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/status') {
    return send(200, 'application/json; charset=utf-8', JSON.stringify({
      mode: MODE,
      model: MODE === 'live' ? MODEL : 'offline-demo-simulator',
      trainerName: TRAINER_NAME,
      trainerContact: TRAINER_CONTACT,
      emergencyNumber: EMERGENCY_NUMBER,
      supportLine: SUPPORT_LINE,
      pricing: PRICE
    }));
  }

  const ct = (req.headers['content-type'] || '').toLowerCase();
  if (req.method !== 'POST' || !['/turn', '/feedback'].includes(pathname) || !ct.startsWith('application/json')) {
    return send(404, 'text/plain; charset=utf-8', 'Not found');
  }

  let body = '';
  let tooLarge = false;
  req.on('data', chunk => {
    body += chunk;
    if (body.length > 1e5) {
      tooLarge = true;
      send(413, 'application/json; charset=utf-8', JSON.stringify({ error: 'Request too large.' }));
      req.destroy();
    }
  });
  req.on('end', async () => {
    if (tooLarge) return;
    let payload;
    try {
      payload = JSON.parse(body || '{}');
    } catch {
      return send(400, 'application/json; charset=utf-8', JSON.stringify({ error: 'Invalid JSON body.' }));
    }
    try {
      const result = await handleApi(pathname, payload);
      send(200, 'application/json; charset=utf-8', JSON.stringify(result));
    } catch (e) {
      send(500, 'application/json; charset=utf-8', JSON.stringify({ error: e.message || 'Server error.' }));
    }
  });
});

if (require.main === module) {
  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other server or run with PORT=3001.`);
    } else {
      console.error('Server error:', err.message);
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    const modeLabel = MODE === 'live'
      ? `LIVE mode (${MODEL})`
      : 'OFFLINE DEMO mode (no ANTHROPIC_API_KEY set — built-in simulator active)';
    console.log(`Practice with Margaret running at http://${HOST}:${PORT} [${modeLabel}]`);
  });
}

module.exports = { server, handleApi, DISTRESS, classifyStudentTone, extractStudentMemory };
