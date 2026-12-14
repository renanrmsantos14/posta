/** Campos de um link `mailto:` (RFC 6068), prontos para o painel de escrita. */
export interface Mailto {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
}

/** `+` é literal em mailto (endereço com tag); `%` solto fica como está; escape fora de UTF-8 é lido como Latin-1 (links antigos). */
const decode = (s: string) =>
  s.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return String.fromCharCode(...run.slice(1).split("%").map((h) => parseInt(h, 16)));
    }
  });

export function parseMailto(url: string): Mailto {
  const [path = "", query = ""] = url.replace(/^mailto:/i, "").split(/\?(.*)/s);
  const out: Mailto = { to: decode(path), cc: "", bcc: "", subject: "", body: "" };
  for (const pair of query.split("&")) {
    const [name = "", value = ""] = pair.split(/=(.*)/s);
    const key = name.toLowerCase();
    if (key === "to" || key === "cc" || key === "bcc") out[key] = [out[key], decode(value)].filter(Boolean).join(", ");
    else if (key === "subject") out.subject = decode(value).replace(/[\r\n]+/g, " ");
    else if (key === "body") out.body = decode(value).replace(/\r\n?/g, "\n");
  }
  return out;
}
