// Kiswahili for the words that patients see. Any word that isn't listed stays in English.
const kiswahili: Record<string, string> = {
  Hi: 'Habari',
  'we’re here to help': 'tuko hapa kukusaidia',
  'Get care': 'Pata huduma',
  'Health record': 'Rekodi ya afya',
  'Your test results, vaccines and vital signs.': 'Majibu ya vipimo, chanjo na vipimo vya mwili.',
  Medicines: 'Dawa',
  'The medicines your clinician has prescribed for you.': 'Dawa ulizoandikiwa na mhudumu wako wa afya.',
  'Care plan': 'Mpango wa huduma',
  'Tasks and follow-ups from your care team.': 'Mambo ya kufanya na ufuatiliaji kutoka kwa wahudumu wako.',
  Messages: 'Ujumbe',
  'Write to your care team and read their replies.': 'Waandikie wahudumu wako na usome majibu yao.',
};

export type Language = 'en' | 'sw';

export function getLanguage(): Language {
  return localStorage.getItem('language') === 'sw' ? 'sw' : 'en';
}

export function setLanguage(language: Language): void {
  localStorage.setItem('language', language);
  document.documentElement.lang = language;
  window.location.reload();
}

/** Returns the text in the patient's language. */
export function t(text: string): string {
  return getLanguage() === 'sw' ? (kiswahili[text] ?? text) : text;
}
