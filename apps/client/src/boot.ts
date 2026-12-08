// Carga inicial: pedida ao núcleo assim que o bundle começa a rodar, antes de o React montar.
// Com ela a primeira tela já nasce com contas, preferências, contadores e a primeira página da Entrada
// (um desenho só, em vez de montar a casca vazia e redesenhar quando cada resposta chega).
import { api, type Account, type FolderUnread, type Role, type Settings, type StoredDraft, type UnreadAll, type UserFolder } from "./api";
import type { ScheduledItem } from "./productivity";
import { firstPage, type FirstPage } from "./useMessageList";

interface BootData {
  settings?: Settings;
  accounts?: Account[];
  folders?: Role[];
  userFolders?: UserFolder[];
  drafts?: StoredDraft[];
  scheduled?: ScheduledItem[];
  unread?: UnreadAll;
  folderUnread?: FolderUnread[];
  inbox?: FirstPage;
}

/** Teto da espera pelo núcleo (o banco local responde em poucos ms). Passou disso, a tela sobe sem os dados e cada parte busca o seu, como antes. */
const BOOT_WAIT_MS = 400;

const got: BootData = {};
const keep = <K extends keyof BootData>(key: K, load: () => Promise<BootData[K]>) =>
  load().then((v) => { got[key] = v; }).catch(() => {});

// O que desenha a primeira tela: a montagem espera por estes.
const screen = Promise.all([
  keep("settings", () => api.settings()),
  keep("accounts", () => api.listAccounts()),
  keep("folders", () => api.folders()),
  keep("userFolders", () => api.userFolders()),
  keep("inbox", () => firstPage("inbox")),
]);
// Contadores e listas secundárias: entram se chegarem a tempo, sem segurar a montagem.
void keep("unread", () => api.unreadCounts());
void keep("folderUnread", () => api.userFolderUnread());
void keep("drafts", () => api.listDrafts());
void keep("scheduled", () => api.listScheduled());

/** O que chegou a tempo. Preenchido em `bootReady`, que o `main.tsx` espera antes de montar; resposta atrasada não entra (a tela já buscou por conta própria). */
export let boot: BootData = {};

export const bootReady: Promise<void> = Promise.race([screen, new Promise((r) => setTimeout(r, BOOT_WAIT_MS))]).then(() => {
  boot = { ...got };
});
