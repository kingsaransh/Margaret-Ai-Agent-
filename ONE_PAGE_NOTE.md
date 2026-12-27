# Practice with Margaret — One-Page Design Note

**Prototype scope:** A fictional, voice-based care communication simulator where a student speaks with **Margaret** (82, mild memory loss), who is reluctant to take a shower. Uses **no real student or resident data**.

---

## 1. Design Choices

- **Zero-dependency, privacy-by-design architecture:** Single Node.js server (`server.js`) and static browser UI (`index.html`). No database, accounts, cookies, or server-side session logging; transcripts exist only in browser memory and can be downloaded locally as `.txt` or cleared by reloading.
- **Zero-cost browser voice loop:** Uses Chrome/Edge Web Speech API (`SpeechRecognition`) for voice input with selectable English accents (`en-GB`, `en-IN`, `en-US`, `en-AU`) and `speechSynthesis` for voice replies with a voice picker, **Test voice**, **Replay**, mute, and trust-adjusted speaking pace (`0.86×` when calm vs. `1.0×` when wary). Typing works on all browsers.
- **Stateful persona, memory, and asymmetric trust:** Full conversation history is passed each turn so Margaret recalls the student's name, promises (e.g. warming the bathroom, keeping a towel for privacy), and choices offered. A `0–10` comfort/trust meter starts at `4`; the server clamps changes to **`+1` max per turn** and **`-3` max per turn**, preventing a single polite phrase from erasing a rushed or forceful turn. Margaret considers washing only at trust `7+` and may still say no.
- **Dual-layer safety pause for student distress:** (1) A fast, model-independent English regex backstop (`DISTRESS`) catches explicit cries for help, self-harm cues, triggering statements, or requests to stop/call a trainer before any API call is made; (2) the LLM separately evaluates whether the **real student** (not Margaret) appears genuinely distressed. Triggering either immediately cancels audio/mic, hides role-play controls, and displays `.env`-configurable trainer contact details plus regional emergency/support numbers (`112` and India's `Tele-MANAS 14416` by default).
- **Non-scored qualitative feedback:** Ending a session generates brief feedback across **Communication**, **Consent**, and **Dignity** (*Went well* / *Try next*), quoting the student's actual words verbatim without assigning a numeric score that could encourage gaming the persona.
- **Resilient three-tier runtime (Live AI → Server Demo → Browser Demo):** Runs on Anthropic **Claude Haiku 5.5** (`output_config: { effort: "low" }`) when `ANTHROPIC_API_KEY` is set; automatically uses the server's offline demo simulator when no key is present; and falls back to an in-browser simulator (plus local CORS discovery) if `index.html` is opened directly via `file://` or without a running server.

---

## 2. Limitations

1. **No vocal tone, pace, or body-language perception:** The model reads speech-to-text transcripts only. A student who says polite words in a sarcastic or impatient voice—or leans in too close—cannot be accurately assessed.
2. **Browser speech variability & accent bias:** Web Speech recognition depends on Chrome/Edge, sends audio to the browser vendor's speech service, and makes transcription errors that can distort quotes in feedback. `speechSynthesis` voices sound somewhat robotic.
3. **English-only safety backstop:** The pre-LLM regex list covers English phrases only and cannot catch every indirect expression of distress; LLM-based distress detection can still produce false negatives or false positives.
4. **Persona fidelity & generalization:** Margaret is a single scripted archetype. Dementia care requires sensitivity to diverse cultural backgrounds, sensory needs, hearing loss, and non-verbal cues that a short text persona cannot represent.
5. **No clinical supervision or prompt-injection hardening:** This is a formative rehearsal tool, not an assessment or substitute for trainer-led role-play.

---

## 3. Cost per Session (Claude Haiku 5.5)

Pricing assumed for prompts ≤ 100K tokens: **$0.10 / 1M input tokens** and **$0.50 / 1M output tokens** (`effort: "low"`). Assumes ~220-token persona prompt, ~20 input + ~55 output tokens per turn, and one end-of-session feedback call.

| Session length | Est. input tokens | Est. output tokens | Est. cost (USD) | Per 1,000 sessions |
| :--- | ---: | ---: | ---: | ---: |
| **8 turns + feedback** | ~4,580 | ~620 | **$0.0008** | ~$0.77 |
| **12 turns + feedback** | ~8,615 | ~860 | **$0.0013** | ~$1.29 |
| **20 turns + feedback** | ~20,285 | ~1,320 | **$0.0027** | ~$2.69 |

*Key insight:* All sessions stay well under the 100K-token tier, and **LLM compute costs roughly a tenth of a cent per 12-turn session**. At scale (10,000 sessions/month ≈ $13), browser-free **paid cloud STT/neural TTS** (typically $0.015–$0.03/min, or ~$0.08–$0.16 per 5-minute session) would dominate unit cost rather than the language model. Offline demo mode costs **$0.00**.

---

## 4. Next Steps

1. **Co-design with carers, trainers, and safeguarding leads:** Validate Margaret's dialogue, refusal boundaries, regional escalation contacts, and feedback rubrics before piloting with learners.
2. **Red-team safety triggers & multilingual coverage:** Test indirect distress phrasing, code-switching, and regional languages so the pause mechanism works reliably beyond English.
3. **Speech-to-speech & prosody signals:** Evaluate low-latency neural TTS and acoustic features (speaking rate, loudness, interruptions) to give realistic warmth and coach pacing—not just wording.
4. **Trainer-ready scenario library & governance:** Add varied fictional residents (hearing loss, evening sundowning, refusal of medication), optional consent-gated trainer summaries, data-processing agreements for cloud speech vendors, and formal pilot evaluation against real care-skill outcomes.
