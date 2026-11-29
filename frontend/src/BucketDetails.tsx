import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, pathFor, type AccessBlock, type BucketProperties, type PermissionDetails } from "./api";
import { Objects } from "./Objects";
import { Card, Confirmation, Crumbs, ErrorMessage, Flash, Loading, Modal, errorCode, formattedDate, regionLabel, useNotice, useTask } from "./ui";

const tabs = ["objects", "metadata", "properties", "permissions", "metrics", "management", "accessPoints"];
const blockFlags = ["BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets"] as const;
function blockSettings(value: boolean): AccessBlock {
  return { BlockPublicAcls: value, IgnorePublicAcls: value, BlockPublicPolicy: value, RestrictPublicBuckets: value };
}

export function BucketDetails() {
  const { t } = useTranslation();
  const { bucket = "", tab = "objects" } = useParams();
  const selectedTab = tabs.includes(tab) ? tab : "objects";
  const route = "/buckets/" + encodeURIComponent(bucket);
  const config = useQuery({
    queryKey: ["bucket", bucket], queryFn: () => api<BucketProperties>(pathFor(bucket)),
    enabled: selectedTab === "properties" || selectedTab === "permissions",
  });
  const showSettings = selectedTab === "properties" || selectedTab === "permissions";
  return <>
    <Crumbs leaf={bucket} /><h1>{bucket}</h1>
    <nav className="tabs" aria-label={t("buckets")}>{tabs.map(item => <Link className={"tab" + (selectedTab === item ? " on" : "")}
      key={item} to={route + "/" + item} aria-current={selectedTab === item ? "page" : undefined}>{t(item)}</Link>)}</nav>
    {selectedTab === "objects" && <Objects key={bucket} bucket={bucket} />}
    {showSettings && config.isPending && <Loading />}
    {showSettings && config.error && <Flash notice={{ kind: "er", key: "errors." + errorCode(config.error) }} />}
    {config.data && selectedTab === "properties" && <Properties key={bucket} config={config.data} />}
    {config.data && selectedTab === "permissions" && <Permissions key={bucket} config={config.data} />}
    {!showSettings && selectedTab !== "objects" && <Flash notice={{ kind: "in", key: "tabUnavailable", values: { tab: t(selectedTab) } }} />}
  </>;
}

function Properties({ config }: { config: BucketProperties }) {
  const { t, i18n } = useTranslation();
  const [editor, setEditor] = useState<"website" | "versioning" | null>(null);
  const cache = useQueryClient();
  const notice = useNotice();
  const task = useTask();
  const version = config.versioning === "Enabled" ? "enabled" : config.versioning === "Suspended" ? "suspended" : "disabled";
  return <>
    <Card title={t("overview")}><dl className="kv">
      <div><dt>{t("region")}</dt><dd>{regionLabel(t, config.region)} {config.region}</dd></div>
      <div><dt>{t("arn")}</dt><dd>arn:aws:s3:::{config.bucket}</dd></div>
      <div><dt>{t("date")}</dt><dd data-dynamic-date>{formattedDate(config.created, i18n.language)}</dd></div>
    </dl></Card>
    <Card title={t("versioning")} action={<button className="btn" onClick={() => setEditor("versioning")}>{t("edit")}</button>}><p>{t(version)}</p></Card>
    <Card title={t("encryption")}><p>{config.encryption === "AES256" ? "SSE-S3" : config.encryption ?? t("notConfigured")}</p></Card>
    <Card title={t("tags")}><p>{config.tags.map(tag => `${tag.Key} = ${tag.Value}`).join(", ") || t("notConfigured")}</p></Card>
    <Card title={t("website")} action={<button className="btn" onClick={() => setEditor("website")}>{t("edit")}</button>}>
      <p>{t(config.website ? "enabled" : "disabled")}</p>
      {config.website && <dl className="kv"><div><dt>{t("index")}</dt><dd>{config.website.index || "—"}</dd></div>
        <div><dt>{t("errorDocument")}</dt><dd>{config.website.error || "—"}</dd></div>
        {config.website.endpoint && <div><dt>{t("endpoint")}</dt>
          <dd><a href={config.website.endpoint} rel="noopener noreferrer" target="_blank">{config.website.endpoint}</a></dd></div>}
      </dl>}
    </Card>
    {editor === "website" && <WebsiteEditor config={config} close={() => setEditor(null)} />}
    {editor === "versioning" && <Modal title={t("versioning")} close={() => setEditor(null)} busy={task.busy}>
      <p>{t("versionHelp")}</p>
      <div className="button-set">
        <button className="btn" disabled={task.busy} onClick={() => setEditor(null)}>{t("cancel")}</button>
        <button className="btn p" disabled={task.busy} onClick={() => void task.run(async () => {
          await api(pathFor(config.bucket) + "/settings/versioning", "PUT", { value: version === "enabled" ? "Suspended" : "Enabled" });
          await cache.invalidateQueries({ queryKey: ["bucket", config.bucket] });
          setEditor(null);
          notice({ kind: "ok", key: "settingsSaved" });
        })}>{t(version === "enabled" ? "suspended" : "enable")}</button>
      </div>
    </Modal>}
  </>;
}

function WebsiteEditor({ config, close }: { config: BucketProperties; close: () => void }) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(Boolean(config.website));
  const [index, setIndex] = useState(config.website?.index ?? "");
  const [errorDocument, setErrorDocument] = useState(config.website?.error ?? "");
  const [error, setError] = useState("");
  const task = useTask();
  const notice = useNotice();
  const cache = useQueryClient();
  function save(event: FormEvent) {
    event.preventDefault();
    void task.run(async () => {
      if (enabled || config.website) {
        await api(pathFor(config.bucket) + "/website", enabled ? "PUT" : "DELETE", enabled ? {
          index: index.trim(), error: errorDocument.trim(),
        } : undefined);
      }
      await cache.invalidateQueries({ queryKey: ["bucket", config.bucket] });
      close();
      notice({ kind: "ok", key: "websiteSaved" });
    }, setError);
  }
  return <Modal title={t("website")} close={close} busy={task.busy}><form onSubmit={save}>
    <p>{t("websiteHelp")}</p>
    <div className="row">{[false, true].map(value => <label key={String(value)}>
      <input type="radio" name="website" checked={enabled === value} onChange={() => setEnabled(value)} /> {t(value ? "enable" : "disable")}
    </label>)}</div>
    {enabled && <>
      <div className="field-row"><b>{t("websiteType")}</b><div>{t("websiteTypeValue")}</div></div>
      <div className="field-row"><label className="lbl" htmlFor="index-document">{t("index")}</label>
        <input id="index-document" type="text" placeholder="index.html" value={index} onChange={event => setIndex(event.target.value)} /></div>
      <div className="field-row"><label className="lbl" htmlFor="error-document">{t("errorDocument")} <em>({t("optional")})</em></label>
        <input id="error-document" type="text" placeholder="error.html" value={errorDocument} onChange={event => setErrorDocument(event.target.value)} /></div>
    </>}
    {error && <ErrorMessage code={error} />}
    <div className="button-set field-row"><button type="button" className="btn g" disabled={task.busy} onClick={close}>{t("cancel")}</button>
      <button className="btn p" disabled={task.busy || (enabled ? !index.trim() : !config.website)}>{t("save")}</button></div>
  </form></Modal>;
}

function Permissions({ config }: { config: BucketProperties }) {
  const { t } = useTranslation();
  const [editor, setEditor] = useState<"block" | "policy" | "cors" | null>(null);
  const permissions = useQuery({
    queryKey: ["permissions", config.bucket],
    queryFn: () => api<PermissionDetails>(pathFor(config.bucket) + "/permissions"),
  });
  const block = config.block;
  const blocked = block ? blockFlags.every(flag => block[flag]) : null;
  return <>
    <Card title={t("blockSettings")} action={<button className="btn" onClick={() => setEditor("block")}>{t("edit")}</button>}>
      <p>{t("blockPublic")} <b className={blocked === false ? "err" : ""}>{t(blocked === null ? "notConfigured" : blocked ? "on" : "off")}</b></p>
      {block && <details className="field-row"><summary>{t("blockOptions")}</summary>
        <dl className="kv">{blockFlags.map(flag => <div key={flag}><dt>{t("blockFlags." + flag)}</dt><dd>{t(block[flag] ? "on" : "off")}</dd></div>)}</dl>
      </details>}
    </Card>
    {permissions.isPending && <Loading />}
    {permissions.error && <Flash notice={{ kind: "er", key: "errors." + errorCode(permissions.error) }} />}
    <Card title={t("policy")} action={<button className="btn" disabled={!permissions.data} onClick={() => setEditor("policy")}>{t("edit")}</button>}>
      <p className="mut">{t("policyHelp")}</p>
      {permissions.data?.policy ? <pre className="policy-view">{permissions.data.policy}</pre> : <p>{t("notConfigured")}</p>}
    </Card>
    <Card title={t("ownership")}><p>{config.ownership === "BucketOwnerEnforced" ? t("ownerEnforced") : config.ownership ?? t("notConfigured")}</p></Card>
    <Card title={t("acl")}><p>{permissions.data?.acl.join(", ") || t("notConfigured")}</p></Card>
    <Card title={t("cors")} action={<button className="btn" disabled={!permissions.data} onClick={() => setEditor("cors")}>{t("edit")}</button>}>
      {permissions.data?.cors.length ? <pre className="policy-view">{JSON.stringify(permissions.data.cors, null, 2)}</pre> : <p>{t("notConfigured")}</p>}
    </Card>
    {editor === "block" && <BlockEditor config={config} close={() => setEditor(null)} />}
    {(editor === "policy" || editor === "cors") && <PermissionsEditor field={editor} config={config} controls={permissions.data} close={() => setEditor(null)} />}
  </>;
}

function BlockEditor({ config, close }: { config: BucketProperties; close: () => void }) {
  const { t } = useTranslation();
  const [flags, setFlags] = useState(() => config.block ?? blockSettings(false));
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const task = useTask();
  const cache = useQueryClient();
  const notice = useNotice();
  const all = blockFlags.every(flag => flags[flag]);
  const changed = blockFlags.some(flag => flags[flag] !== Boolean(config.block?.[flag]));
  function save() {
    void task.run(async () => {
      await api(pathFor(config.bucket) + "/settings/block", "PUT", { value: flags, acknowledged: true });
      await cache.invalidateQueries({ queryKey: ["bucket", config.bucket] });
      close();
      notice({ kind: "ok", key: "settingsSaved" });
    }, code => { setError(code); setConfirming(false); });
  }
  if (confirming) return <Confirmation key="confirm-block" title={t("confirmBlock")} description={t(all ? "confirmBlockHelp" : "blockWarning")}
    expected="confirm" label={t("confirm")} instruction={t("confirmBlockType")} busy={task.busy}
    close={() => setConfirming(false)} onConfirm={save} />;
  return <Modal title={t("blockSettings")} close={close} wide><form onSubmit={event => {
    event.preventDefault();
    if (changed) setConfirming(true);
  }}>
    <p>{t("blockHelp")}</p>
    <label><input type="checkbox" checked={all}
      ref={input => { if (input) input.indeterminate = !all && blockFlags.some(flag => flags[flag]); }}
      onChange={event => setFlags(blockSettings(event.target.checked))} /> <b>{t("blockPublic")}</b></label>
    <div className="field-row block-flags" role="group" aria-label={t("blockOptions")}>
      {blockFlags.map(flag => <label key={flag}>
        <input type="checkbox" checked={flags[flag]} onChange={event => setFlags({ ...flags, [flag]: event.target.checked })} /> {t("blockFlags." + flag)}
      </label>)}
    </div>
    {error && <ErrorMessage code={error} />}
    <div className="button-set field-row"><button type="button" className="btn g" onClick={close}>{t("cancel")}</button>
      <button className="btn p" disabled={!changed}>{t("save")}</button></div>
  </form></Modal>;
}

function PermissionsEditor({ field, config, controls, close }: {
  field: "policy" | "cors"; config: BucketProperties; controls: PermissionDetails | undefined; close: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(field === "policy" ? controls?.policy ?? "" : JSON.stringify(controls?.cors ?? [], null, 2));
  const [error, setError] = useState("");
  const task = useTask();
  const notice = useNotice();
  const cache = useQueryClient();
  function save(event: FormEvent) {
    event.preventDefault();
    void task.run(async () => {
      await api(pathFor(config.bucket) + "/settings/" + field, "PUT", { value });
      await Promise.all([cache.invalidateQueries({ queryKey: ["bucket", config.bucket] }), cache.invalidateQueries({ queryKey: ["permissions", config.bucket] })]);
      close();
      notice({ kind: "ok", key: "settingsSaved" });
    }, setError);
  }
  const label = t(field);
  function formatPolicy() {
    try {
      const formatted = JSON.stringify(JSON.parse(value), null, 2);
      setValue(formatted);
      setError("");
    } catch {
      setError("InvalidPolicyJson");
    }
  }
  return <Modal title={label} close={close} busy={task.busy} wide><form onSubmit={save}>
      <div className="field-row">
        {field === "policy" && <p className="mut">{t("policyHelp")}</p>}
        <div className="row">
          <label className="lbl" htmlFor="permission-json">{label}</label>
          {field === "policy" && <><span className="sp" /><button type="button" className="btn"
            disabled={task.busy || !value.trim()} aria-keyshortcuts="Alt+Shift+F" title="Alt+Shift+F"
            onClick={formatPolicy}>{t("formatJson")}</button></>}
        </div>
        <textarea className="policy" id="permission-json" value={value} spellCheck={false}
          onKeyDown={event => {
            if (field === "policy" && event.altKey && event.shiftKey && event.code === "KeyF") {
              event.preventDefault();
              if (!task.busy && value.trim()) formatPolicy();
            }
          }}
          onChange={event => { setValue(event.target.value); setError(""); }} />
        {error === "InvalidPolicyJson" && <p className="err" role="alert">{t("invalidPolicyJson")}</p>}
        {field === "policy" && <details className="field-row">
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
            <li><code>Resource</code> · {t("policyGuide.resource", { arn: `arn:aws:s3:::${config.bucket}/*` })}</li>
          </ul>
        </details>}
      </div>
    {error && error !== "InvalidPolicyJson" && <ErrorMessage code={error} />}
    <div className="button-set field-row"><button type="button" className="btn g" onClick={close} disabled={task.busy}>{t("cancel")}</button>
      <button className="btn p" disabled={task.busy}>{t("save")}</button></div>
  </form></Modal>;
}
