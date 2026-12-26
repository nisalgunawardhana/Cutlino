// Copyright (c) 2026 Nisal Gunawardhana. All rights reserved.
// Cutlino is source-available: no selling, redistribution or reuse in other apps. See LICENSE.
/**
 * Emoji stickers for captions.
 *
 * Emoji are drawn from bundled Twemoji PNGs (assets/emoji, CC-BY 4.0) — NOT from a system font — so the preview and the
 * FFmpeg export show exactly the same artwork on every machine. `EMOJI_WORDS` maps a (lower-cased) spoken word to an
 * emoji; it is a plain dictionary, not a semantic model, so only words listed here ever get a sticker.
 */

/** word → emoji. Keys are normalised (lower-case, no punctuation). Sinhala keys match whole words. */
export const EMOJI_WORDS: Record<string, string> = {
  // energy / hype
  fire: '🔥', hot: '🔥', lit: '🔥', trending: '🔥', viral: '🔥',
  fast: '⚡', quick: '⚡', quickly: '⚡', speed: '⚡', hurry: '⚡', instantly: '⚡', lightning: '⚡',
  power: '💪', powerful: '💪', strong: '💪', strength: '💪', energy: '💪',
  boom: '💥', explode: '💥', explosion: '💥', blast: '💥', crash: '💥',
  magic: '✨', magical: '✨', sparkle: '✨', shine: '✨', 
  wow: '🤯', insane: '🤯', crazy: '🤯', unbelievable: '🤯', mindblowing: '🤯', shocking: '😱', shocked: '😱', omg: '😱', scary: '😱',
  perfect: '💯', hundred: '💯', percent: '💯',
  // money / business
  money: '💰', cash: '💰', dollar: '💵', dollars: '💵', rich: '🤑', wealth: '🤑', million: '🤑', millions: '🤑', billion: '🤑', profit: '💰', income: '💰', salary: '💰', paid: '💰', earn: '💰', earning: '💰', cheap: '🏷️', discount: '🏷️', sale: '🏷️', offer: '🏷️', deal: '🤝', partner: '🤝', partnership: '🤝', agreement: '🤝',
  buy: '🛒', shop: '🛍️', shopping: '🛍️', store: '🛍️', business: '💼', career: '💼', startup: '🚀', launch: '🚀', rocket: '🚀',
  growth: '📈', grow: '📈', increase: '📈', boost: '📈', rise: '📈', drop: '📉', decrease: '📉', loss: '📉', lose: '📉', chart: '📊', analytics: '📊', stats: '📊', statistics: '📊',
  diamond: '💎', premium: '💎', luxury: '💎', exclusive: '💎', gold: '🥇', golden: '🥇', medal: '🏅',
  // win / celebrate
  win: '🏆', winner: '🏆', winning: '🏆', won: '🏆', giveaway: '🎁', prize: '🏆', champion: '🏆', trophy: '🏆', victory: '🏆', success: '🏆', gift: '🎁', free: '🎁', bonus: '🎁', present: '🎁', surprise: '🎁',
  party: '🎉', celebrate: '🎉', celebration: '🎉', congrats: '🎉', congratulations: '🎉', birthday: '🎂', cake: '🍰', wedding: '💍', marriage: '💍',
  crown: '👑', king: '👑', queen: '👑', best: '⭐', star: '⭐', stars: '⭐', favourite: '⭐', favorite: '⭐', great: '⭐', awesome: '⭐', amazing: '🤩', incredible: '🤩', beautiful: '😍', gorgeous: '😍',
  // thinking / learning
  idea: '💡', ideas: '💡', tip: '💡', tips: '💡', trick: '💡', hack: '💡', think: '🤔', thinking: '🤔', thought: '🤔', maybe: '🤔', wonder: '🤔', question: '❓', questions: '❓', confused: '😕',
  brain: '🧠', smart: '🧠', genius: '🧠', learn: '🧠', learning: '🧠', knowledge: '🧠', study: '📚', book: '📚', books: '📚', school: '🎓', student: '🎓', students: '🎓', teacher: '🎓', education: '🎓', exam: '📝', notes: '📝', 
  secret: '🤫', secrets: '🤫', hidden: '🤫', quiet: '🤫', silent: '🤫', truth: '🧐', fact: '🧐', facts: '🧐', research: '🔍', search: '🔍', discover: '🔍', watch: '👀', eyes: '👀', attention: '👀',
  target: '🎯', goal: '🎯', goals: '🎯', focus: '🎯', aim: '🎯', strategy: '🗺️', key: '🔑', unlock: '🔑', lock: '🔒', secure: '🔒', security: '🔒', privacy: '🔒', safe: '🔒', password: '🔒',
  // warnings / yes-no
  stop: '🛑', wait: '✋', warning: '⚠️', careful: '⚠️', danger: '⚠️', dangerous: '⚠️', risk: '⚠️', mistake: '❌', mistakes: '❌', wrong: '❌', never: '🚫', dont: '🚫', avoid: '🚫', ban: '🚫', problem: '⚠️',
  verified: '✅', approved: '✅', solved: '✅', solution: '✅',
  // social
  love: '❤️', heart: '❤️', loved: '❤️', thanks: '🙏', thank: '🙏', please: '🙏', grateful: '🙏', blessed: '🙏', pray: '🙏', clap: '👏', applause: '👏',
  subscribe: '🔔', notification: '🔔', bell: '🔔', follow: '➕', share: '🔁', comment: '💬', comments: '💬', email: '📧', mail: '📧', phone: '📱', mobile: '📱', instagram: '📸', photo: '📸', photos: '📸', picture: '📸', camera: '🎥', video: '🎥', videos: '🎥', film: '🎬', movie: '🎬', podcast: '🎙️', microphone: '🎙️', live: '🔴', stream: '🔴',
  funny: '😂', laugh: '😂', lol: '😂', joke: '😂', hilarious: '😂', happy: '😊', smile: '😊', joy: '😊', excited: '🤩', sad: '😢', cry: '😢', crying: '😢', angry: '😡', mad: '😡', cool: '😎', tired: '😴', sleep: '😴', sick: '🤒', hate: '😤', pain: '😣', hurt: '😣',
  download: '⬇️', upload: '⬆️',
  // tech
  computer: '💻', laptop: '💻', code: '💻', coding: '💻', software: '💻', app: '📱', apps: '📱', website: '🌐', internet: '🌐', online: '🌐', web: '🌐', ai: '🤖', robot: '🤖', technology: '🤖', tech: '🤖', game: '🎮', games: '🎮', gaming: '🎮', music: '🎵', song: '🎵', songs: '🎵', sing: '🎤', dance: '💃', tools: '🛠️', build: '🛠️', fix: '🔧', repair: '🔧', battery: '🔋', charge: '🔋',
  // life
  clock: '⏰', hours: '⏰', minutes: '⏰', deadline: '⏰', schedule: '📅',
  home: '🏠', house: '🏠', family: '👪', baby: '👶', kids: '👶', kid: '👶', child: '👶', children: '👶', dog: '🐶', cat: '🐱', animal: '🐾', food: '🍔', eat: '🍔', eating: '🍔', hungry: '🍔', pizza: '🍕', burger: '🍔', coffee: '☕', tea: '🍵', rice: '🍚', water: '💧', drink: '🥤', car: '🚗', bike: '🚲', bus: '🚌', train: '🚆', travel: '✈️', trip: '✈️', flight: '✈️', fly: '✈️', plane: '✈️', beach: '🏖️', summer: '☀️', rain: '🌧️', cold: '🥶', winter: '❄️', snow: '❄️', mountain: '⛰️', mountains: '⛰️', tree: '🌳', nature: '🌿', flower: '🌸', flowers: '🌸', earth: '🌍', world: '🌍', global: '🌍', worldwide: '🌍', planet: '🌍',
  health: '🩺', doctor: '🩺', medicine: '💊', hospital: '🏥', gym: '🏋️', workout: '🏋️', fitness: '🏋️', exercise: '🏋️', running: '🏃', yoga: '🧘', football: '⚽', soccer: '⚽', cricket: '🏏', sport: '⚽', sports: '⚽', team: '👥', friends: '👥', friend: '👥', community: '👥', city: '🏙️', 
  srilanka: '🇱🇰', lanka: '🇱🇰', colombo: '🇱🇰', sinhala: '🇱🇰',
  // Sinhala
  'මුදල්': '💰', 'සල්ලි': '💰', 'ආදායම': '💰', 'ලාභ': '💰', 'ලාභය': '💰', 'ආදරය': '❤️', 'ආදර': '❤️', 'නොමිලේ': '🎁', 'ෆ්‍රී': '🎁', 'තෑග්ග': '🎁', 'තෑගි': '🎁',
  'අලුත්': '✨', 'අලුතින්': '✨', 'රහස': '🤫', 'රහස්': '🤫', 'ජයග්‍රහණය': '🏆', 'ජය': '🏆', 'ජයග්‍රාහකයා': '🏆', 'වැදගත්': '⭐', 'හොඳම': '⭐', 'අවවාදයයි': '⚠️', 'අවවාදය': '⚠️', 'පරෙස්සම්': '⚠️', 'අවධානය': '👀',
  'ඉක්මනින්': '⚡', 'ඉක්මන්': '⚡', 'වෙලාව': '⏰', 'කාලය': '⏰', 'ගෙදර': '🏠', 'නිවස': '🏠', 'ලංකාව': '🇱🇰', 'ශ්‍රී': '🇱🇰', 'කෑම': '🍛', 'ආහාර': '🍛', 'තේ': '🍵', 'ක්‍රිකට්': '🏏',
  'ෆෝන්': '📱', 'ජංගම': '📱', 'පරිගණකය': '💻', 'අධ්‍යාපනය': '🎓', 'ඉගෙනගන්න': '🧠', 'සතුට': '😊', 'සතුටින්': '😊', 'ස්තූතියි': '🙏', 'පින්': '🙏', 'වීඩියෝ': '🎥', 'වීඩියෝව': '🎥', 'ෆොලෝ': '➕', 'සබ්ස්ක්‍රයිබ්': '🔔', 'ලයික්': '👍', 'ෂෙයාර්': '🔁', 'කමෙන්ට්': '💬', 'අදහස': '💡', 'අදහස්': '💡',
}

/** The picker offered in the UI (one of each, most useful first). */
export const EMOJI_PICKER = ['🔥', '💰', '🎁', '🏆', '❤️', '😂', '🤯', '😱', '⚡', '💡', '👀', '✅', '❌', '⚠️', '🚀', '🎉', '⭐', '👍', '🙏', '💯', '🤫', '📈', '🧠', '😍', '😎', '🤔', '🔔', '💪', '🎯', '🇱🇰']

export const ALL_EMOJI = [...new Set([...Object.values(EMOJI_WORDS), ...EMOJI_PICKER])]

/** Twemoji file name (no extension) for an emoji sequence: lower-case hex code points joined by “-”, FE0F dropped unless the sequence has a ZWJ. */
export function emojiFileName(emoji: string): string {
  const cps = [...emoji].map((c) => c.codePointAt(0)!)
  const clean = cps.includes(0x200d) ? cps : cps.filter((c) => c !== 0xfe0f)
  return clean.map((c) => c.toString(16)).join('-')
}
/** URL of the bundled PNG for an emoji (served by the API server). */
export const emojiUrl = (emoji: string) => `/emoji/${emojiFileName(emoji)}.png`
