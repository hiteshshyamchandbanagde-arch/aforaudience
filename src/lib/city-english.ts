// B6 item 3 (23 Dec phone test) - one English name per venue city, whatever
// language Google (or a typing organiser) used. BUG-2612-030 already asks
// Places for English, but rows saved before that, and lookups that still come
// back localised, hold e.g. "नई दिल्ली" and miss the "New Delhi" filter.
// Used when a venue is saved (store English) and when filtering and listing
// cities (match every known spelling), so existing rows work with no data
// change. Add a row here when a new spelling shows up.
const CITY_ALIASES: Record<string, string[]> = {
  'New Delhi': ['नई दिल्ली', 'नयी दिल्ली', 'নতুন দিল্লি', 'নয়াদিল্লি', 'புது தில்லி', 'న్యూఢిల్లీ', 'ನವದೆಹಲಿ', 'નવી દિલ્હી'],
  Delhi: ['दिल्ली', 'দিল্লি', 'தில்லி', 'ఢిల్లీ', 'ದೆಹಲಿ', 'દિલ્હી'],
  Mumbai: ['मुंबई', 'मुम्बई', 'মুম্বাই', 'மும்பை', 'ముంబై', 'ಮುಂಬೈ', 'મુંબઈ', 'Bombay'],
  Pune: ['पुणे', 'পুনে', 'புனே', 'పూణే', 'ಪುಣೆ', 'પુણે', 'Poona'],
  Bengaluru: ['बेंगलुरु', 'बेंगलूरु', 'बेंगळूरु', 'बैंगलोर', 'বেঙ্গালুরু', 'பெங்களூரு', 'బెంగళూరు', 'ಬೆಂಗಳೂರು', 'બેંગલુરુ', 'Bangalore'],
  Kolkata: ['कोलकाता', 'কলকাতা', 'கொல்கத்தா', 'కోల్‌కతా', 'ಕೋಲ್ಕತ್ತಾ', 'કોલકાતા', 'Calcutta'],
  Chennai: ['चेन्नई', 'চেন্নাই', 'சென்னை', 'చెన్నై', 'ಚೆನ್ನೈ', 'ચેન્નાઈ', 'Madras'],
  Hyderabad: ['हैदराबाद', 'হায়দ্রাবাদ', 'ஹைதராபாத்', 'హైదరాబాద్', 'ಹೈದರಾಬಾದ್', 'હૈદરાબાદ'],
  Jaipur: ['जयपुर', 'জয়পুর', 'ஜெய்ப்பூர்', 'జైపూర్', 'ಜೈಪುರ', 'જયપુર'],
  Ahmedabad: ['अहमदाबाद', 'আহমেদাবাদ', 'அகமதாபாத்', 'అహ్మదాబాద్', 'ಅಹಮದಾಬಾದ್', 'અમદાવાદ'],
  Surat: ['सूरत', 'সুরাট', 'சூரத்', 'సూరత్', 'ಸೂರತ್', 'સુરત'],
  Nagpur: ['नागपुर', 'নাগপুর', 'நாக்பூர்', 'నాగపూర్', 'ನಾಗ್ಪುರ', 'નાગપુર'],
  Nashik: ['नाशिक', 'नासिक', 'Nasik'],
  Thane: ['ठाणे'],
  Lucknow: ['लखनऊ', 'লখনউ', 'லக்னோ', 'లక్నో', 'ಲಕ್ನೋ', 'લખનૌ'],
  Gurugram: ['गुरुग्राम', 'गुड़गांव', 'Gurgaon'],
  Noida: ['नोएडा'],
  Chandigarh: ['चंडीगढ़', 'চণ্ডীগড়', 'சண்டிகர்', 'చండీగఢ్', 'ಚಂಡೀಗಢ', 'ચંડીગઢ'],
  Indore: ['इंदौर', 'ইন্দোর', 'இந்தூர்', 'ఇండోర్', 'ಇಂದೋರ್', 'ઇન્દોર'],
  Bhopal: ['भोपाल', 'ভোপাল', 'போபால்', 'భోపాల్', 'ಭೋಪಾಲ್', 'ભોપાલ'],
  Patna: ['पटना', 'পাটনা', 'பாட்னா', 'పాట్నా', 'ಪಾಟ್ನಾ', 'પટના'],
  Coimbatore: ['कोयंबटूर', 'கோயம்புத்தூர்', 'కోయంబత్తూరు', 'ಕೊಯಮತ್ತೂರು'],
  Mysuru: ['मैसूर', 'மைசூரு', 'మైసూరు', 'ಮೈಸೂರು', 'Mysore'],
  Kochi: ['कोच्चि', 'കൊച്ചി', 'கொச்சி', 'Cochin'],
  Goa: ['गोवा'],
}

/** Same key for every way of writing one spelling (NFC, no joiners, spaces, case). */
function key(s: string): string {
  return s.normalize('NFC').replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('en')
}

const TO_ENGLISH = new Map<string, string>()
for (const [english, aliases] of Object.entries(CITY_ALIASES)) {
  TO_ENGLISH.set(key(english), english)
  for (const a of aliases) TO_ENGLISH.set(key(a), english)
}

/** The English name to store/show ("नई दिल्ली" -> "New Delhi"); unknown names come back trimmed. */
export function englishCityName(city: string): string
export function englishCityName(city: string | null | undefined): string | null | undefined
export function englishCityName(city: string | null | undefined): string | null | undefined {
  if (typeof city !== 'string') return city
  const trimmed = city.replace(/\s+/g, ' ').trim()
  return TO_ENGLISH.get(key(trimmed)) ?? trimmed
}

/** Every stored spelling that means this city, for a `city: { in: [...] }` filter. */
export function cityAliases(city: string): string[] {
  const english = englishCityName(city)
  const out = new Set<string>([city, english])
  for (const a of CITY_ALIASES[english] ?? []) out.add(a)
  return [...out]
}

/**
 * 24 Dec - do two spellings name the same city? ("नई दिल्ली" vs "New Delhi").
 * Compares englishCityName on both sides (case-insensitive for unknown names).
 * Empty/missing on either side is never a match. Use for every client-side
 * city comparison (page filter, saved city vs the city list, chip highlight).
 */
export function sameCity(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const ea = englishCityName(a).toLocaleLowerCase('en')
  const eb = englishCityName(b).toLocaleLowerCase('en')
  return ea !== '' && ea === eb
}

/** The option (as the list spells it) naming the same city as `city`, else null. */
export function pickCity(options: readonly string[], city: string | null | undefined): string | null {
  return options.find((o) => sameCity(o, city)) ?? null
}
