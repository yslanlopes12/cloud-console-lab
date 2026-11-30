import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, pathFor, type AccessBlock, type PermissionDetails } from "./api";
import { Card, Confirmation, ErrorMessage, Loading, copyValue, errorCode, useNotice, useTask } from "./ui";

const guideUrl = "https://docs.aws.amazon.com/AmazonS3/latest/userguide/add-bucket-policy.html";
const policyRoute = (bucket: string) => "/buckets/" + encodeURIComponent(bucket) + "/permissions";

function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useTranslation();
  const task = useTask();
  const notice = useNotice();
  return <button type="button" className="btn" disabled={!value} onClick={() => void task.run(async () => {
    await copyValue(value);
    notice({ kind: "ok", key: "policyCopied", values: { label } });
  })}>{label}</button>;
}

export function PolicyCard({ bucket, policy, block }: { bucket: string; policy: string; block: AccessBlock | null }) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const cache = useQueryClient();
  const notice = useNotice();
  const task = useTask();
  return <Card title={t("policy")}>
    <p>{t("policyDescription")} <a href={guideUrl} target="_blank" rel="noreferrer">{t("learnPolicy")}</a></p>
    <div className="row gap-bottom"><Link to={policyRoute(bucket) + "/policy"} className="btn">{t("edit")}</Link>
      <button className="btn g" disabled={!policy} onClick={() => setDeleting(true)}>{t("delete")}</button>
      <CopyButton value={policy} label={t("copyPolicy")} /></div>
    {(block?.BlockPublicPolicy || block?.RestrictPublicBuckets) && <div className="fl in" role="note">
      <div><strong>{t("policyBlockTitle")}</strong>
        {block.BlockPublicPolicy && <div>{t("policyBlockNew")}</div>}
        {block.RestrictPublicBuckets && <div>{t("policyBlockAccess")}</div>}
      </div></div>}
    <pre className="policy-panel">{policy || t("noPolicy")}</pre>
    {deleting && <Confirmation title={t("deletePolicy")} description={t("deletePolicyText", { bucket })}
      label={t("delete")} expected={bucket} busy={task.busy} close={() => setDeleting(false)}
      onConfirm={() => void task.run(async () => {
        await api(pathFor(bucket) + "/settings/policy", "PUT", { value: "" });
        await cache.invalidateQueries({ queryKey: ["permissions", bucket] });
        setDeleting(false);
        notice({ kind: "ok", key: "policyDeleted" });
      })} />}
  </Card>;
}

export function PolicyPage() {
  const { t } = useTranslation();
  const { bucket = "" } = useParams();
  const query = useQuery({ queryKey: ["permissions", bucket],
    queryFn: () => api<PermissionDetails>(pathFor(bucket) + "/permissions") });
  return <><nav className="crumb" aria-label={t("navigation")}>
    <Link to="/">Amazon S3</Link><span>›</span><Link to={policyRoute(bucket)}>{bucket}</Link>
    <span>›</span>{t("editPolicy")}</nav>
    <h1 className="object-heading">{t("editPolicy")}</h1>
    {query.isPending ? <Loading /> : query.error ? <ErrorMessage code={errorCode(query.error)} /> :
      <PolicyForm key={bucket} bucket={bucket} initial={query.data.policy} />}
  </>;
}

function PolicyForm({ bucket, initial }: { bucket: string; initial: string }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const cache = useQueryClient();
  const navigate = useNavigate();
  const notice = useNotice();
  const task = useTask();
  const gutter = useRef<HTMLPreElement>(null);
  const mirror = useRef<HTMLPreElement>(null);
  const arn = "arn:aws:s3:::" + bucket;
  function format() {
    try { setValue(JSON.stringify(JSON.parse(value), null, 2)); setError(""); }
    catch { setError("InvalidPolicyJson"); }
  }
  function save(event: FormEvent) {
    event.preventDefault();
    try { JSON.parse(value); } catch { setError("InvalidPolicyJson"); return; }
    void task.run(async () => {
      await api(pathFor(bucket) + "/settings/policy", "PUT", { value });
      await cache.invalidateQueries({ queryKey: ["permissions", bucket] });
      navigate(policyRoute(bucket));
      notice({ kind: "ok", key: "settingsSaved" });
    }, setError);
  }
  return <form onSubmit={save}><Card title={t("policy")}>
    <p>{t("policyDescription")} <a href={guideUrl} target="_blank" rel="noreferrer">{t("learnPolicy")}</a></p>
    <div className="row"><a className="btn" href="https://docs.aws.amazon.com/AmazonS3/latest/userguide/example-bucket-policies.html" target="_blank" rel="noreferrer">{t("policyExamples")} ↗</a>
      <a className="btn" href="https://awspolicygen.s3.amazonaws.com/policygen.html" target="_blank" rel="noreferrer">{t("policyGenerator")} ↗</a></div>
    <h3>{t("bucketArn")}</h3><div className="row"><code>{arn}</code><CopyButton value={arn} label={t("copyArn")} /></div>
    <div className="row policy-tools"><label htmlFor="policy-json"><b>{t("policy")}</b></label><span className="sp" />
      <button className="btn" type="button" onClick={format} disabled={!value.trim() || task.busy} aria-keyshortcuts="Alt+Shift+F">{t("formatJson")}</button></div>
    <div className="policy-workspace">
      <pre ref={gutter} className="line-numbers" aria-hidden="true">{value.split("\n").map((_, i) => i + 1).join("\n")}</pre>
      <div className="policy-input"><pre ref={mirror} aria-hidden="true">{value.split(/("(?:\\.|[^"\\])*"\s*:?)/g).map((part, i) =>
        i % 2 ? <span key={i} className={part.endsWith(":") ? "json-key" : "json-string"}>{part}</span> : part)}{"\n"}</pre>
        <textarea id="policy-json" spellCheck={false} wrap="off" value={value} disabled={task.busy} aria-invalid={!!error}
          onChange={event => { setValue(event.target.value); setError(""); }}
          onScroll={event => { const el = event.currentTarget;
            if (gutter.current) gutter.current.scrollTop = el.scrollTop;
            if (mirror.current) { mirror.current.scrollTop = el.scrollTop; mirror.current.scrollLeft = el.scrollLeft; }
          }}
          onKeyDown={event => { if (event.altKey && event.shiftKey && event.code === "KeyF") { event.preventDefault(); format(); } }} />
      </div></div>
    {error === "InvalidPolicyJson" ? <p className="err" role="alert">{t("invalidPolicyJson")}</p> : error && <ErrorMessage code={error} />}
    <PolicyGuide bucket={bucket} />
    <div className="button-set field-row"><button type="button" className="btn g" disabled={task.busy}
      onClick={() => navigate(policyRoute(bucket))}>{t("cancel")}</button>
      <button className="btn p" disabled={!value.trim() || task.busy}>{t("save")}</button></div>
  </Card></form>;
}

function PolicyGuide({ bucket }: { bucket: string }) {
  const { t } = useTranslation();
  return <details className="field-row">
          <summary>{t("policyGuide.title")}</summary>
          <ul>
            <li><code>Version</code> · {t("policyGuide.version")} <code>2012-10-17</code>.</li>
            <li><code>Statement</code> · {t("policyGuide.statement")}</li>
            <li><code>Sid</code> · {t("policySid")} <code>AllowPublicRead</code>.{" "}
              <a href="https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_sid.html"
                target="_blank" rel="noopener noreferrer">{t("policySidDocs")}</a></li>
            <li><code>Effect</code> · {t("policyGuide.effect")} <code>Allow</code>.</li>
            <li><code>Principal</code> · {t("policyGuide.principal")} <code>*</code>.</li>
            <li><code>Action</code> · {t("policyGuide.action")} <code>s3:GetObject</code>.</li>
            <li><code>Resource</code> · {t("policyGuide.resource", { arn: `arn:aws:s3:::${bucket}/*` })}</li>
          </ul>
        </details>;
}
