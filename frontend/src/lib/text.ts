/**
 * Splits a text after its first sentence. English sentences end with ".", "?" or "!", and Hindi
 * sentences end with "।". A full stop inside a number, such as "2.5", is not followed by a space,
 * so it does not end a sentence.
 */
export function splitFirstSentence(text: string): [string, string] {
  const match = /[.?!।](?=\s)/.exec(text)
  if (!match) return [text, '']
  const end = match.index + 1
  return [text.slice(0, end), text.slice(end).trim()]
}

const SAFETY_OR_LIMIT_PATTERNS = [
  /research prototype/i,
  /certified medical device/i,
  /not a diagnosis/i,
  /not send any messages/i,
  /no doctor or pharmacist/i,
  /clinical content/i,
  /real data/i,
  /china and the united states/i,
  /synthetic/i,
  /replays a recorded/i,
  /approximation/i,
  /cannot yet/i,
  /judgement of a doctor/i,
  /never changes|never judges/i,
  /शोध प्रोटोटाइप/,
  /प्रमाणित चिकित्सा उपकरण/,
  /निदान नहीं/,
  /संदेश नहीं भेजता/,
  /समीक्षा नहीं/,
  /असली डेटा/,
  /चीन और अमेरिका/,
  /कृत्रिम/,
  /अनुमान के रूप में/,
]

function splitSentences(text: string): string[] {
  const sentences: string[] = []
  let rest = text.trim()
  while (rest) {
    const [first, remaining] = splitFirstSentence(rest)
    sentences.push(first)
    rest = remaining
  }
  return sentences
}

export function isSafetyOrLimitSentence(sentence: string): boolean {
  return SAFETY_OR_LIMIT_PATTERNS.some((pattern) => pattern.test(sentence))
}

/**
 * Keeps the first sentence and any sentence about safety or limits visible, folding only
 * remaining explanatory sentences into "Learn more".
 */
export function splitLede(text: string): { visible: string; hidden: string } {
  const sentences = splitSentences(text)
  if (sentences.length <= 1) return { visible: text, hidden: '' }
  const [first, ...rest] = sentences
  const visible = [first]
  const hidden: string[] = []
  for (const sentence of rest) {
    if (isSafetyOrLimitSentence(sentence)) {
      visible.push(sentence)
    } else {
      hidden.push(sentence)
    }
  }
  return { visible: visible.join(' '), hidden: hidden.join(' ') }
}

/**
 * The first letters of the first and the last part of a name, for example "SS". A Devanagari letter
 * keeps its vowel sign, so the letters are read as whole characters and not as code units.
 */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const chosen = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts
  const segmenter = new Intl.Segmenter('hi', { granularity: 'grapheme' })
  return chosen
    .map((part) => [...segmenter.segment(part)][0].segment)
    .join('')
    .toLocaleUpperCase()
}
