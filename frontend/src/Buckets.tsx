import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, bucketsPath, pathFor, type Bucket, type Deletion } from "./api";
import { Card, Confirmation, Crumbs, ErrorMessage, Flash, Loading, copyValue, errorCode, formattedDate, regionLabel, sizeLabel, useNotice, useTask } from "./ui";

const pageSize = 20;

export function BucketList() {
  const { t, i18n } = useTranslation();
  const notice = useNotice();
  const task = useTask();
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ["buckets"], queryFn: () => api<Bucket[]>(bucketsPath) });
  const [expanded, setExpanded] = useState(false);
  const metrics = useQuery({
    queryKey: ["snapshot"], enabled: expanded,
    queryFn: () => api<{ size: number; count: number; updated: string }>("/s3/snapshot"),
  });
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState("");
  const [modal, setModal] = useState<"empty" | "delete" | null>(null);
  const [sort, setSort] = useState<{ key: keyof Bucket; ascending: boolean }>({ key: "name", ascending: true });
  const rows = (query.data ?? []).filter(bucket => bucket.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (a[sort.key] ?? "").localeCompare(b[sort.key] ?? "") * (sort.ascending ? 1 : -1));
  const last = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const current = Math.min(last, page);
  const visible = rows.slice(current * pageSize, (current + 1) * pageSize);
  const selected = visible.find(bucket => bucket.name === chosen);
  const unavailable = (key: string) => notice({ kind: "in", key: "noticeUnavailable", values: { item: t(key) } });

  function order(key: keyof Bucket) {
    setSort({ key, ascending: sort.key === key ? !sort.ascending : true });
    setPage(0);
  }

  function confirm() {
    if (!selected || !modal) return;
    const name = selected.name;
    void task.run(async () => {
      if (modal === "empty") {
        const result = await api<Deletion>(pathFor(name) + "/empty", "POST", { confirmation: "permanently-delete" });
        notice(result.failed.length
          ? { kind: "er", key: "partialDelete", values: { count: result.failed.length } }
          : { kind: "ok", key: "emptied", values: { bucket: name } });
      } else {
        await api(pathFor(name), "DELETE", { confirmation: name });
        setChosen("");
        notice({ kind: "ok", key: "deletedBucket", values: { bucket: name } });
      }
      setModal(null);
      await Promise.all([cache.invalidateQueries({ queryKey: ["buckets"] }), cache.invalidateQueries({ queryKey: ["snapshot"] })]);
    }, code => {
      setModal(null);
      notice(code === "BucketNotEmpty"
        ? { kind: "er", key: "bucketNotEmpty", values: { bucket: name } }
        : { kind: "er", key: "errors." + code });
    });
  }

  const sortable = (key: keyof Bucket, label: string) =>
    <th scope="col" aria-sort={sort.key === key ? (sort.ascending ? "ascending" : "descending") : undefined}>
      <button className="link-button sort" onClick={() => order(key)}>{t(label)} <span aria-hidden>{sort.key === key && sort.ascending ? "▴" : "▾"}</span></button>
    </th>;

  return <>
    <aside className="community">
      <img src="/builder-group.svg" alt="" width="50" height="50" />
      <div><span>CESUPA</span><strong>AWS Student Builder Group</strong>
        <p>{t("communityWorkshop")}</p></div>
    </aside>
    <section className="card">
      <div className="row">
        <button className="link-button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="snapshot"
          aria-label={t("snapshot")}>{expanded ? "▼" : "▶"}</button>
        <h2>{t("snapshot")}</h2><span className="badge">{t("allRegions")}</span>
        <span className="sp" /><button className="btn" onClick={() => unavailable("lensDashboard")}>{t("lensDashboard")}</button>
      </div>
      <p className="mut">{t("snapshotHelp")}</p>
      {expanded && <div id="snapshot">
        {metrics.isPending && <Loading />}
        {metrics.error && <ErrorMessage code={errorCode(metrics.error)} />}
        {metrics.data && <><dl className="kv"><div><dt>{t("storage")}</dt><dd>{sizeLabel(metrics.data.size, i18n.language)}</dd></div>
          <div><dt>{t("objectCount")}</dt><dd>{new Intl.NumberFormat(i18n.language).format(metrics.data.count)}</dd></div></dl>
          <p className="mut">{t("updated", { date: formattedDate(metrics.data.updated, i18n.language) })}</p></>}
      </div>}
    </section>
    <nav className="tabs" aria-label={t("buckets")}><span className="tab on" aria-current="page">{t("generalBuckets")}</span>
      <button className="tab" onClick={() => unavailable("directory")}>{t("directory")}</button>
    </nav>
    <section className="card">
      <div className="collection-head"><div className="row"><h1>{t("generalBuckets")} <span className="mut">({rows.length})</span></h1>
        <span className="badge">{t("allRegions")}</span>
      </div>
      <div className="row pill-actions">
        <button className="btn" aria-label={t("refresh")} title={t("refresh")} onClick={() => void query.refetch()} disabled={query.isFetching}>⟳</button>
        <button className="btn g" disabled={!selected} onClick={() => selected && void task.run(async () => {
          const value = "arn:aws:s3:::" + selected.name;
          await copyValue(value);
          notice({ kind: "ok", key: "copiedArn", values: { value } });
        })}>⧉ {t("copyArn")}</button>
        <button className="btn g" disabled={!selected} onClick={() => setModal("empty")}>{t("empty")}</button>
        <button className="btn g" disabled={!selected} onClick={() => setModal("delete")}>{t("delete")}</button>
        <Link className="btn p" to="/buckets/create">{t("createBucket")}</Link>
      </div>
      </div><p className="mut">{t("bucketIntro")}</p>
      <div className="row gap-bottom">
        <label className="grow-search"><span className="sr-only">{t("findBuckets")}</span>
          <input type="text" placeholder={t("findBuckets")} value={filter} onChange={event => { setFilter(event.target.value); setPage(0); }} />
        </label>
        <span className="sp" />
        <button className="link-button" disabled={current <= 0} aria-label={t("previous")} onClick={() => setPage(current - 1)}>‹</button>
        <b>{current + 1}</b>
        <button className="link-button" disabled={current >= last} aria-label={t("next")} onClick={() => setPage(current + 1)}>›</button>
      </div>
      {query.isPending ? <Loading /> : query.error ? <Flash notice={{ kind: "er", key: "errors." + errorCode(query.error) }} /> :
        <div className="tw"><table><thead><tr><th className="select-cell" scope="col"><span className="sr-only">{t("buckets")}</span></th>
          {sortable("name", "name")}{sortable("region", "region")}<th scope="col">{t("analyzer")}</th>{sortable("created", "date")}
        </tr></thead><tbody>
          {visible.map(bucket => <tr key={bucket.name} className={chosen === bucket.name ? "sel" : ""}>
            <td><input type="radio" name="selected-bucket" aria-label={t("selectBucket", { name: bucket.name })}
              checked={chosen === bucket.name} onChange={() => setChosen(bucket.name)} /></td>
            <td><Link to={"/buckets/" + encodeURIComponent(bucket.name)}>{bucket.name}</Link></td>
            <td>{regionLabel(t, bucket.region)} {bucket.region}</td>
            <td><button className="link-button" onClick={() => unavailable("analyzer")}>{t("analyzerLink", { region: bucket.region })}</button></td>
            <td data-dynamic-date>{formattedDate(bucket.created, i18n.language)}</td>
          </tr>)}
          {!visible.length && <tr><td colSpan={5} className="empty">{filter ? t("noMatches") : <><b>{t("noBuckets")}</b><br />{t("noBucketsHelp")}</>}</td></tr>}
        </tbody></table></div>}
    </section>
    {modal && selected && <Confirmation
      title={t(modal === "empty" ? "emptyBucket" : "deleteBucket", { bucket: selected.name })}
      description={t(modal === "empty" ? "emptyText" : "deleteBucketText")}
      expected={modal === "empty" ? t("permanentlyDelete") : selected.name}
      label={t(modal === "empty" ? "empty" : "deleteBucketAction")}
      onConfirm={confirm} close={() => setModal(null)} busy={task.busy} />}
  </>;
}

export function BlockInput({ block, setBlock, confirmed, setConfirmed }: {
  block: boolean; setBlock: (value: boolean) => void; confirmed: boolean; setConfirmed: (value: boolean) => void;
}) {
  const { t } = useTranslation();
  return <>
    <label><input type="checkbox" checked={block} onChange={event => { setBlock(event.target.checked); setConfirmed(false); }} /> <b>{t("blockPublic")}</b></label>
    <p className="mut">{t("blockHelp")}</p>
    {!block && <div className="fl er"><div><b>{t("blockWarning")}</b><br />
      <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /> {t("blockAcknowledge")}</label>
    </div></div>}
  </>;
}

export function CreateBucket({ region }: { region: string }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [block, setBlock] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [versioning, setVersioning] = useState(false);
  const [error, setError] = useState("");
  const cache = useQueryClient();
  const navigate = useNavigate();
  const notice = useNotice();
  const task = useTask();
  function create(event: FormEvent) {
    event.preventDefault();
    setError("");
    void task.run(async () => {
      const result = await api<{ bucket: string; failedSettings: string[] }>(bucketsPath, "POST", {
        name, region, versioning, block, acknowledged: confirmed,
      });
      await Promise.all([cache.invalidateQueries({ queryKey: ["buckets"] }), cache.invalidateQueries({ queryKey: ["snapshot"] })]);
      navigate("/");
      notice({
        kind: result.failedSettings.length ? "er" : "ok", key: result.failedSettings.length ? "createdPartial" : "created",
        values: { bucket: result.bucket }, href: "/buckets/" + encodeURIComponent(result.bucket),
      });
    }, setError);
  }
  return <>
    <Crumbs leaf={t("createBucket")} /><h1>{t("createBucket")}</h1><p className="mut">{t("bucketIntro")}</p>
    <form onSubmit={create} noValidate>
      <Card title={t("general")}>
        <div className="field-row"><b>{t("region")}</b><div>{regionLabel(t, region)} {region}</div></div>
        <div className="field-row"><label className="lbl" htmlFor="bucket-name">{t("bucketName")}</label>
          <input id="bucket-name" type="text" placeholder="myawsbucket" autoComplete="off" value={name}
            onChange={event => { setName(event.target.value); setError(""); }} aria-invalid={error.startsWith("Bucket")} aria-describedby="bucket-name-help" />
          {error.startsWith("Bucket") && <ErrorMessage code={error} />}
          <p className="help" id="bucket-name-help">{t("bucketNameHelp")}</p>
        </div>
        <b>{t("copySettings")}</b> <em>– {t("optional")}</em><p className="help">{t("copySettingsHelp")}</p>
        <button type="button" className="btn" onClick={() => notice({ kind: "in", key: "noticeUnavailable", values: { item: t("copySettings") } })}>{t("chooseBucket")}</button>
        <p className="help">{t("format")}</p>
      </Card>
      <Card title={t("ownership")}><p>{t("ownershipHelp")}</p><div className="row">
        <label className="opt on"><input type="radio" name="ownership" checked readOnly /><span><b>{t("aclDisabled")}</b><br /><span className="mut">{t("aclDisabledHelp")}</span></span></label>
        <label className="opt"><input type="radio" name="ownership" disabled /><span><b>{t("aclEnabled")}</b><br /><span className="mut">{t("noticeUnavailable", { item: t("aclEnabled") })}</span></span></label>
      </div><p>{t("ownerEnforced")}</p></Card>
      <Card title={t("blockSettings")}><div className="field-row">
        <BlockInput block={block} setBlock={setBlock} confirmed={confirmed} setConfirmed={setConfirmed} />
        {error === "PublicAccessAcknowledgement" && <ErrorMessage code={error} />}
      </div></Card>
      <Card title={t("versioning")}><p className="mut">{t("versionHelp")}</p><div className="row">
        {[false, true].map(value => <label key={String(value)}><input type="radio" name="versioning" checked={versioning === value} onChange={() => setVersioning(value)} /> {t(value ? "enable" : "disable")}</label>)}
      </div></Card>
      <Card title={t("encryption")}><p className="mut">{t("encryptionHelp")}</p><div className="options">
        {["sseS3", "sseKms", "dsseKms"].map((item, index) => <label key={item}><input type="radio" name="encryption" checked={index === 0} readOnly disabled={index !== 0} /> {t(item)}</label>)}
        <p className="mut">{t("noticeUnavailable", { item: "KMS" })}</p>
      </div></Card>
      {error && !error.startsWith("Bucket") && error !== "PublicAccessAcknowledgement" && <ErrorMessage code={error} />}
      <div className="row r"><Link className="btn g" to="/">{t("cancel")}</Link><button className="btn p" disabled={task.busy}>{t("createBucket")}</button></div>
    </form>
  </>;
}
