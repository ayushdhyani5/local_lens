// Content Screening Service: rule-based pre-moderation for new/edited posts.
// Screens title+content for abuse, hate speech, spam, suspicious links,
// repetitive content, duplicates and misleading claims.
//
// Severity model:
//   NONE   -> publish normally (screening snapshot still stored)
//   LOW    -> publish, recorded for moderator visibility
//   MEDIUM -> publish as ACTIVE but flagged for review (ALERT posts)
//             or held as FLAGGED for other categories
//   HIGH   -> held as PENDING_REVIEW (never auto-published)
//
// An optional external AI provider can be plugged in via SCREENING_PROVIDER
// env vars; when unset/ unreachable the rule engine is used alone.

const SEVERITY_WEIGHT = { LOW: 1, MEDIUM: 3, HIGH: 8 };

// --- Lexicons (kept deliberately small and maintainable) ---
const PROFANITY = [
  'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'pussy', 'cunt',
  'motherfucker', 'wtf', 'stfu',
];

const SLURS_AND_HATE = [
  'nazi', 'nigger', 'nigga', 'faggot', 'kike', 'chink', 'spic', 'wetback',
  'raghead', 'terrorist scum', 'go back to your country',
];

const HARASSMENT_PATTERNS = [
  /\b(kill|murder|hurt|beat up)\s+(you|u|him|her|them)\b/i,
  /\b(i will find you|i know where you live|i\'ll find you)\b/i,
  /\b(?:deserve[s]? to (?:die|burn)|should be (?:killed|shot|hanged))\b/i,
];

const SPAM_KEYWORDS = [
  'buy now', 'click here', 'limited offer', 'act now', 'free money',
  'winner', 'congratulations you have won', 'lottery', 'crypto giveaway',
  'make money fast', 'work from home earn', 'discount', 'offer expires',
  'whatsapp me', 'call now', 'dm for', 'subscribe now',
];

const PROMO_KEYWORDS = [
  'discount', '% off', 'sale', 'deal', 'promo code', 'coupon',
  'free shipping', 'lowest price', 'best deal', 'buy one get one',
];

const MISLEADING_CLAIM_PATTERNS = [
  /\b(miracle cure|cures? (?:cancer|aids|covid)|100% (?:effective|guaranteed|cure))\b/i,
  /\b(guaranteed (?:profit|returns?|income)|risk[- ]free investment)\b/i,
  /\b(the media (?:won't|will not) (?:tell|report|show) you)\b/i,
  /\bthey (?:don't|do not) want you to know\b/i,
  /\b(?:fake news|hoax) (?:alert|warning)?:/i,
];

const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s)\]]+/gi;
const SHORTENER_PATTERN = /(?:bit\.ly|tinyurl|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly)\//i;
const PHONE_PATTERN = /(?:\+?\d[\d\s-]{8,}\d)/;
const EMOJI_REPEATED = /([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}])\1{4,}/u;
const EXCESSIVE_PUNCTUATION = /[!?]{6,}/;
const ALL_CAPS_WORD = /\b[A-Z]{5,}\b/g;

const normalizeText = (text = '') =>
  text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const wordOverlap = (a, b) => {
  const wa = new Set(normalizeText(a).split(' ').filter(Boolean));
  const wb = new Set(normalizeText(b).split(' ').filter(Boolean));
  if (wa.size === 0 || wb.size === 0) return 0;
  let intersection = 0;
  for (const w of wa) if (wb.has(w)) intersection += 1;
  return intersection / Math.min(wa.size, wb.size);
};

const containsAny = (text, terms) =>
  terms.some((term) => text.includes(term));

/**
 * Find near-duplicate posts by the same author in the last 24 hours.
 * Cheap exact/normalized match plus word-overlap heuristic — no trigram ext needed.
 */
const findDuplicate = async (pool, { authorId, title, content }) => {
  const result = await pool.query(
    `
    SELECT id, title, content
    FROM posts
    WHERE user_id = $1
      AND created_at > NOW() - INTERVAL '24 hours'
      AND status NOT IN ('REMOVED', 'REJECTED')
    ORDER BY created_at DESC
    LIMIT 20;
    `,
    [authorId]
  );

  const combined = `${title} ${content}`;
  for (const row of result.rows) {
    const other = `${row.title} ${row.content}`;
    if (normalizeText(combined) === normalizeText(other)) {
      return { postId: row.id, match: 'identical' };
    }
    if (wordOverlap(combined, other) >= 0.9) {
      return { postId: row.id, match: 'near-duplicate' };
    }
  }
  return null;
};

/**
 * Screen a post draft. Returns a structured result stored on posts.screening.
 * @param {import('pg').Pool} pool
 * @param {{title:string, content:string, category:string, authorId:string}} input
 */
export const screenPost = async (pool, { title, content, category, authorId }) => {
  const flags = [];
  let score = 0;

  const text = `${title}\n${content}`;
  const lower = text.toLowerCase();

  const addFlag = (type, detail, severity) => {
    flags.push({ type, detail, severity });
    score += SEVERITY_WEIGHT[severity];
  };

  // 1. Hate speech / slurs — highest severity
  const hateHits = SLURS_AND_HATE.filter((t) => lower.includes(t));
  if (hateHits.length > 0) {
    addFlag('hate_speech', `Hate-speech terms detected: ${hateHits.join(', ')}`, 'HIGH');
  }

  // 2. Harassment patterns
  const harassmentHits = HARASSMENT_PATTERNS.filter((p) => p.test(text));
  if (harassmentHits.length > 0) {
    addFlag('harassment', 'Content contains threatening or harassing language', 'HIGH');
  }

  // 3. Profanity (medium unless combined with targeting, which stays simple)
  const profanityHits = PROFANITY.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(lower));
  if (profanityHits.length >= 3) {
    addFlag('profanity', `Repeated profanity detected (${profanityHits.length} terms)`, 'MEDIUM');
  } else if (profanityHits.length > 0) {
    addFlag('profanity', `Profanity detected: ${profanityHits.join(', ')}`, 'LOW');
  }

  // 4. URLs: count and shorteners
  const urls = text.match(URL_PATTERN) || [];
  const uniqueUrls = new Set(urls.map((u) => u.toLowerCase().replace(/[.,;:!?)\]]+$/, '')));
  if (uniqueUrls.size >= 3) {
    addFlag('suspicious_links', `${uniqueUrls.size} unique URLs in one post`, 'MEDIUM');
  } else if (urls.some((u) => SHORTENER_PATTERN.test(u))) {
    addFlag('suspicious_links', 'URL shortener link detected', 'LOW');
  }

  // 5. Spam keywords
  const spamHits = SPAM_KEYWORDS.filter((k) => lower.includes(k));
  if (spamHits.length >= 2) {
    addFlag('spam_keywords', `Spam indicators: ${spamHits.join(', ')}`, 'MEDIUM');
  } else if (spamHits.length === 1) {
    addFlag('spam_keywords', `Spam indicator: ${spamHits[0]}`, 'LOW');
  }

  // 6. Promotional content
  const promoHits = PROMO_KEYWORDS.filter((k) => lower.includes(k));
  const capsWords = (text.match(ALL_CAPS_WORD) || []).length;
  if (promoHits.length >= 2 || (promoHits.length >= 1 && capsWords >= 3)) {
    addFlag('promotional', 'Excessive promotional content', 'MEDIUM');
  } else if (promoHits.length === 1) {
    addFlag('promotional', `Promotional term: ${promoHits[0]}`, 'LOW');
  }

  // 7. Repetitive / low-effort formatting
  if (EMOJI_REPEATED.test(text) || EXCESSIVE_PUNCTUATION.test(text)) {
    addFlag('repetitive_formatting', 'Excessive emoji or punctuation repetition', 'LOW');
  }
  const words = normalizeText(content).split(' ').filter(Boolean);
  if (words.length >= 20) {
    const freq = {};
    for (const w of words) freq[w] = (freq[w] || 0) + 1;
    const maxFreq = Math.max(...Object.values(freq));
    if (maxFreq / words.length > 0.4) {
      addFlag('repetitive_content', 'Content is highly repetitive', 'MEDIUM');
    }
  }

  // 8. Contact-info spam (phone numbers in non-alert posts)
  if (category !== 'ALERT' && PHONE_PATTERN.test(content) && urls.length > 0) {
    addFlag('contact_spam', 'Post combines a phone number with links', 'MEDIUM');
  }

  // 9. Duplicate detection against author's recent posts
  try {
    const duplicate = await findDuplicate(pool, { authorId, title, content });
    if (duplicate) {
      addFlag('duplicate', `Near-duplicate of post ${duplicate.postId} (${duplicate.match})`, 'MEDIUM');
    }
  } catch (err) {
    // Screening must never break posting; log and continue.
    console.warn('⚠️ Duplicate check failed:', err.message);
  }

  // 10. Potentially misleading claims — flag for human review, never auto-declare false
  const misleadingHits = MISLEADING_CLAIM_PATTERNS.filter((p) => p.test(text));
  if (misleadingHits.length > 0) {
    addFlag('misleading_claim', 'Content contains claims that may need human fact-checking', 'LOW');
  }

  // --- Score -> severity -> action ---
  const maxSeverity = flags.reduce((acc, f) => {
    const order = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3 };
    return order[f.severity] > order[acc] ? f.severity : acc;
  }, 'NONE');

  let action = 'PUBLISH';
  if (maxSeverity === 'HIGH') action = 'REVIEW';
  else if (maxSeverity === 'MEDIUM') action = 'FLAG';

  // Emergency alerts: never auto-publish-block on medium suspicion — urgent
  // info should reach the feed quickly; it still lands in the review queue
  // via the FLAG path for non-ALERT categories only.
  if (category === 'ALERT' && action === 'FLAG') {
    action = 'PUBLISH_FLAGGED';
  }

  return {
    provider: 'rules',
    severity: maxSeverity,
    score,
    action,
    flags,
    screened_at: new Date().toISOString(),
  };
};

/**
 * Optional external screening provider (e.g. an AI moderation API).
 * Enabled only when SCREENING_PROVIDER=external and credentials are set.
 * Returns null when unavailable so callers fall back to rule results.
 */
export const externalScreen = async ({ title, content, category }) => {
  if (process.env.SCREENING_PROVIDER !== 'external') return null;
  const endpoint = process.env.SCREENING_API_URL;
  const apiKey = process.env.SCREENING_API_KEY;
  if (!endpoint || !apiKey) return null;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ title, content, category }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return {
      provider: 'external',
      severity: data.severity || 'NONE',
      flags: Array.isArray(data.flags) ? data.flags : [],
      screened_at: new Date().toISOString(),
    };
  } catch {
    return null;
  }
};
