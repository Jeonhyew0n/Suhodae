const CHOSUNG_LIST = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

function extractChosung(text: string): string {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const index = Math.floor((code - 0xac00) / (21 * 28));
      result += CHOSUNG_LIST[index] ?? '';
    } else {
      result += text[i].toLowerCase();
    }
  }
  return result;
}

function isChosungOnly(query: string): boolean {
  const cleaned = query.replace(/\s+/g, '');
  if (!cleaned) return false;
  return /^[ㄱ-ㅎ]+$/.test(cleaned);
}

/**
 * Matches Korean text with both direct substring search and Korean initial-consonant (초성) search.
 */
export function matchKoreanQuery(target: string, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const normalizedTarget = target.toLowerCase();
  if (normalizedTarget.includes(query)) {
    return true;
  }

  const compactTarget = normalizedTarget.replace(/\s+/g, '');
  const compactQuery = query.replace(/\s+/g, '');
  if (compactTarget.includes(compactQuery)) {
    return true;
  }

  if (isChosungOnly(compactQuery)) {
    const targetChosung = extractChosung(compactTarget);
    return targetChosung.includes(compactQuery);
  }

  return false;
}
