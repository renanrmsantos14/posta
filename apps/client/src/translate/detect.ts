// Detecta o idioma do texto no próprio aparelho, por palavras frequentes (artigos, preposições, pronomes).
// Sem modelo nem download: cobre os idiomas que têm pacote de tradução para o português. O que não reconhece volta "".

const WORDS: Record<string, string> = {
  pt: "o a os as um uma de do da dos das em no na nos nas para por com não que se é são foi está estão você vocês obrigado obrigada também mais mas como ao à pelo pela seu sua isso este esta essa já até quando muito ou eu ele ela nós segue anexo abraço atenciosamente olá bom dia",
  en: "the a an of to and in is are was were be for on with that this it you your we our not have has will can at by from as or but please thanks thank regards hi hello dear if all any would should could there their which about",
  es: "el la los las un una de del en y que es son fue está están para por con no se su sus usted ustedes gracias saludos hola también más pero como al lo le este esta ese esa muy cuando o yo nosotros hemos le adjunto atentamente",
  fr: "le la les un une de des du en et est sont pour par avec ne pas que qui vous nous votre vos merci bonjour cordialement ce cette il elle au aux sur dans plus mais ou je",
  de: "der die das ein eine und ist sind für mit nicht von zu den dem des auf im ich sie wir ihr ihre bitte danke grüße hallo auch aber oder wenn es bei aus nach",
  it: "il lo la gli le un una di del della e è sono per con non che si da in al alla grazie saluti ciao anche più ma come questo questa cordiali noi voi",
  nl: "de het een en is zijn van voor met niet op te dat die wij jij u uw bedankt groeten hallo ook maar of als bij naar",
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v.split(" "))])) as Record<string, Set<string>>;
/** Letras que só aparecem em alguns idiomas: desempatam pt × es. */
const HINTS: [string, RegExp][] = [["pt", /[ãõç]|ção\b|ções\b/g], ["es", /[ñ¿¡]|ción\b|ciones\b/g], ["de", /[äöüß]/g], ["fr", /[èêàç]|\bœ/g]];

export const LANG_NAME: Record<string, string> = {
  pt: "português", en: "inglês", es: "espanhol", fr: "francês", de: "alemão", it: "italiano", nl: "holandês",
};

/** Idioma mais provável do texto ("" se curto demais ou desconhecido). */
export function detectLang(text: string): string {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 3) return "";
  const score: Record<string, number> = {};
  for (const w of words) for (const k in SETS) if (SETS[k].has(w)) score[k] = (score[k] ?? 0) + 1;
  const low = text.toLowerCase();
  for (const [k, re] of HINTS) score[k] = (score[k] ?? 0) + (low.match(re)?.length ?? 0) * 0.5;
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  const [best, n] = ranked[0] ?? ["", 0];
  // Pelo menos 1 em cada 12 palavras precisa ser frequente no idioma; abaixo disso, não arrisca.
  return n >= Math.max(2, words.length / 12) ? best : "";
}
