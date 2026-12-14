# TelePulse — Open-Source AI Newsroom & Telegram Editorial Desk

**TelePulse** is a self-hosted web newsroom console for Telegram media editors. It ingests public source channels (`t.me/s/<channel>`), cleans promotional noise, performs fact-preserving editorial rewriting and Cyrillic-to-Uzbek-Latin transliteration with **Google Gemini**, and schedules or publishes posts via the Telegram Bot API.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4 (responsive desktop & 375px mobile UI, Dark/Light mode)
- **Backend:** Node.js 20+, Express (`server.ts`) with timing-safe session authentication, rate limiting, and post scheduler
- **AI Engine:** Google Gemini API (`GEMINI_API_KEY`) for style-guided editorial rewriting (Analytical vs. Breaking News profiles)

## Getting Started

```bash
npm install
cp .env.example .env
```

Configure `.env`:
- `GEMINI_API_KEY` — your Google AI Studio API key
- `ADMIN_USERNAME` — dashboard login (default: `admin`)
- `ADMIN_PASSWORD` — dashboard password (minimum 10 characters)
- `SESSION_SECRET` — random 32+ character secret for session signing

Run in development:
```bash
npm run dev
```

Open `http://localhost:3000`, sign in, and add your Telegram Bot token in **Settings**.

## License

MIT
