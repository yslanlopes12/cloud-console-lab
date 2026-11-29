import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApiError, api, downloadObject, pathFor, uploadObject, type Deletion, type ObjectPage, type ObjectRow } from "./api";
import { Confirmation, ErrorMessage, Flash, Loading, Modal, copyValue, errorCode, formattedDate, sizeLabel, useNotice, useTask } from "./ui";

export function Objects({ bucket }: { bucket: string }) {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const prefix = params.get("prefix") ?? "";
  const [filter, setFilter] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [modal, setModal] = useState<"folder" | "delete" | "upload" | null>(null);
  const [details, setDetails] = useState("");
  const [folder, setFolder] = useState("");
  const [folderError, setFolderError] = useState("");
  const [paging, setPaging] = useState<{ context: string; tokens: string[] }>({ context: "", tokens: [] });
  const context = JSON.stringify([prefix, filter]);
  const tokens = paging.context === context ? paging.tokens : [];
  const base = pathFor(bucket);
  const cache = useQueryClient();
  const notice = useNotice();
  const task = useTask();
  const query = useQuery({
    queryKey: ["objects", bucket, prefix, filter, tokens.at(-1)],
    queryFn: () => api<ObjectPage>(base + "/objects?" + new URLSearchParams({ prefix, search: filter, ...(tokens.at(-1) ? { cursor: tokens.at(-1)! } : {}) })),
  });
  const rows = query.data?.rows ?? [];
  const selected = rows.filter(row => selection.includes(row.key));
  const one = selected.length === 1 && !selected[0].folder ? selected[0] : undefined;

  function changePrefix(value: string) {
    setSelection([]);
    setFilter("");
    setPaging({ context: "", tokens: [] });
    setParams(value ? { prefix: value } : {});
  }
  function refresh() {
    return Promise.all([cache.invalidateQueries({ queryKey: ["objects", bucket] }), cache.invalidateQueries({ queryKey: ["snapshot"] })]);
  }
  function createFolder(event: FormEvent) {
    event.preventDefault();
    void task.run(async () => {
      const name = folder.trim().replace(/\/+$/, "");
      await api(base + "/folders", "POST", { prefix, name });
      setModal(null);
      notice({ kind: "ok", key: "folderCreated", values: { name } });
      await refresh();
    }, setFolderError);
  }
  function remove() {
    void task.run(async () => {
      const result = await api<Deletion>(base + "/delete-objects", "POST", {
        confirmation: "permanently-delete",
        items: selected.map(row => ({ key: row.key, prefix: row.folder })),
      });
      setModal(null);
      setSelection([]);
      notice(result.failed.length
        ? { kind: "er", key: "partialDelete", values: { count: result.failed.length } }
        : { kind: "ok", key: "deletedObjects" });
      await refresh();
    });
  }
  async function copy(row: ObjectRow) {
    const value = `s3://${bucket}/${row.key}`;
    await copyValue(value);
    notice({ kind: "ok", key: "copiedUri", values: { value } });
  }

  return <section className="card">
    <div className="row"><h2>{t("objects")} <span className="mut">({rows.length})</span></h2></div>
    <p className="mut">{t("objectsHelp")}</p>
    <div className="row gap-bottom">
      <button className="btn" aria-label={t("refresh")} onClick={() => void query.refetch()} disabled={query.isFetching}>⟳</button>
      <button className="btn g" disabled={!one} onClick={() => one && void task.run(() => copy(one))}>⧉ {t("copyUri")}</button>
      <button className="btn g" disabled={!one} onClick={() => one && void task.run(() => downloadObject(bucket, one.key))}>{t("download")}</button>
      <button className="btn g" disabled={!selected.length} onClick={() => setModal("delete")}>{t("delete")}</button>
      <button className="btn g" onClick={() => { setFolder(""); setFolderError(""); setModal("folder"); }}>{t("createFolder")}</button>
      <button className="btn p" onClick={() => setModal("upload")}>{t("upload")}</button>
    </div>
    {prefix && <nav className="crumb" aria-label={t("navigation")}><button className="link-button" onClick={() => changePrefix("")}>{bucket}</button>
      {prefix.match(/[^/]*\//g)?.map((piece, index, parts) => <span key={index}>
        / <button className="link-button" onClick={() => changePrefix(parts.slice(0, index + 1).join(""))}>{piece.slice(0, -1) || "/"}</button>
      </span>)}
    </nav>}
    <div className="row gap-bottom">
      <label className="grow-search"><span className="sr-only">{t("findObjects")}</span>
        <input type="text" placeholder={t("findObjects")} value={filter} onChange={event => { setFilter(event.target.value); setSelection([]); }} />
      </label>
      <span className="sp" />
      <button className="link-button" aria-label={t("previous")} disabled={!tokens.length} onClick={() => {
        setPaging({ context, tokens: tokens.slice(0, -1) }); setSelection([]);
      }}>‹</button>
      <b>{tokens.length + 1}</b>
      <button className="link-button" aria-label={t("next")} disabled={!query.data?.next} onClick={() => {
        if (query.data?.next) { setPaging({ context, tokens: [...tokens, query.data.next] }); setSelection([]); }
      }}>›</button>
    </div>
    {query.isPending ? <Loading /> : query.error ? <Flash notice={{ kind: "er", key: "errors." + errorCode(query.error) }} /> :
      <div className="tw"><table><thead><tr><th scope="col" className="select-cell"><span className="sr-only">{t("objects")}</span></th>
        {["name", "type", "modified", "size", "storageClass"].map(item => <th key={item} scope="col">{t(item)}</th>)}
      </tr></thead><tbody>
        {rows.map(row => {
          const name = row.key.slice(prefix.length);
          const checked = selection.includes(row.key);
          return <tr key={row.key} className={checked ? "sel" : ""}>
            <td><input type="checkbox" aria-label={t("selectBucket", { name })} checked={checked}
              onChange={event => setSelection(event.target.checked ? [...selection, row.key] : selection.filter(key => key !== row.key))} /></td>
            <td><button className="link-button" onClick={() => row.folder ? changePrefix(row.key) : setDetails(row.key)}>
              {row.folder && <span className="folder-icon" aria-hidden>📁</span>}{name}</button></td>
            <td>{row.folder ? t("folder") : name.includes(".") ? name.split(".").at(-1) : "—"}</td>
            <td data-dynamic-date>{formattedDate(row.modified, i18n.language)}</td><td>{sizeLabel(row.size, i18n.language)}</td>
            <td>{row.storageClass === "STANDARD" ? t("standard") : row.storageClass ?? "—"}</td>
          </tr>;
        })}
        {!rows.length && <tr><td className="empty" colSpan={6}>{filter ? t("noMatches") : <>
          <b>{t("noObjects")}</b><br />{t("noObjectsHelp")}<br /><br />
          <button className="btn" onClick={() => setModal("upload")}>{t("upload")}</button></>}</td></tr>}
      </tbody></table></div>}
    {modal === "folder" && <Modal title={t("createFolder")} close={() => setModal(null)} busy={task.busy}><form onSubmit={createFolder}>
      <p className="mut">{t("folderHelp")}</p>
      <label className="lbl" htmlFor="folder-name">{t("folderName")}</label>
      <input id="folder-name" type="text" autoFocus placeholder={t("folderPlaceholder")} value={folder}
        onChange={event => { setFolder(event.target.value); setFolderError(""); }} />
      {folderError && <ErrorMessage code={folderError} />}
      <div className="button-set field-row"><button type="button" className="btn g" disabled={task.busy} onClick={() => setModal(null)}>{t("cancel")}</button>
        <button className="btn p" disabled={!folder.trim() || task.busy}>{t("createFolder")}</button></div>
    </form></Modal>}
    {modal === "delete" && <Confirmation title={t("deleteObjects")} description={t("deleteObjectsText")} expected={t("permanentlyDelete")}
      label={t("deleteObjectsAction")} onConfirm={remove} close={() => setModal(null)} busy={task.busy} />}
    {modal === "upload" && <Upload bucket={bucket} prefix={prefix} close={() => setModal(null)} changed={refresh} />}
    {details && <ObjectDetails bucket={bucket} object={details} close={() => setDetails("")} />}
  </section>;
}

function ObjectDetails({ bucket, object, close }: { bucket: string; object: string; close: () => void }) {
  const { t, i18n } = useTranslation();
  const query = useQuery({
    queryKey: ["objectDetails", bucket, object],
    queryFn: () => api<{ contentType?: string; size: number; metadata: Record<string, string> }>(
      pathFor(bucket) + "/object/details?" + new URLSearchParams({ key: object })),
  });
  return <Modal title={t("objectDetails")} close={close}><p><code>{object}</code></p>
    {query.isPending && <Loading />}
    {query.error && <ErrorMessage code={errorCode(query.error)} />}
    {query.data && <><dl className="kv"><div><dt>Content-Type</dt><dd>{query.data.contentType ?? "—"}</dd></div>
      <div><dt>{t("size")}</dt><dd>{sizeLabel(query.data.size, i18n.language)}</dd></div></dl>
      <h3>{t("metadata")}</h3><pre>{Object.entries(query.data.metadata).map(([key, value]) => `${key}: ${value}`).join("\n") || "—"}</pre></>}
  </Modal>;
}

type QueueItem = { key: string; file: File; progress: number; error?: string };

function Upload({ bucket, prefix, close, changed }: { bucket: string; prefix: string; close: () => void; changed: () => Promise<unknown> }) {
  const { t, i18n } = useTranslation();
  const notice = useNotice();
  const filesInput = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const destination = `s3://${bucket}/${prefix}`;
  function add(files: FileList) {
    const added = Array.from(files, file => ({
      key: prefix + (file.webkitRelativePath || file.name), file, progress: 0,
    }));
    setQueue(previous => [...new Map([...previous, ...added].map(item => [item.key, item])).values()]);
  }
  function update(key: string, values: Partial<QueueItem>) {
    setQueue(previous => previous.map(item => item.key === key ? { ...item, ...values } : item));
  }
  async function send() {
    if (running.current) return;
    const pending = queue.filter(item => item.progress !== 100);
    if (!pending.length) return;
    running.current = true;
    setBusy(true);
    let next = 0, passed = queue.length - pending.length, failed = 0;
    async function worker() {
      while (next < pending.length) {
        const item = pending[next++];
        update(item.key, { progress: 0, error: undefined });
        try {
          if (item.file.size > 10 * 1024 * 1024) throw new ApiError("UploadSize");
          await uploadObject(bucket, item.key, item.file, progress => update(item.key, { progress }));
          passed++;
        } catch (error) {
          failed++;
          update(item.key, { error: errorCode(error) });
        }
      }
    }
    await Promise.all([worker(), worker()]);
    await changed();
    running.current = false;
    setBusy(false);
    if (!failed) {
      close();
      notice({ kind: "ok", key: "uploadSucceeded", values: { count: passed, destination } });
    } else notice({ kind: "er", key: "uploadPartial", values: { passed, failed } });
  }
  return <Modal title={t("upload")} wide close={close} busy={busy}>
    <p>{t("destination")} <code>{destination}</code></p>
    <div className="row">
      <input ref={filesInput} type="file" multiple hidden aria-label={t("addFiles")} onChange={event => {
        if (event.target.files) add(event.target.files);
        event.target.value = "";
      }} />
      <button className="btn" disabled={busy} onClick={() => filesInput.current?.click()}>{t("addFiles")}</button>
      <label className="btn">{t("addFolder")}<input className="sr-only" type="file" multiple
        ref={node => { node?.setAttribute("webkitdirectory", ""); }}
        aria-label={t("addFolder")} disabled={busy} onChange={event => {
          if (event.target.files) add(event.target.files);
          event.target.value = "";
        }} /></label>
    </div>
    <div className="drop field-row" onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      if (!busy) add(event.dataTransfer.files);
    }}>{t("uploadDrop")}</div>
    {queue.length > 0 && <div className="tw"><table><thead><tr>
      {[t("name"), t("size"), t("upload"), t("delete")].map(label => <th scope="col" key={label}>{label}</th>)}
    </tr></thead><tbody>{queue.map(item => <tr key={item.key}><td>{item.key}</td>
      <td>{sizeLabel(item.file.size, i18n.language)}</td><td><progress className="progress" value={item.progress} max={100} aria-label={item.key} /><br />
        {item.error ? <ErrorMessage code={item.error} /> : item.progress === 100 ? t("uploadDone") : item.progress ? item.progress + "%" : t("uploadReady")}</td>
      <td><button className="link-button" aria-label={t("delete") + " " + item.key} disabled={busy || item.progress === 100}
        onClick={() => setQueue(queue.filter(row => row.key !== item.key))}>×</button></td></tr>)}</tbody></table></div>}
    <div className="button-set field-row"><button type="button" className="btn g" disabled={busy} onClick={close}>{t("cancel")}</button>
      <button className="btn p" disabled={busy || !queue.some(item => item.progress < 100)} onClick={() => void send()}>{t("upload")}</button></div>
  </Modal>;
}
