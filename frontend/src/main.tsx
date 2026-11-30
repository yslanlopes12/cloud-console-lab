import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, type Status } from "./api";
import { BucketList, CreateBucket } from "./Buckets";
import { ObjectPageView } from "./Objects";
import { BucketDetails } from "./BucketDetails";
import { PolicyPage } from "./Policy";
import { Flash, NoticeContext, regionLabel, type Notice } from "./ui";
import { preference, storePreference } from "./i18n";
import "./styles/template.css";
import "./styles/console.css";

type Theme = "light" | "dark" | "system";
const regions = ["us-east-1", "us-east-2", "us-west-1", "us-west-2", "sa-east-1", "eu-central-1", "eu-west-1", "ap-southeast-1"];
const sidebarItems = ["generalBuckets", "directory", "tableBuckets", "accessGrants", "accessPoints", "lambdaAccess", "multiRegion", "batch", "analyzer"];
const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 2000 } } });

function Console() {
  const { t, i18n } = useTranslation();
  const [region, setRegion] = useState("us-east-1");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sidebar, setSidebar] = useState(preference("sidebar") !== "closed");
  const [drawer, setDrawer] = useState(false);
  const [mobile, setMobile] = useState(() => matchMedia("(max-width: 800px)").matches);
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = preference("theme");
    return saved === "system" || saved === "light" ? saved : "dark";
  });
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const matchesS3 = "amazon s3".includes(search.trim().toLowerCase());
  const location = useLocation();
  const navigate = useNavigate();
  const main = useRef<HTMLElement>(null);
  const status = useQuery({ queryKey: ["status"], queryFn: () => api<Status>("/status"), refetchInterval: 3500 });
  const available = status.data?.enabledRegions ?? ["us-east-1"];
  const connection = status.isError ? "disconnected" : status.data?.connected ? "connected" : "connecting";
  const unavailable = (key: string) => setNotice({ kind: "in", key: "noticeUnavailable", values: { item: t(key) } });

  useEffect(() => {
    const documentRoot = document.documentElement;
    if (theme === "system") delete documentRoot.dataset.theme;
    else documentRoot.dataset.theme = theme;
    storePreference("theme", theme);
  }, [theme]);
  useEffect(() => { document.documentElement.lang = i18n.language; }, [i18n.language]);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => {
    const media = matchMedia("(max-width: 800px)");
    const update = (event: MediaQueryListEvent) => { setMobile(event.matches); setDrawer(false); };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  function toggleSidebar() {
    if (mobile) setDrawer(!drawer);
    else {
      storePreference("sidebar", sidebar ? "closed" : "open");
      setSidebar(!sidebar);
    }
  }

  return <NoticeContext.Provider value={setNotice}>
    <a className="skip" href="#main" onClick={event => { event.preventDefault(); main.current?.focus(); }}>{t("skip")}</a>
    <header className="nav">
      <Link className="brand" to="/"><img src="/builder-group.svg" alt="" width="25" height="25" /> SBG Cloud Lab</Link>
      <details className="desktop"><summary>{t("services")}</summary><div className="navmenu">
        <Link to="/" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); setNotice(null); }}>Amazon S3</Link>
      </div></details>
      <form className="srch desktop" role="search" onFocus={() => setShowSearch(true)}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setShowSearch(false); }}
        onKeyDown={event => { if (event.key === "Escape") setShowSearch(false); }} onSubmit={event => {
        event.preventDefault();
        if (matchesS3) { navigate("/"); setNotice(null); setShowSearch(false); setSearch(""); }
        else setShowSearch(true);
      }}>
        <input type="search" aria-label={t("search")} placeholder={t("search")} value={search} onChange={event => { setSearch(event.target.value); setShowSearch(true); }} />
        {showSearch && search.trim() && <div className="service-results">{matchesS3 ? <button type="submit">Amazon S3</button> : <span>{t("noMatches")}</span>}</div>}
      </form>
      <span className="sp" />
      <span className={"connection desktop " + (connection === "connected" ? "ok" : "er")} role="status">{t(connection)}</span>
      <button className="link-button desktop" aria-label={t("cloudShell")} onClick={() => unavailable("cloudShell")}>⌨</button>
      <button className="link-button desktop" aria-label={t("notifications")} onClick={() => unavailable("notifications")}>◉</button>
      <button className="link-button desktop" aria-label={t("help")} onClick={() => setNotice({ kind: "in", key: "simulator" })}>?</button>
      <select aria-label={t("region")} value={region} onChange={event => setRegion(event.target.value)}>
        {regions.map(item => <option key={item} value={item} disabled={!available.includes(item)}>{regionLabel(t, item)}</option>)}
      </select>
      <details>
        <summary>{t("settings")}</summary>
        <div className="navmenu">
          <span className="mut">{t("localUser")} · {t(connection)}</span>
          <label>{t("language")}<select aria-label={t("language")} value={i18n.language} onChange={event => {
            storePreference("language", event.target.value); void i18n.changeLanguage(event.target.value);
          }}><option value="en-US">English</option><option value="pt-BR">Português (Brasil)</option></select></label>
          <label>{t("theme")}<select aria-label={t("theme")} value={theme} onChange={event => setTheme(event.target.value as Theme)}>
            {(["system", "light", "dark"] as const).map(value => <option key={value} value={value}>{t(value)}</option>)}
          </select></label>
        </div>
      </details>
    </header>
    <div className="sub"><button className="burger" type="button" aria-label={t("toggleNavigation")} aria-controls="service-nav"
      aria-expanded={mobile ? drawer : sidebar} onClick={toggleSidebar}>☰</button>Amazon S3</div>
    <div className="wrap">
      <nav id="service-nav" className="side" aria-label={t("navigation")} data-mobile={drawer} hidden={mobile ? !drawer : !sidebar}>
        <div className="row"><h2>Amazon S3</h2><span className="sp" /><button className="link-button" onClick={toggleSidebar} aria-label={t("close")}>‹</button></div>
        <h3>▾ {t("buckets")}</h3>
        {sidebarItems.map(item => item === "generalBuckets"
          ? <Link className="it on" key={item} to="/" onClick={() => { setDrawer(false); setNotice(null); }}>{t(item)}</Link>
          : <button title={t("outsideLab")} className="link-button it upcoming" key={item} onClick={() => { setDrawer(false); unavailable(item); }}>{t(item)}</button>)}
        <hr /><button title={t("outsideLab")} className="link-button it upcoming" onClick={() => { setDrawer(false); unavailable("accountBlock"); }}>{t("accountBlock")}</button>
        <h3>▾ {t("lens")}</h3>
        {["dashboards", "lensGroups", "organizations", "feature"].map(item =>
          <button title={t("outsideLab")} className="link-button it upcoming" key={item} onClick={() => { setDrawer(false); unavailable(item); }}>{t(item)}</button>)}
      </nav>
      <main className="main" id="main" tabIndex={-1} ref={main}>
        {notice && <Flash notice={notice} clear={() => setNotice(null)} />}
        <Routes>
          <Route path="/" element={<BucketList />} />
          <Route path="/buckets/create" element={<CreateBucket region={region} />} />
          <Route path="/buckets/:bucket/permissions/policy" element={<PolicyPage />} />
          {(["overview", "upload", "preview"] as const).map(page => <Route key={page} path={"/buckets/:bucket/" + page} element={<ObjectPageView page={page} />} />)}
          <Route path="/buckets/:bucket/:tab?" element={<BucketDetails />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
    <footer className="foot">
      <button className="link-button desktop" onClick={() => unavailable("cloudShell")}>⌨ {t("cloudShell")}</button>
      <button className="link-button desktop" onClick={() => unavailable("feedback")}>{t("feedback")}</button>
      <span className="sp footer-spacer" /><span className="legal">{t("simulator")}</span><b>{t("footer")}</b>
      {["privacy", "terms", "cookies"].map(item => <button className="link-button desktop" key={item} onClick={() => unavailable(item)}>{t(item)}</button>)}
    </footer>
  </NoticeContext.Provider>;
}

createRoot(document.getElementById("app")!).render(<QueryClientProvider client={cache}><BrowserRouter><Console /></BrowserRouter></QueryClientProvider>);
