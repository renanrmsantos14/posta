// Catálogo dos pacotes de idioma (modelos do Firefox Translations, projeto Bergamot, licença MPL-2.0) e a rota
// de cada idioma até o português. Só dados: fica no pacote inicial sem custo (o motor e o IndexedDB vêm depois).

/** Bucket público da Mozilla com os modelos publicados (índice em `db/models.json`). Endereço fixo por versão de modelo. */
export const MODELS_BASE = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/";

export type Kind = "model" | "lex" | "vocab";
export interface PackFile { kind: Kind; path: string; size: number; sha256: string }
/** Um modelo traduz um par (ex.: "es-en"). Do espanhol para o português o app passa pelo inglês (es-en + en-pt). */
export interface ModelInfo { id: string; files: PackFile[] }

const f = (kind: Kind, path: string, size: number, sha256: string): PackFile => ({ kind, path, size, sha256 });
const dir = (pair: string, run: string) => `models/${pair}/${run}/exported/`;
const P = { "en-pt": dir("en-pt", "retrain_hr_fix_names_Vnb0RUXTTd67hR-oLHM3eg"), "es-en": dir("es-en", "retrain_hr_HbNjJ60BTwmVTbhfFxuduA"),
  "fr-en": dir("fr-en", "retrain_hr_EFgIftH_RrCyzl5gjemVNg"), "it-en": dir("it-en", "retrain_hr_d1nPDwVeSD6t-HdtWA4xNg"), "de-en": dir("de-en", "retrain_hr2_WZOW24i4QJmIib61LeHfwg") };

/** Modelos "Release" de 08/12/2026 (models.json do bucket). Tamanho e hash são dos arquivos .gz como foram baixados. */
export const MODELS: Record<string, ModelInfo> = {
  "en-pt": { id: "en-pt", files: [
    f("model", P["en-pt"] + "model.enpt.intgemm.alphas.bin.gz", 23340019, "afb5ae08a2e40b622cd191584cca1df00721fea43de85cec74191fc180370f08"),
    f("lex", P["en-pt"] + "lex.50.50.enpt.s2t.bin.gz", 2117608, "265cff4ca31d3fc95628181de98cf668868b44903d69680284dc456aa4191545"),
    f("vocab", P["en-pt"] + "vocab.enpt.spm.gz", 408686, "c2fbaf26f10563c77fa95cca465ad3666f61dd08bfaef5bb170abd582901f389")] },
  "es-en": { id: "es-en", files: [
    f("model", P["es-en"] + "model.esen.intgemm.alphas.bin.gz", 23288494, "54247f1e057180bca1d404dfd5c12836f65bc96cef7af98e59e55acb8bd093b1"),
    f("lex", P["es-en"] + "lex.50.50.esen.s2t.bin.gz", 2543246, "3d7856bfa3b12804bdc80f12fd828fd9062c462113ab73fbf87c5c3b68420813"),
    f("vocab", P["es-en"] + "vocab.esen.spm.gz", 409312, "1658b529b8858cf2e1e8cef2c4e2d69654d77b5f714ac52205864b336dfeb3ee")] },
  "fr-en": { id: "fr-en", files: [
    f("model", P["fr-en"] + "model.fren.intgemm.alphas.bin.gz", 23175075, "06b1eeedd3944260d00a393d12ec7192490c5b7c930b97212faf4d5f5c90a2ee"),
    f("lex", P["fr-en"] + "lex.50.50.fren.s2t.bin.gz", 2649934, "395aa7767220e1bcfc085f2b2787ff98005d0075e55451f1e0832885e3d9642a"),
    f("vocab", P["fr-en"] + "vocab.fren.spm.gz", 409706, "8d15b219ffd32327b4cabf0d94a05a4fecb8923a4f386badbcbe5e86ede453a7")] },
  "it-en": { id: "it-en", files: [
    f("model", P["it-en"] + "model.iten.intgemm.alphas.bin.gz", 23301774, "0bc7221c2730723ac4477e8aa1d1d5bd0b9c3450cb8d006a6f86fe5da9129c27"),
    f("lex", P["it-en"] + "lex.50.50.iten.s2t.bin.gz", 2532929, "504877085b31edfa3d31a1918a9a42c20fcbf85ff018caf46c54641db5538e62"),
    f("vocab", P["it-en"] + "vocab.iten.spm.gz", 407598, "df05fae498f519a828eb388cd08ec1b7205a8bcaf2405a5feb9f5e30c49a0977")] },
  "de-en": { id: "de-en", files: [
    f("model", P["de-en"] + "model.deen.intgemm.alphas.bin.gz", 22403755, "38b245bcfc23f6d61fd98a187436ea1320a38f41896df411b103df3e83f51681"),
    f("lex", P["de-en"] + "lex.50.50.deen.s2t.bin.gz", 2626658, "231e9caf62e0e867775d5f4c1f4cfae21e37c70d9bf2bd628fa468aeeb2ba869"),
    f("vocab", P["de-en"] + "vocab.deen.spm.gz", 413879, "88dcd7fdbf20dc60837ce837244d0d55b20f7079f2cbd2ba8e63530632028310")] },
};

/** Modelos, na ordem, para traduzir do idioma `from` para o português. Vazio: não há pacote para esse idioma. */
export function route(from: string): string[] {
  if (from === "en") return ["en-pt"];
  return MODELS[`${from}-en`] ? [`${from}-en`, "en-pt"] : [];
}

export const modelSize = (id: string) => MODELS[id]?.files.reduce((s, x) => s + x.size, 0) ?? 0;
export const fmtMB = (bytes: number) => `${(bytes / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
