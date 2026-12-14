import { TargetChannel } from '../types';
import { secureFetch } from './api';
import { cleanDonorAdverts, cyrillicToLatinUzbek, latinToCyrillicUzbek, normalizeSentenceCaps } from './transliterate';

const DEFAULT_GEMINI_API_KEY = '';

export function getGeminiApiKey(): string {
  return (
    localStorage.getItem('desk_gemini_api_key') ||
    (import.meta as any).env?.VITE_GEMINI_API_KEY ||
    DEFAULT_GEMINI_API_KEY
  );
}

export function setGeminiApiKey(key: string): void {
  if (key) {
    localStorage.setItem('desk_gemini_api_key', key.trim());
  } else {
    localStorage.removeItem('desk_gemini_api_key');
  }
}

// Strip emojis from string
export function removeEmojis(str: string): string {
  return str
    .replace(/[\u{1F600}-\u{1F64F}]/gu, '')
    .replace(/[\u{1F300}-\u{1F5FF}]/gu, '')
    .replace(/[\u{1F680}-\u{1F6FF}]/gu, '')
    .replace(/[\u{1F700}-\u{1F77F}]/gu, '')
    .replace(/[\u{1F780}-\u{1F7FF}]/gu, '')
    .replace(/[\u{1F800}-\u{1F8FF}]/gu, '')
    .replace(/[\u{1F900}-\u{1F9FF}]/gu, '')
    .replace(/[\u{1FA00}-\u{1FA6F}]/gu, '')
    .replace(/[\u{1FA70}-\u{1FAFF}]/gu, '')
    .replace(/[\u{2600}-\u{26FF}]/gu, '')
    .replace(/[\u{2700}-\u{27BF}]/gu, '')
    .replace(/[\u{FE00}-\u{FE0F}]/gu, '')
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[☄️⚡️💥🔥✨🌟⭐️💫❗️⚠️🚀📢🔴🟢🔵✅❌]/g, '')
    .trim();
}

export type RewriteTargetScript = 'uz-lat' | 'uz-cyr' | 'ru' | 'auto';

export interface RewriteParams {
  text: string;
  channel: TargetChannel;
  targetScript?: RewriteTargetScript;
}

export async function rewriteWithGemini({ text, channel, targetScript = 'uz-lat' }: RewriteParams): Promise<string> {
  if (!text || !text.trim()) return '';

  const signatureClean = (channel.signature || channel.username || '')
    .replace(/^[👉\s\-_•:]+/, '')
    .trim();

  // Tier 1: Try backend route if running
  try {
    const res = await secureFetch('/api/rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        text,
        targetChannel: channel.id,
        channelName: channel.name,
        channelUsername: channel.username,
        customInstructions: channel.stylePrompt,
        signature: channel.signature,
        targetScript,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = await res.json();
      if (data.rewrittenText) {
        return removeEmojis(data.rewrittenText);
      }
    }
  } catch (e) {
    // Backend offline / static Firebase Hosting: fall through to Tier 2
  }

  // Tier 2: Free Tier Flash-Lite models (zero billing cost / highest free limits)
  const apiKey = getGeminiApiKey();
  const models = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];

  let scriptInstructions = '';
  if (targetScript === 'uz-lat') {
    scriptInstructions = `ТЕЛ ВА АЛИФБО ТАЛАБИ (МУҲИМ):
- Матнни ЎЗБЕК ТИЛИДА ЛОТИН алифбосида (O‘zbek lotin alifbosi: o‘, g‘, sh, ch) ёзинг!
- Агар асл матн рус тилида бўлса, уни ўзбек тилига профессионал журналистик таржима қилиб, ЛОТИНДА ёзинг (RU -> UZ Lotin).
- Агар асл матн ўзбекча кириллда бўлса, уни лотин алифбосига тўлиқ ўгириб рерайт қилинг.`;
  } else if (targetScript === 'uz-cyr') {
    scriptInstructions = `ТЕЛ ВА АЛИФБО ТАЛАБИ (МУҲИМ):
- Матнни ЎЗБЕК ТИЛИДА КИРИЛЛ алифбосида (Ўзбек кирилл алифбоси: ў, ғ, қ, ҳ, ш, ч) ёзинг!
- Агар асл матн рус тилида бўлса, уни ўзбек тилига таржима қилиб, КИРИЛЛДА ёзинг (RU -> UZ Кирилл).
- Агар асл матн лотин алифбосида бўлса, кирилл алифбосига ўгириб рерайт қилинг.`;
  } else if (targetScript === 'ru') {
    scriptInstructions = `ТРЕБОВАНИЯ К ЯЗЫКУ (ВАЖНО):
- Напишите публикацию исключительно на РУССКОМ ЯЗЫКЕ в профессиональном новостном стиле.
- Если исходный текст на узбекском языке (латиница или кириллица), переведите его на грамотный литературный русский язык (UZ -> RU).`;
  } else {
    scriptInstructions = `ТЕЛ ВА АЛИФБО ТАЛАБИ:
- Матнни «${channel.name}» каналига мос ўзбек лотин алифбосида тайёрланг. Агар рус тилида бўлса, ўзбекчага таржима қилинг.`;
  }

  const prompt = `Сиз — Telegram учун профессионал муҳаррир ва журналистсиз.
Сизга донор каналдан олинган янгилик матни берилади. Ушбу матнни «${channel.name}» канали учун қайта ишлаб (рерайт ва керак бўлса таржима қилиб) ёзиб беринг.

МУҲИМ ҚОИДАЛАР ВА ТАЛАБЛАР:
1. ЭНГ АСОСИЙ ҚОИДА: МАТНДА ҲЕЧ ҚАНДАЙ СМАЙЛИКЛАР ВА ЭМОДЗИЛАР ИШЛАТИЛМАСИН! (ZERO EMOJIS! Мутлақо эмодзисиз бўлиши шарт!).
2. ${scriptInstructions}
3. Услуб талаби: ${channel.stylePrompt || 'Тезкор, холис ва аниқ журналистик услуб.'}
4. Биринчи қатор — қисқа ва диққатни тортадиган сарлавҳа бўлсин.
5. Матнни 2-3 та мантиқий ва ўқишли хатбошиларга бўлинг.
6. Матн сўнгида фақатгина каналнинг имзоси бўлсин:
${signatureClean}

АСЛ МАТН:
${text}

Фақат тайёр янгилик матнини қайтаринг. Ортиқча шарҳ, саломлашиш ёки изоҳлар ёзманг.`;

  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18000),
        body: JSON.stringify({
          contents: [
            {
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 2048,
          },
        }),
      });

      if (!res.ok) {
        console.warn(`Model ${model} returned ${res.status}`);
        continue;
      }

      const data = await res.json();
      const candidateText = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (candidateText && candidateText.trim()) {
        let result = candidateText.trim();
        // Enforce zero emoji
        result = removeEmojis(result);

        // Ensure signature is present at the end
        if (signatureClean && !result.includes(signatureClean)) {
          result = `${result}\n\n${signatureClean}`;
        }
        return result;
      }
    } catch (err) {
      console.warn(`Gemini call failed on ${model}:`, err);
    }
  }

  // Tier 3: Resilient Zero-Token Fallback - Smart journalistic formatter (100% reliable, zero API cost)
  try {
    const cleaned = cleanDonorAdverts(text);
    let transformed = cleaned;

    if (targetScript === 'uz-cyr') {
      transformed = latinToCyrillicUzbek(cleaned);
    } else if (targetScript === 'uz-lat' || targetScript === 'auto') {
      transformed = cyrillicToLatinUzbek(cleaned);
    }

    transformed = removeEmojis(normalizeSentenceCaps(transformed));

    const paragraphs = transformed
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (paragraphs.length > 0) {
      let title = paragraphs[0];
      if (!title.startsWith('<b>')) {
        title = `<b>${title}</b>`;
      }
      paragraphs[0] = title;
    }
    const formatted = paragraphs.join('\n\n');
    return signatureClean ? `${formatted}\n\n${signatureClean}` : formatted;
  } catch {
    return text;
  }
}


