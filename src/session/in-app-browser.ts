/* Nettleserne som ligger inne i andre apper. Der nekter Google å logge inn, så døra ber ham
   åpne siden i Safari eller Chrome. Kjennetegnene står i det nettleseren kaller seg selv. */

const MARKS: readonly RegExp[] = [
  /FBAN|FBAV|FB_IAB/, // Facebook og Messenger
  /Instagram/,
  /Snapchat/,
  /musical_ly|trill_|Bytedance|TikTok/i, // TikTok
  /LinkedInApp/,
  /\bLine\//,
  /Android.*; wv\)/, // WebView på Android, uansett hvilken app
];

/** Er dette nettleseren inne i Facebook, Messenger, Instagram, Snapchat, TikTok, LinkedIn
    eller Line, eller en WebView på Android? */
export function isInAppBrowser(userAgent: string): boolean {
  return MARKS.some((mark) => mark.test(userAgent));
}
