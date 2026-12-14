/**
 * Clean offline transliterator for Uzbek Cyrillic to Uzbek Latin (O‘zbek lotin alifbosi).
 * Correctly handles:
 * - Ў / ў -> O‘ / o‘
 * - Ғ / ғ -> G‘ / g‘
 * - Ш / ш -> Sh / sh
 * - Ч / ч -> Ch / ch
 * - Ц / ц -> Ts / ts / s
 * - Е / е -> Ye / e
 * - Ё / ё -> Yo / yo
 * - Ю / ю -> Yu / yu
 * - Я / я -> Ya / ya
 * - Ъ / ъ -> ’ (apostrophe / tutuq belgisi)
 */

export function cyrillicToLatinUzbek(text: string): string {
  if (!text) return '';

  const charMap: Record<string, string> = {
    'А': 'A', 'а': 'a',
    'Б': 'B', 'б': 'b',
    'В': 'V', 'в': 'v',
    'Г': 'G', 'г': 'g',
    'Д': 'D', 'д': 'd',
    'Ё': 'Yo', 'ё': 'yo',
    'Ж': 'J', 'ж': 'j',
    'З': 'Z', 'з': 'z',
    'И': 'I', 'и': 'i',
    'Й': 'Y', 'й': 'y',
    'К': 'K', 'к': 'k',
    'Л': 'L', 'л': 'l',
    'М': 'M', 'м': 'm',
    'Н': 'N', 'н': 'n',
    'О': 'O', 'о': 'o',
    'П': 'P', 'п': 'p',
    'Р': 'R', 'р': 'r',
    'С': 'S', 'с': 's',
    'Т': 'T', 'т': 't',
    'У': 'U', 'у': 'u',
    'Ф': 'F', 'ф': 'f',
    'Х': 'X', 'х': 'x',
    'Ц': 'Ts', 'ц': 'ts',
    'Ч': 'Ch', 'ч': 'ch',
    'Ш': 'Sh', 'ш': 'sh',
    'Щ': 'Sh', 'щ': 'sh',
    'Ъ': '’', 'ъ': '’',
    'Ы': 'I', 'ы': 'i',
    'Ь': '', 'ь': '',
    'Э': 'E', 'э': 'e',
    'Ю': 'Yu', 'ю': 'yu',
    'Я': 'Ya', 'я': 'ya',
    'Ў': 'O‘', 'ў': 'o‘',
    'Ғ': 'G‘', 'ғ': 'g‘',
    'Қ': 'Q', 'қ': 'q',
    'Ҳ': 'H', 'ҳ': 'h',
  };

  let result = text.replace(/(^|[\s\n.,!?;:«»"()\[\]])Е/g, '$1Ye');
  result = result.replace(/(^|[\s\n.,!?;:«»"()\[\]])е/g, '$1ye');
  result = result.replace(/Е/g, 'E');
  result = result.replace(/е/g, 'e');

  return result
    .split('')
    .map(c => charMap[c] !== undefined ? charMap[c] : c)
    .join('');
}

/**
 * Clean offline transliterator for Uzbek Latin to Uzbek Cyrillic (Ўзбек кирилл алифбоси).
 */
export function latinToCyrillicUzbek(text: string): string {
  if (!text) return '';
  let res = text;

  // Handle compound letters first
  const compounds: [RegExp, string][] = [
    [/O[‘`'’]/g, 'Ў'],
    [/o[‘`'’]/g, 'ў'],
    [/G[‘`'’]/g, 'Ғ'],
    [/g[‘`'’]/g, 'ғ'],
    [/Sh/g, 'Ш'],
    [/sh/g, 'ш'],
    [/SH/g, 'Ш'],
    [/Ch/g, 'Ч'],
    [/ch/g, 'ч'],
    [/CH/g, 'Ч'],
    [/Yo/g, 'Ё'],
    [/yo/g, 'ё'],
    [/YO/g, 'Ё'],
    [/Yu/g, 'Ю'],
    [/yu/g, 'ю'],
    [/YU/g, 'Ю'],
    [/Ya/g, 'Я'],
    [/ya/g, 'я'],
    [/YA/g, 'Я'],
    [/Ye/g, 'Е'],
    [/ye/g, 'е'],
    [/YE/g, 'Е'],
    [/Ts/g, 'Ц'],
    [/ts/g, 'ц'],
    [/TS/g, 'Ц'],
  ];

  for (const [re, rep] of compounds) {
    res = res.replace(re, rep);
  }

  // Handle initial E vs E: at word start or after spaces/punctuation, E -> Э
  res = res.replace(/(^|[\s\n.,!?;:«»"()\[\]])E/g, '$1Э');
  res = res.replace(/(^|[\s\n.,!?;:«»"()\[\]])e/g, '$1э');

  const singleMap: Record<string, string> = {
    'A': 'А', 'a': 'а',
    'B': 'Б', 'b': 'б',
    'V': 'В', 'v': 'в',
    'G': 'Г', 'g': 'г',
    'D': 'Д', 'd': 'д',
    'E': 'Е', 'e': 'е',
    'J': 'Ж', 'j': 'ж',
    'Z': 'З', 'z': 'з',
    'I': 'И', 'i': 'и',
    'Y': 'Й', 'y': 'й',
    'K': 'К', 'k': 'к',
    'L': 'Л', 'l': 'л',
    'M': 'М', 'm': 'м',
    'N': 'Н', 'n': 'н',
    'O': 'О', 'o': 'о',
    'P': 'П', 'p': 'п',
    'R': 'Р', 'r': 'р',
    'S': 'С', 's': 'с',
    'T': 'Т', 't': 'т',
    'U': 'У', 'u': 'у',
    'F': 'Ф', 'f': 'ф',
    'X': 'Х', 'x': 'х',
    'Q': 'Қ', 'q': 'қ',
    'H': 'Ҳ', 'h': 'ҳ',
    '’': 'ъ', "'": 'ъ', '`': 'ъ',
  };

  return res
    .split('')
    .map((c) => (singleMap[c] !== undefined ? singleMap[c] : c))
    .join('');
}

/**
 * Automatically detects whether text is mostly Cyrillic or Latin and toggles it
 */
export function toggleUzbekScript(text: string): { text: string; targetScript: 'uz-lat' | 'uz-cyr' } {
  if (!text) return { text: '', targetScript: 'uz-lat' };
  const cyrillicCount = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const latinCount = (text.match(/[a-zA-Z]/g) || []).length;

  if (cyrillicCount >= latinCount) {
    return { text: cyrillicToLatinUzbek(text), targetScript: 'uz-lat' };
  } else {
    return { text: latinToCyrillicUzbek(text), targetScript: 'uz-cyr' };
  }
}

/**
 * Removes all emojis and decorative symbols from text.
 */
export function removeAllEmojis(text: string): string {
  if (!text) return '';
  return text
    // Extended pictographics, emoticons, symbols, dingbats, flags
    .replace(/[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/gu, '')
    // Common pointer symbols like 👉, ⚡, 📌, 🔥, etc.
    .replace(/[👉👈👆👇⚡📌🔥🏛📊⚡️❗️⚠️🚀]/g, '')
    // Clean spaces
    .replace(/[ \t]+/g, ' ')
    .replace(/ \n/g, '\n')
    .trim();
}

/**
 * Normalizes shouting caps lock:
 * Turns words with 2+ consecutive uppercase letters into sentence case,
 * and ensures sentences start with a capital letter.
 */
export function normalizeSentenceCaps(text: string): string {
  if (!text) return '';

  // Split into lines to preserve paragraphs
  const lines = text.split('\n');

  const processedLines = lines.map(line => {
    let trimmed = line.trim();
    if (!trimmed) return '';

    // If whole line is caps lock (e.g. "SHOSHILINCH XABAR: TOSHKENTDA...")
    // Convert to lowercase first
    let normalized = trimmed;

    // Convert any words with 2 or more uppercase letters (e.g., TEZKOR -> Tezkor, DIQQAT -> Diqqat)
    // preserving usernames like @news_channel
    normalized = normalized.replace(/\b([A-ZА-ЯЁO‘G‘]{2,})\b/gu, (match) => {
      // If it's a known short acronym like AQSH, BMT, OAV, keep it
      if (['AQSH', 'BMT', 'OAV', 'KXDR', 'IIB', 'YHXBB', 'FVB', 'DXX'].includes(match)) {
        return match;
      }
      return match.charAt(0).toUpperCase() + match.slice(1).toLowerCase();
    });

    // Ensure sentence case: Capital letter after period, exclamation, or question mark
    normalized = normalized.replace(/(^|[.!?]\s+)([a-zа-яё])/gu, (_match, prefix, char) => {
      return prefix + char.toUpperCase();
    });

    // Ensure first character of line is uppercase if it's a letter
    if (normalized.length > 0 && !normalized.startsWith('@')) {
      normalized = normalized.charAt(0).toUpperCase() + normalized.slice(1);
    }

    return normalized;
  });

  return processedLines.join('\n');
}

/**
 * Strips advertisements, donor telegram links, and foreign watermarks.
 */
export function cleanDonorAdverts(text: string): string {
  if (!text) return '';

  let cleaned = text;

  // Remove URLs
  cleaned = cleaned.replace(/https?:\/\/(www\.)?t\.me\/[a-zA-Z0-9_+/]+/gi, '');
  cleaned = cleaned.replace(/https?:\/\/[^\s]+/gi, '');

  // Remove foreign Telegram @mentions (except target channels if needed)
  cleaned = cleaned.replace(/@[a-zA-Z0-9_]{3,}/g, '');

  // Remove standard donor call to actions
  const patterns = [
    /kanalga obuna bo‘ling[^\n]*/gi,
    /kanalga ulaning[^\n]*/gi,
    /obuna bo‘ling[^\n]*/gi,
    /batafsil ma’lumot[^\n]*/gi,
    /batafsil:[^\n]*/gi,
    /подписывайтесь на канал[^\n]*/gi,
    /подписывайтесь[^\n]*/gi,
    /читайте также[^\n]*/gi,
    /наш канал[^\n]*/gi,
    /bizning kanalimiz[^\n]*/gi,
    /telegram\s*\|\s*instagram\s*\|\s*facebook[^\n]*/gi,
  ];

  for (const pattern of patterns) {
    cleaned = cleaned.replace(pattern, '');
  }

  cleaned = cleaned.replace(/\n{3,}/g, '\n\n').trim();

  // Strip emojis and normalize caps
  cleaned = removeAllEmojis(cleaned);
  cleaned = normalizeSentenceCaps(cleaned);

  return cleaned;
}

/**
 * Detect script or language heuristic
 */
export function detectLanguage(text: string): 'uz-cyr' | 'ru' | 'uz-lat' | 'mixed' {
  if (!text) return 'uz-lat';
  const cyrillicCount = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const latinCount = (text.match(/[a-zA-Z]/g) || []).length;

  if (cyrillicCount > latinCount * 1.5) {
    const uzbCyrLetters = (text.match(/[ЎўҒғҚқҲҳ]/g) || []).length;
    if (uzbCyrLetters > 0) {
      return 'uz-cyr';
    }
    return 'ru';
  }

  if (latinCount > cyrillicCount * 1.5) {
    return 'uz-lat';
  }

  return 'mixed';
}
