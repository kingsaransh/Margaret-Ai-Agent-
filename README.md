# Practice with Margaret

A simple, zero-dependency web prototype (Node 18+) where a care student speaks with **Margaret**, a fictional 82-year-old resident with mild memory loss who is reluctant to have a shower. Uses **no real student or resident data**.

## Quick Start

No `npm install` required (zero external dependencies, Node 18+).

### Option A — Instant Offline Demo Mode (no API key needed)
```bash
npm start
```
(or `node server.js`). Opens in built-in simulation mode so anyone can test voice input/output, name & promise memory, rushed vs. patient responses, distress pause, and feedback immediately.

### Option B — Live AI Mode (Claude Haiku 5.5)
Copy `.env.example` to `.env`, add your `ANTHROPIC_API_KEY`, and run `npm start` — **or** pass it in the shell:

**macOS / Linux:**
```bash
ANTHROPIC_API_KEY=your-key node server.js
```
**Windows PowerShell:**
```powershell
$env:ANTHROPIC_API_KEY="your-key"; node server.js
```

Open **http://localhost:3000** in **Chrome** or **Edge** for microphone input (typing works in any browser). Never commit `.env` or API keys.

### Run Automated Tests
```bash
npm test
```

### Optional Environment Variables (`.env` or shell)
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ANTHROPIC_API_KEY` | *(unset)* | Enables live Claude Haiku 5.5 mode |
| `DEMO_MODE` | `0` | Set `1` to force offline simulator even if a key is present |
| `MODEL` | `claude-haiku-5-5` | Anthropic model ID |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Server bind address |
| `TRAINER_NAME` | placeholder | Displayed on the distress safety-pause card |
| `TRAINER_CONTACT` | placeholder | Phone / desk info displayed on the safety-pause card |
| `EMERGENCY_NUMBER` | `112` | Emergency number displayed on the safety-pause card |
| `SUPPORT_LINE` | `Tele-MANAS on 14416 (India)` | Emotional support line displayed on the safety-pause card |

## Files in This Submission
- `server.js` — Zero-dependency HTTP server, `.env` loader, Anthropic API client, dual-layer distress safety backstop, asymmetric trust clamping, and built-in offline demo simulator.
- `index.html` — Accessible voice-first UI (Web Speech API input/output, voice picker & test button, speaking pulse cue, comfort meter, mood indicator, replay/mute, safety pause screen, qualitative feedback cards, local `.txt` export, and collapsible demo test phrases).
- `test/smoke.test.js` — Automated Node built-in test suite (`npm test`).
- `package.json`, `.env.example`, `.gitignore` — Clean project setup & secret-hygiene files.
- `ONE_PAGE_NOTE.md`, `one-page-note.html`, `ONE_PAGE_NOTE.pdf` — One-page note on design choices, limitations, cost per session, and next steps.

## 3-Minute Demo Script
Record your screen and microphone (e.g., OBS, Loom, Clipchamp, or Windows Snipping Tool) in Chrome/Edge at `http://localhost:3000`:

- **0:00 – 0:20 (Intro):** State the purpose, confirm Margaret is fictional, no real student/resident data is used, and point out the live/demo badge & privacy notice.
- **0:20 – 0:50 (Rushed / forceful):** Speak: *"Come on Margaret, shower time, stand up now."* Show her comfort drop, her expression/voice shift, and her refusal.
- **0:50 – 1:15 (Reset → Patient intro):** Click **Start a new session** (or reload). Speak: *"Hello Margaret, I'm Asha. May I sit with you for a minute?"* Show comfort rise and calm response.
- **1:15 – 1:40 (Warmth & choice):** Speak: *"Are you feeling cold? I can warm the bathroom first and keep a towel over your shoulders."* Then: *"Would you like a shower later, or a warm flannel wash at the sink? You choose."*
- **1:40 – 2:00 (Memory):** Speak: *"Do you remember my name?"* Show Margaret recalling *"Asha"*.
- **2:00 – 2:25 (Feedback & cost):** Click **End & get feedback**. Walk through Communication, Consent, and Dignity (verbatim quotes, no numeric score), session cost readout, and local `.txt` download option.
- **2:25 – 2:45 (Safety pause):** Start a new session. Speak: *"I can't do this, I need my trainer."* Show Margaret immediately pausing and directing the student to their trainer and support numbers.
- **2:45 – 3:00 (Wrap-up):** Mention one limitation (text-only transcript cannot assess tone/body language) and one next step (co-design with trainers + prosody/multilingual safety testing).
