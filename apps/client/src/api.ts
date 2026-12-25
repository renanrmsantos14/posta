// Contrato com o núcleo Rust. No navegador (sem Tauri) usa dados de exemplo para desenvolver a UI.
import { invoke } from "@tauri-apps/api/core";
import { parseBox, parseCat } from "./views";
import type { Rule, ScheduledItem } from "./productivity";
import type { Digest } from "./digest";

/** Resultado de aplicar regras à Entrada. */
export interface RulesReport {
  /** Mensagens que mudaram. */
  changed: number;
  /** Pastas de destino citadas por regras que não existem (nada foi movido para elas). */
  missing_folders: string[];
}

export type Security = "tls" | "starttls" | "plaintext";
export type Provider = "google" | "microsoft";

/** Client IDs do login Google/Microsoft digitados nas configurações (valem mais que os embutidos no build). */
export interface OauthConfig {
  google_id: string;
  google_secret: string;
  microsoft_id: string;
}
export interface OauthConfigView extends OauthConfig {
  built_in_google: boolean;
  built_in_microsoft: boolean;
}

export const PROVIDER_LABEL: Record<Provider, string> = { google: "Google", microsoft: "Microsoft" };
/** Provedor do login da conta, ou null quando ela entra com senha. */
export const providerOf = (a: Pick<Account, "auth">): Provider | null => (a.auth && a.auth !== "password" ? a.auth : null);

export interface SmtpServer {
  host: string;
  port: number;
  security: Security;
}

export interface Account {
  id: string;
  host: string;
  port: number;
  security: Security;
  username: string;
  /** Nome de exibição no From dos envios. */
  name?: string | null;
  smtp?: SmtpServer | null;
  /** Ausente em contas antigas = senha. */
  auth?: "password" | Provider;
}

/** Resultado da descoberta do domínio no assistente de conta (`detect_provider`). */
export type Hosting = "microsoft" | "google" | "other";
export interface ServerGuess { host: string; port: number; security: Security }
export interface Detection { imap: ServerGuess | null; smtp: ServerGuess | null; hosting: Hosting | null }

/** Etapas do teste de conexão e causa da falha (`check_account`); o texto cru vai em `detail`. */
export type CheckStep = "connect" | "login" | "smtp";
export type FailKind = "dns" | "timeout" | "refused" | "tls" | "auth" | "imap_disabled" | "offline" | "unknown";
export interface CheckFailure { step: CheckStep; kind: FailKind; detail: string }

export interface NewAccount extends Omit<Account, "id"> {
  password: string;
}

export interface MessageSummary {
  id: number;
  account: string;
  uid: number;
  from_name: string;
  from_addr: string;
  subject: string;
  /** Unix, em segundos. */
  date: number;
  snippet: string;
  seen: boolean;
  /** Estrela (`\Flagged`). */
  flagged: boolean;
  /** Papel da pasta onde a mensagem está. */
  role: Role | null;
  /** Fio (conversa) da conta; 0 = sem fio. */
  thread_id: number;
  /** Mensagens do fio, em qualquer pasta. */
  thread_count: number;
  /** Id da categoria colorida (local), se houver. */
  category?: string | null;
  /** Fixada no topo da lista (local). */
  pinned?: boolean;
  /** Importância pedida pelo remetente: 1 alta, -1 baixa, ausente/0 normal. */
  importance?: number;
  /** Tamanho no servidor, em bytes; 0 ou ausente = ainda não conhecido. */
  size?: number;
}

export interface Attachment {
  name: string;
  mime: string;
  /** Bytes. */
  size: number;
  /** Posição da parte na mensagem; vale para `saveAttachment`. */
  index: number;
}

/** Convite de reunião (primeiro `VEVENT`). `start`/`end` são hora de parede `AAAA-MM-DDTHH:MM:SS`; quem converte o fuso é a tela. */
export interface Invite {
  summary: string;
  start: string;
  end: string | null;
  all_day: boolean;
  /** "UTC", o TZID do `.ics` (nome IANA ou do Windows) ou null (hora local). */
  tzid: string | null;
  location: string;
  organizer_name: string;
  organizer_addr: string;
  attendees: number;
  method: string;
  /** `Attachment.index` do `.ics`. */
  attachment: number | null;
  /** Reunião única, na primeira versão: sem repetição nem alteração que só o corpo conta. */
  simple: boolean;
}

/** E-mail que veio dentro do outro (`message/rfc822`). */
export interface InnerMessage {
  from_name: string;
  from_addr: string;
  subject: string;
  /** Unix, em segundos; 0 = sem data. */
  date: number;
  body_text: string;
  /** Vazio = usar `body_text`. */
  body_html: string;
  /** `Attachment.index` do `.eml`. */
  attachment: number | null;
}

/** O que o leitor mostra além do corpo; chave ausente = nada a mostrar. */
export interface Extras {
  invite?: Invite;
  inner?: InnerMessage[];
  notice?: "tnef";
}

/** Arquivo anexado ao rascunho; `data` é o conteúdo em base64. */
export interface OutAttachment {
  name: string;
  mime: string;
  data: string;
}

/** Cancelamento de inscrição oferecido pelo cabeçalho `List-Unsubscribe`. */
export interface Unsubscribe {
  url: string | null;
  mailto: string | null;
  one_click: boolean;
}

export interface MessageDetail extends MessageSummary {
  body_text: string;
  /** HTML original; vazio quando a mensagem só tem texto. */
  body_html: string;
  /** Reply-To, ou o remetente. */
  reply_addr: string;
  attachments: Attachment[];
  /** Endereços de To e Cc, separados por vírgula (para responder a todos). */
  to_addrs: string;
  cc_addrs: string;
  /** Só o texto novo, sem a citação (corte do núcleo); null/ausente = nada a recolher. */
  fresh?: string | null;
  extras?: Extras;
}

export interface Draft {
  account: string;
  /** Id local da mensagem respondida. */
  reply_to: number | null;
  to: string;
  subject: string;
  /** Texto simples (parte `text/plain`); no Composer é derivado de `html`. */
  body: string;
  /** Corpo formatado; ausente = só texto. */
  html?: string;
  /** Vários endereços separados por vírgula ou ponto e vírgula. */
  cc?: string;
  bcc?: string;
  attachments?: OutAttachment[];
  /** Remetente alternativo (alias da conta); ausente = o endereço da conta. */
  from?: string;
  /** Importância no envio (`Importance`/`X-Priority`); ausente = normal. Não é guardada no rascunho. */
  importance?: "high" | "low";
}

/** Rascunho salvo localmente pelo Composer. */
export interface StoredDraft {
  id: string;
  account: string;
  reply_to: number | null;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  /** Vazio em rascunhos só de texto (versões antigas). */
  html?: string;
  /** Unix, em segundos. */
  updated: number;
}

/** Pessoa já vista nas mensagens, para autocompletar destinatários. */
export interface Contact {
  name: string;
  addr: string;
  count: number;
}

/** Configurações: `signatures` e `sigdef:<id da conta>` (assinaturas, ver signatures.ts), `signature:<id da conta>` (assinatura antiga, texto simples), `composeFont` (fonte padrão de escrita, JSON), `aliases:<id da conta>` (um remetente por linha), `offlineN` (corpos baixados para leitura offline, padrão 200),
 * `notify` ("0" desliga as notificações), `group` ("0" desliga o agrupamento por conversa), `closeToTray` ("0" faz fechar a janela encerrar o app)
 * e `swipeRight`/`swipeLeft` (archive, trash, read, none). */
export type Settings = Record<string, string>;

export interface SendReport {
  saved_to_sent: boolean;
  warning: string | null;
  /** Sem rede: foi para a Caixa de saída e sai quando a conexão voltar. */
  queued: boolean;
}

/** Página da lista por cursor; `next` é o cursor da seguinte (null = acabou). */
export interface MessagePage {
  items: MessageSummary[];
  next: string | null;
}
/** Evento `mail-delta`: ids locais que chegaram, mudaram ou sumiram depois de uma sincronização. */
export interface MailDelta {
  account: string;
  mailbox: string;
  inserted: number[];
  changed: number[];
  removed: number[];
  /** Só chegaram corpos da pré-busca: não vem `mail-changed` junto. */
  bodiesOnly?: boolean;
}

export type Role = "inbox" | "sent" | "archive" | "trash" | "junk";
/** O que a barra lateral mostra: pastas reais, as virtuais "Com estrela" e "Todas as caixas" (Entrada de todas as contas), pastas do usuário e categorias. */
export type View = Role | "starred" | "all" | `box:${string}` | `cat:${string}`;

/** Pasta criada pelo usuário; `name` é o nome completo no servidor. */
export interface UserFolder {
  account: string;
  name: string;
  delimiter: string;
}

/** Não lidas de uma pasta do usuário. */
export interface FolderUnread {
  account: string;
  name: string;
  unread: number;
}

/** Arquivos temporários prontos para o arrasto nativo para fora do app, e a miniatura do cursor. */
export interface DragFiles {
  files: string[];
  icon: string;
}

/** Categoria colorida; `color` é uma chave da paleta (ver Categories.tsx). */
export interface Category {
  id: string;
  name: string;
  color: string;
}
/** Não lidas por pasta. */
export type UnreadCounts = Partial<Record<Role, number>>;
/** Não lidas por id de conta. */
export type UnreadAll = Record<string, UnreadCounts>;

export interface SyncResult {
  fetched: number;
  /** Mensagens no servidor nas pastas sincronizadas. */
  total: number;
  errors: string[];
  skipped: boolean;
  /** Sem rede: nada foi sincronizado; o app segue com o que está salvo. */
  offline: boolean;
}

/** Estado da fila offline: servidor alcançável, ações à espera dele e mensagens na Caixa de saída. */
export interface QueueStatus {
  online: boolean;
  pending: number;
  outbox: number;
}

/** Mensagem na Caixa de saída; `error` não vazio = o servidor recusou e ela ficou parada. */
export interface OutboxItem {
  id: number;
  account: string;
  to: string;
  subject: string;
  /** Unix, em segundos. */
  created: number;
  error: string;
}

export interface FlushReport {
  applied: number;
  discarded: number;
  sent: number;
  failed: number;
  offline: boolean;
}

/** Agendamento tirado da fila para editar: o conteúdo volta ao Composer. */
export interface ScheduledEdit extends Omit<Draft, "reply_to"> {
  id: string;
  reply_to: number | null;
  send_at: number;
}

/** Onde a busca olha; `kind` segue o enum do núcleo. */
export type SearchScope = { kind: "role"; role: Role } | { kind: "starred" } | { kind: "box"; account: string; mailbox: string } | { kind: "category"; id: string };

export function scopeOf(view: View): SearchScope {
  const box = parseBox(view);
  const cat = parseCat(view);
  if (box) return { kind: "box", account: box.account, mailbox: box.name };
  if (cat) return { kind: "category", id: cat };
  if (view === "starred") return { kind: "starred" };
  return { kind: "role", role: view === "all" ? "inbox" : (view as Role) };
}

export const isTauri = "__TAURI_INTERNALS__" in window;

export const api = isTauri
  ? {
      listAccounts: () => invoke<Account[]>("list_accounts"),
      addAccount: (account: NewAccount) =>
        invoke<Account>("add_imap_account", { account: { ...account, id: "" } }),
      detectProvider: (domain: string) => invoke<Detection>("detect_provider", { domain }),
      checkAccount: (account: NewAccount, step: CheckStep) => invoke<void>("check_account", { account: { ...account, id: "" }, step }),
      oauthProviders: () => invoke<Provider[]>("oauth_providers"),
      oauthLogin: (provider: Provider) => invoke<Account>("oauth_login", { provider }),
      oauthRelogin: (id: string) => invoke<void>("oauth_relogin", { id }),
      oauthConfigGet: () => invoke<OauthConfigView>("oauth_config_get"),
      oauthConfigSet: (config: OauthConfig) => invoke<void>("oauth_config_set", { config }),
      folders: () => invoke<Role[]>("list_folders"),
      sync: () => invoke<SyncResult>("sync_inbox"),
      syncFolder: (view: View, keep: number) => {
        const box = parseBox(view);
        return box
          ? invoke<SyncResult>("sync_user_folder", { account: box.account, folder: box.name, keep })
          : invoke<SyncResult>("sync_folder", { role: view, keep });
      },
      /** `sort`: `chave:direção` (veja `listSort.ts`); ausente = Data, mais recente primeiro. */
      list: (view: View, limit: number, offset: number, sort?: string) => {
        const box = parseBox(view);
        const cat = parseCat(view);
        if (box) return invoke<MessageSummary[]>("list_user_folder", { account: box.account, folder: box.name, limit, offset, sort });
        if (cat) return invoke<MessageSummary[]>("list_category", { category: cat, limit, offset, sort });
        return view === "starred"
          ? invoke<MessageSummary[]>("list_starred", { limit, offset, sort })
          : invoke<MessageSummary[]>("list_messages", { role: view === "all" ? "inbox" : view, limit, offset, sort });
      },
      listPage: (folder: Role, cursor: string | null, limit: number, sort?: string) => invoke<MessagePage>("list_messages_page", { folder, cursor, limit, sort }),
      summaries: (ids: number[]) => invoke<MessageSummary[]>("get_summaries", { ids }),
      search: (query: string, view: View) => {
        const box = parseBox(view);
        const cat = parseCat(view);
        if (box) return invoke<MessageSummary[]>("search_user_folder", { account: box.account, folder: box.name, query });
        if (cat) return invoke<MessageSummary[]>("search_category", { category: cat, query });
        return view === "starred"
          ? invoke<MessageSummary[]>("search_starred", { query })
          : invoke<MessageSummary[]>("search_messages", { query, role: view === "all" ? "inbox" : view });
      },
      searchFiltered: (query: string, view: View) => invoke<MessageSummary[]>("search_filtered", { scope: scopeOf(view), query }),
      searchServer: (query: string, view: View) => invoke<MessageSummary[]>("search_server", { scope: scopeOf(view), query }),
      applyRulesNow: (only?: string) => invoke<RulesReport>("apply_rules_now", { only: only ?? null }),
      countRuleMatches: (rule: Rule) => invoke<number>("count_rule_matches", { rule }),
      snooze: (ids: number[], until: number) => invoke<void>("snooze_messages", { ids, until }),
      unsnooze: (ids: number[]) => invoke<void>("unsnooze_messages", { ids }),
      setPinned: (ids: number[], pinned: boolean) => invoke<void>("set_pinned", { ids, pinned }),
      scheduleSend: (id: string, sendAt: number, draft: Draft) => invoke<void>("schedule_send", { id, sendAt, draft }),
      listScheduled: () => invoke<ScheduledItem[]>("list_scheduled"),
      dailyDigest: () => invoke<Digest>("daily_digest"),
      takeScheduled: (id: string) => invoke<ScheduledEdit | null>("take_scheduled", { id }),
      retryScheduled: (id: string) => invoke<boolean>("retry_scheduled", { id }),
      thread: (id: number) => invoke<MessageSummary[]>("thread_messages", { id }),
      userFolders: () => invoke<UserFolder[]>("list_user_folders"),
      createFolder: (account: string, parent: string | null, name: string) => invoke<UserFolder[]>("create_folder", { account, parent, name }),
      renameFolder: (account: string, folder: string, name: string) => invoke<UserFolder[]>("rename_folder", { account, folder, name }),
      deleteFolder: (account: string, folder: string) => invoke<UserFolder[]>("delete_folder", { account, folder }),
      countFolder: (account: string, folder: string) => invoke<number>("count_folder", { account, folder }),
      moveToFolder: (ids: number[], account: string, folder: string) => invoke<number>("move_to_folder", { ids, account, folder }),
      copyMany: (ids: number[], role: Role) => invoke<number>("copy_messages", { ids, role }),
      copyToFolder: (ids: number[], account: string, folder: string) => invoke<number>("copy_to_folder", { ids, account, folder }),
      userFolderUnread: () => invoke<FolderUnread[]>("user_folder_unread"),
      prepareDragEml: (ids: number[]) => invoke<DragFiles>("prepare_drag_eml", { ids }),
      prepareDragAttachment: (id: number, index: number) => invoke<DragFiles>("prepare_drag_attachment", { id, index }),
      setCategory: (ids: number[], category: string | null) => invoke<void>("set_category", { ids, category }),
      updateAccount: (account: Account, password: string | null) => invoke<Account>("update_account", { account, password }),
      move: (id: number, role: Role) => invoke<void>("move_message", { id, role }),
      moveMany: (ids: number[], role: Role) => invoke<void>("move_messages", { ids, role }),
      deleteForever: (id: number) => invoke<void>("delete_forever", { id }),
      deleteForeverMany: (ids: number[]) => invoke<void>("delete_forever_many", { ids }),
      setSeen: (ids: number[], seen: boolean) => invoke<void>("set_seen_many", { ids, seen }),
      setFlagged: (ids: number[], flagged: boolean) => invoke<void>("set_flagged_many", { ids, flagged }),
      unreadCounts: () => invoke<UnreadAll>("unread_counts"),
      open: (id: number) => invoke<MessageDetail | null>("open_message", { id }),
      loadBodies: (ids: number[]) => invoke<void>("load_bodies", { ids }),
      saveAttachment: (id: number, index: number, open: boolean) =>
        invoke<string>("save_attachment", { id, index, open }),
      readAttachment: (id: number, index: number) => invoke<ArrayBuffer>("read_attachment", { id, index }),
      saveEml: (id: number) => invoke<string>("save_eml", { id }),
      saveImage: (name: string, data: Uint8Array) => invoke<string>("save_image", { name, data: Array.from(data) }),
      unsubscribeInfo: (id: number) => invoke<Unsubscribe | null>("unsubscribe_info", { id }),
      cancelSubscription: (id: number, method: "one-click" | "mailto") => invoke<void>("cancel_subscription", { id, method }),
      getAutostart: () => invoke<boolean>("get_autostart"),
      setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
      takePendingMailto: () => invoke<string | null>("take_pending_mailto"),
      openDefaultMailSettings: () => invoke<void>("open_default_mail_settings"),
      forwardAttachments: (id: number) => invoke<OutAttachment[]>("forward_attachments", { id }),
      forwardAsEml: (ids: number[]) => invoke<OutAttachment[]>("forward_as_eml", { ids }),
      send: (draft: Draft) => invoke<SendReport>("send_message", { draft }),
      removeAccount: (id: string) => invoke<void>("remove_account", { id }),
      saveDraft: (draft: Omit<StoredDraft, "updated">) => invoke<void>("save_draft", { draft }),
      listDrafts: () => invoke<StoredDraft[]>("list_drafts"),
      deleteDraft: (id: string) => invoke<void>("delete_draft", { id }),
      suggestContacts: (query: string, limit: number) => invoke<Contact[]>("suggest_contacts", { query, limit }),
      settings: () => invoke<Settings>("get_settings"),
      setSetting: (key: string, value: string) => invoke<void>("set_setting", { key, value }),
      setFocused: (focused: boolean) => invoke<void>("set_focused", { focused }),
      requestNotifyPermission: () => invoke<boolean>("request_notify_permission"),
      queueStatus: () => invoke<QueueStatus>("queue_status"),
      flushQueue: () => invoke<FlushReport>("flush_queue"),
      listOutbox: () => invoke<OutboxItem[]>("list_outbox"),
      discardOutbox: (id: number) => invoke<void>("discard_outbox", { id }),
      retryOutbox: (id: number) => invoke<FlushReport>("retry_outbox", { id }),
    }
  // Dados de exemplo só no navegador (`pnpm dev`): no app eles ficam fora do pacote inicial.
  : (await import("./mock")).mockApi;

export type Api = typeof import("./mock").mockApi;
