import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApiError } from "./api";

export type Notice = { kind: "ok" | "er" | "in"; key: string; values?: Record<string, string | number>; href?: string };
export const NoticeContext = createContext<(notice: Notice | null) => void>(() => {});
export const useNotice = () => useContext(NoticeContext);

export function errorCode(error: unknown) {
  return error instanceof ApiError ? error.code : "InvalidRequest";
}

export function useTask() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const notice = useNotice();
  return {
    busy,
    async run(action: () => Promise<void>, onError?: (code: string) => void) {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      try { await action(); }
      catch (error) {
        const code = errorCode(error);
        if (onError) onError(code);
        else notice({ kind: "er", key: "errors." + code });
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
  };
}

export function Flash({ notice, clear }: { notice: Notice; clear?: () => void }) {
  const { t } = useTranslation();
  return <div className={"fl notice " + notice.kind} role={notice.kind === "er" ? "alert" : "status"}>
    <span>{t(notice.key, { ...notice.values, defaultValue: t("errors.InvalidRequest") })}{" "}
      {notice.href && <Link className="lk b" to={notice.href}>{t("viewDetails")}</Link>}
    </span>
    {clear && <button className="link-button x" aria-label={t("close")} onClick={clear}>×</button>}
  </div>;
}

export function ErrorMessage({ code }: { code: string }) {
  const { t } = useTranslation();
  return <p className="err" role="alert">{t("errors." + code, { defaultValue: t("errors.InvalidRequest") })}</p>;
}

export function Loading() {
  const { t } = useTranslation();
  return <p className="mut" role="status">{t("loading")}</p>;
}

export function Card({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return <section className="card"><div className="row"><h2>{title}</h2>{action && <><span className="sp" />{action}</>}</div>{children}</section>;
}

export function Crumbs({ leaf }: { leaf: string }) {
  const { t } = useTranslation();
  return <nav className="crumb" aria-label={t("navigation")}><Link to="/">Amazon S3</Link><span aria-hidden>›</span>
    <Link to="/">{t("buckets")}</Link><span aria-hidden>›</span><b aria-current="page">{leaf}</b>
  </nav>;
}

export function Modal({ title, children, close, busy = false, wide = false }: {
  title: string; children: ReactNode; close: () => void; busy?: boolean; wide?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog className={"mod" + (wide ? " wide" : "")} ref={ref} aria-labelledby="dialog-title"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <div className="row"><h2 id="dialog-title">{title}</h2><span className="sp" />
      <button className="link-button" aria-label={t("close")} disabled={busy} onClick={close}>×</button>
    </div>
    {children}
  </dialog>;
}

export function Confirmation({ title, description, expected, label, onConfirm, close, busy, instruction }: {
  title: string; description: string; expected: string; label: string; onConfirm: () => void; close: () => void; busy: boolean;
  instruction?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy && text === expected) onConfirm();
  };
  return <Modal title={title} close={close} busy={busy}><form onSubmit={submit}>
    <p>{description}</p>
    <label className="lbl" htmlFor="confirm-text">{t("confirmation")}</label>
    <div className="help" id="confirmation-instruction">{instruction ?? t("confirmType", { value: expected })}</div>
    <input id="confirm-text" type="text" value={text} onChange={event => setText(event.target.value)}
      aria-describedby="confirmation-instruction" autoComplete="off" autoFocus />
    <div className="button-set field-row"><button type="button" className="btn g" onClick={close} disabled={busy}>{t("cancel")}</button>
      <button className="btn p" type="submit" disabled={busy || text !== expected}>{label}</button>
    </div>
  </form></Modal>;
}

export function formattedDate(value: string | null, language: string) {
  return value ? new Intl.DateTimeFormat(language, {
    year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit",
    second: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo", timeZoneName: "shortOffset",
  }).format(new Date(value)) : "—";
}

export function sizeLabel(bytes: number | null, language: string) {
  if (bytes === null) return "—";
  const [value, unit] = bytes < 1024 ? [bytes, "B"] : bytes < 1048576 ? [bytes / 1024, "KB"] : [bytes / 1048576, "MB"];
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

export async function copyValue(value: string) {
  try { await navigator.clipboard.writeText(value); } catch { throw new ApiError("Clipboard"); }
}

export function regionLabel(t: ReturnType<typeof useTranslation>["t"], region: string) {
  return t("regions." + region, { defaultValue: region });
}
