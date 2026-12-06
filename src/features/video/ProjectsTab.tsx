import { Button, EmptyState, ErrorNotice } from "@cadence/screen-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtDeciseconds, type StoredRecord, type VideoProjectProfile, type VideoSceneProfile, type VideoStatus } from "../../domain/video";
import { requestEditorLaunch } from "./editorLaunch";
import { useLocale, type LocaleKey } from "./locale";
import { orderProjectScenes } from "./records";

type ProjectFilter = "all" | VideoStatus | "archived";

const FILTERS: readonly [ProjectFilter, LocaleKey][] = [
  ["all", "filterAll"],
  ["ready", "filterReady"],
  ["rendering", "filterRendering"],
  ["draft", "filterDraft"],
  ["archived", "filterArchived"],
];
const STATUS_LABEL = { ready: "filterReady", rendering: "filterRendering", draft: "filterDraft" } as const;

interface ProjectsTabProps {
  projects: ListedProject[];
  scenes: StoredRecord<VideoSceneProfile>[];
  initialFilter?: ProjectFilter;
  readOnly?: boolean;
  canLaunchEditor?: boolean;
  saving?: boolean;
  resumeProject?: ListedProject;
  onOpenProject: (projectKey: string) => void;
  onArchiveProject?: (project: ListedProject, archived: boolean) => void;
  onNewBlank?: () => void;
  onBrowseTemplates?: () => void;
  onImportStoryboard?: () => void;
}

type ListedProject = StoredRecord<VideoProjectProfile>;

export function ProjectsTab({
  projects,
  scenes,
  initialFilter = "all",
  readOnly = false,
  canLaunchEditor = false,
  saving = false,
  resumeProject,
  onOpenProject,
  onArchiveProject,
  onNewBlank,
  onBrowseTemplates,
  onImportStoryboard,
}: ProjectsTabProps) {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(initialFilter);
  const launchScope = useRef<AbortController | null>(null);
  const [editorAvailable, setEditorAvailable] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchFailed, setLaunchFailed] = useState(false);
  useEffect(() => {
    if (!canLaunchEditor) return;
    const controller = new AbortController();
    launchScope.current = controller;
    void requestEditorLaunch(null, controller.signal).then((ok) => {
      if (!controller.signal.aborted) setEditorAvailable(ok);
    });
    return () => {
      controller.abort();
      launchScope.current = null;
      setEditorAvailable(false);
      setLaunching(false);
      setLaunchFailed(false);
    };
  }, [canLaunchEditor]);
  const launchEditor = async (id: string) => {
    const signal = launchScope.current?.signal;
    if (!signal || launching) return;
    setLaunching(true);
    setLaunchFailed(false);
    const ok = await requestEditorLaunch(id, signal);
    if (signal.aborted) return;
    setLaunching(false);
    setLaunchFailed(!ok);
  };
  const summaries = useMemo(() => {
    const byProject = new Map<string, { scenes: StoredRecord<VideoSceneProfile>[]; duration: number }>();
    for (const scene of scenes) {
      const { profile } = scene;
      let summary = byProject.get(profile.project_key);
      if (!summary) {
        summary = { scenes: [], duration: 0 };
        byProject.set(profile.project_key, summary);
      }
      summary.scenes.push(scene);
      summary.duration += Math.max(0, profile.duration_ds);
    }
    return byProject;
  }, [scenes]);

  if (projects.length === 0) {
    if (readOnly || !onNewBlank || !onBrowseTemplates) {
      return <EmptyState title={t("emptyWorkspaceTitle")} name="video_projects" />;
    }
    return (
      <EmptyState title={t("firstVideoTitle")} name="video_projects">
        <p>{t("firstVideoBody")}</p>
        <div className="vs-row vs-project-start">
          <Button variant="primary" disabled={saving} onClick={onBrowseTemplates}>{t("startFromTemplate")}</Button>
          <Button disabled={saving} onClick={onNewBlank}>{t("blankProject")}</Button>
          {onImportStoryboard && <Button disabled={saving} onClick={onImportStoryboard}>{t("importStoryboard")}</Button>}
        </div>
      </EmptyState>
    );
  }

  const q = query.trim().toLowerCase();
  const filtered = projects.filter(({ profile }) => {
    if (filter === "archived" ? profile.archived !== true : profile.archived === true) return false;
    if (filter !== "archived" && filter !== "all" && profile.status !== filter) return false;
    return !q || [profile.title, profile.brand_slug, profile.aspect].some((value) => value.toLowerCase().includes(q));
  });
  const resume = filter === "all" && !q ? resumeProject : undefined;

  return (
    <div className="vs-stack">
      {resume && (
        <section className="vs-project-resume" aria-label={t("resumeProject")}>
          <div>
            <div className="vs-muted">{t("resumeProject")}</div>
            <strong>{resume.profile.title}</strong>
          </div>
          <Button size="sm" onClick={() => onOpenProject(resume.profile.project_key)}>{t("continueEditing")}</Button>
        </section>
      )}
      {launchFailed && <ErrorNotice>{t("editorLaunchFailed")}</ErrorNotice>}
      <div className="vs-toolbar">
        <input
          type="search"
          className="field vs-search"
          value={query}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="vs-seg" role="group" aria-label={t("filterProjects")}>
          {FILTERS.map(([status, label]) => (
            <button key={status} type="button" className="vs-seg-btn" aria-pressed={filter === status} onClick={() => setFilter(status)}>
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {filtered.length === 0 ? (
        <EmptyState title={t("noMatchProjects")} name="video_projects">
          {(query || filter !== "all") && (
            <Button size="sm" onClick={() => { setQuery(""); setFilter("all"); }}>{t("clearFilters")}</Button>
          )}
        </EmptyState>
      ) : (
        <ul className="vs-project-grid" aria-label={t("tabProjects")}>
          {filtered.map((project) => {
            const p = project.profile;
            const summary = summaries.get(p.project_key);
            const first = summary && orderProjectScenes(summary.scenes, p.scene_order_json)[0]?.profile;
            const archived = p.archived === true;
            return (
              <li key={project.id} className="vs-project-tile">
                <button
                  type="button"
                  className="vs-project-open"
                  aria-label={t("openNamedProject", { title: p.title })}
                  onClick={() => onOpenProject(p.project_key)}
                >
                  <span className="vs-project-cover" aria-hidden="true">
                    <span className="vs-project-frame" data-aspect={p.aspect} data-art={first?.art_kind}>
                      {first && <span className="vs-project-cover-copy">{first.hook || first.title}</span>}
                    </span>
                  </span>
                  <span className="vs-project-summary">
                    <strong>{p.title}</strong>
                    <span className="vs-muted num">
                      {p.aspect} · {summary ? fmtDeciseconds(summary.duration) : t("noScenesYet")}
                    </span>
                    <span className="vs-project-status">{t(archived ? "filterArchived" : STATUS_LABEL[p.status])}</span>
                  </span>
                </button>
                {!readOnly && (onArchiveProject || (canLaunchEditor && editorAvailable && !archived)) && (
                  <div className="vs-project-actions">
                    {canLaunchEditor && editorAvailable && !archived && (
                      <Button
                        size="sm"
                        disabled={launching || saving}
                        aria-label={t("openNamedEditor", { title: p.title })}
                        onClick={() => void launchEditor(project.id)}
                      >
                        {t("openEditor")}
                      </Button>
                    )}
                    {onArchiveProject && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        aria-label={t(archived ? "restoreNamedProject" : "archiveNamedProject", { title: p.title })}
                        onClick={() => onArchiveProject(project, !archived)}
                      >
                        {t(archived ? "restoreProject" : "archiveProject")}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
