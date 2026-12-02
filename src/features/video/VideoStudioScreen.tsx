import {
  Button,
  DrawerShell,
  EmptyState,
  ErrorNotice,
  Field,
  Loading,
  LocaleTextProvider,
  NavigationProvider,
  Notice,
  Select,
  type NavigationAdapter,
} from "@cadence/screen-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { patchRoute } from "../../bridge/route";
import { useCanvasReadOnly, useScope, useSurfaceRole } from "../../bridge/scope";
import type { Section } from "../../bridge/services";
import {
  SYNTHETIC_BRANDS_FALLBACK,
  VIDEO_TEMPLATES,
  type BrandBundle,
  type BrandListResult,
  type StoredRecord,
  type VideoAspect,
  type VideoProjectProfile,
  type VideoSceneProfile,
  type VideoStatus,
  type VideoTemplate,
} from "../../domain/video";
import { BrandTab } from "./BrandTab";
import { CanvasCompactView } from "./CanvasCompactView";
import { LocaleContext, translate, type LocaleKey } from "./locale";
import { ProjectsTab } from "./ProjectsTab";
import {
  addSceneToProject,
  archiveSceneRecord,
  createProjectFromTemplate,
  duplicateSceneRecord,
  loadBrandBundle,
  loadBrandCatalog,
  loadWorkspaceData,
  seedStarterWorkspace,
  setProjectArchived,
  swapSceneOrder,
  updateProjectRecord,
  updateSceneRecord,
  type VideoWorkspaceDataset,
} from "./records";
import { StudioTab } from "./StudioTab";
import { TemplatesTab } from "./TemplatesTab";
import "./video-studio.css";

export default function VideoStudioScreen() {
  const scopeSnap = useScope();
  const surfaceRole = useSurfaceRole();
  const canvasReadOnly = useCanvasReadOnly();
  const locale = scopeSnap?.presentationLocale ?? "en";

  const t = useCallback(
    (key: LocaleKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  const [dataset, setDataset] = useState<VideoWorkspaceDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [activeProjectKey, setActiveProjectKey] = useState<string | null>(null);
  const [canvasLibraryPicked, setCanvasLibraryPicked] = useState(false);
  const [brandList, setBrandList] = useState<BrandListResult>({
    default_slug: "default",
    destination_map: {},
    brands: [{ slug: "default", files: [], asset_count: 0 }],
  });
  const [activeBrandSlug, setActiveBrandSlug] = useState<string>("default");
  const [activeBrand, setActiveBrand] = useState<BrandBundle | null>(SYNTHETIC_BRANDS_FALLBACK.default);
  const [brandFallback, setBrandFallback] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newAspect, setNewAspect] = useState<VideoAspect>("9:16");

  const section: Section = scopeSnap?.route.section ?? "studio";
  const routeParams = scopeSnap?.route.params ?? {};
  const routeRecordId = scopeSnap?.route.record_id || routeParams.id || null;
  const isCanvasView =
    surfaceRole === "canvas" || routeParams.mode === "preview" || routeParams.mode === "edit";
  const effectiveReadOnly =
    canvasReadOnly || routeParams.mode === "preview" || !scopeSnap?.actions.includes("records.update");

  const reload = useCallback(async () => {
    if (!scopeSnap) return;
    setLoading(true);
    setError(null);
    try {
      const [data, brandsRes] = await Promise.all([
        loadWorkspaceData(scopeSnap.scope),
        loadBrandCatalog(scopeSnap.scope, scopeSnap.actions),
      ]);
      setDataset(data);
      setBrandList(brandsRes.list);
      setBrandFallback(brandsRes.fallback);
      const firstActive = data.projects.find((p) => p.profile.archived !== true) ?? data.projects[0];
      const targetKey = routeRecordId || activeProjectKey || firstActive?.profile.project_key || null;
      setActiveProjectKey(targetKey);
      const chosenSlug =
        data.projects.find((p) => p.profile.project_key === targetKey)?.profile.brand_slug ||
        brandsRes.list.default_slug ||
        "default";
      setActiveBrandSlug(chosenSlug);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Video Studio.");
    } finally {
      setLoading(false);
    }
  }, [scopeSnap?.scope.installId, scopeSnap?.scope.digest]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (routeRecordId) setActiveProjectKey(routeRecordId);
  }, [routeRecordId]);

  useEffect(() => {
    if (section !== "projects") setCanvasLibraryPicked(false);
  }, [section]);

  useEffect(() => {
    if (!scopeSnap) return;
    let cancelled = false;
    void loadBrandBundle(scopeSnap.scope, scopeSnap.actions, activeBrandSlug).then((res) => {
      if (!cancelled) {
        setActiveBrand(res.result.brand);
        setBrandFallback(res.fallback);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [scopeSnap?.scope.installId, scopeSnap?.scope.digest, activeBrandSlug]);

  const navigateSection = useCallback(async (nextSection: Section, recordId?: string | null) => {
    try {
      await patchRoute({
        section: nextSection,
        ...(recordId !== undefined ? { record_id: recordId } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update view route.");
    }
  }, []);

  const navAdapter = useMemo<NavigationAdapter>(
    () => ({
      navigate: (href: string) => {
        const nextSection = (href.replace(/^#/, "") || "studio") as Section;
        void navigateSection(nextSection);
      },
      href: (href: string) => href,
      modifiedClicks: "prevent",
    }),
    [navigateSection],
  );

  const activeProjects = useMemo(
    () => (dataset?.projects ?? []).filter((p) => p.profile.archived !== true),
    [dataset],
  );

  const selectedProject = useMemo(() => {
    if (!dataset || dataset.projects.length === 0) return null;
    return (
      dataset.projects.find((p) => p.profile.project_key === activeProjectKey) ??
      activeProjects[0] ??
      dataset.projects[0]
    );
  }, [dataset, activeProjectKey, activeProjects]);

  const projectScenes = useMemo(() => {
    if (!dataset || !selectedProject) return [];
    return dataset.scenes.filter(
      (s) => s.profile.project_key === selectedProject.profile.project_key,
    );
  }, [dataset, selectedProject]);

  const projectRenders = useMemo(() => {
    if (!dataset || !selectedProject) return [];
    return dataset.renders.filter(
      (r) => r.profile.project_key === selectedProject.profile.project_key,
    );
  }, [dataset, selectedProject]);

  const handleOpenProject = async (key: string) => {
    setActiveProjectKey(key);
    const matched = dataset?.projects.find((p) => p.profile.project_key === key);
    if (matched) setActiveBrandSlug(matched.profile.brand_slug);
    if (isCanvasView) {
      setCanvasLibraryPicked(true);
      return;
    }
    await navigateSection("studio", key);
  };

  const handleSeed = async () => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await seedStarterWorkspace(scopeSnap.scope);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to seed workspace.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProject = async (
    rec: StoredRecord<VideoProjectProfile>,
    patch: Partial<VideoProjectProfile>,
  ) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await updateProjectRecord(scopeSnap.scope, rec, patch);
      setNotice(t("savedNotice"));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save project.");
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveProject = async (
    rec: StoredRecord<VideoProjectProfile>,
    archived: boolean,
  ) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await setProjectArchived(scopeSnap.scope, rec, archived);
      setNotice(t("savedNotice"));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update project status.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveScene = async (
    rec: StoredRecord<VideoSceneProfile>,
    patch: Partial<VideoSceneProfile>,
  ) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await updateSceneRecord(scopeSnap.scope, rec, patch);
      setNotice(t("savedNotice"));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save scene.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddScene = async (projectKey: string, nextOrder: number) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await addSceneToProject(scopeSnap.scope, projectKey, nextOrder);
      setNotice(t("savedNotice"));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add scene.");
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateScene = async (
    scene: StoredRecord<VideoSceneProfile>,
    nextOrder: number,
  ) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await duplicateSceneRecord(scopeSnap.scope, scene, nextOrder);
      setNotice(t("savedNotice"));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to duplicate scene.");
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveScene = async (scene: StoredRecord<VideoSceneProfile>) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await archiveSceneRecord(scopeSnap.scope, scene);
      setNotice(t("savedNotice"));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove scene.");
    } finally {
      setSaving(false);
    }
  };

  const handleSwapScenes = async (
    a: StoredRecord<VideoSceneProfile>,
    b: StoredRecord<VideoSceneProfile>,
  ) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      await swapSceneOrder(scopeSnap.scope, a, b);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reorder scenes.");
    } finally {
      setSaving(false);
    }
  };

  const handleUseTemplate = async (
    tpl: VideoTemplate,
    customTitle?: string,
    customAspect?: VideoAspect,
  ) => {
    if (!scopeSnap) return;
    setSaving(true);
    try {
      const key = await createProjectFromTemplate(scopeSnap.scope, {
        title: customTitle || `${tpl.title} — Copy`,
        brandSlug: activeBrandSlug,
        aspect: customAspect ?? tpl.aspect,
        template: tpl,
      });
      setActiveProjectKey(key);
      setNewOpen(false);
      await navigateSection("studio", key);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create storyboard.");
    } finally {
      setSaving(false);
    }
  };

  const brandAccent = activeBrandSlug === "atelier-lumen" ? "#2563eb" : "#b45309";
  const translateScreenUi = useCallback(
    (english: string) =>
      locale === "zh-TW" && english === "Close" ? "關閉" : english,
    [locale],
  );

  const sectionHeading =
    section === "projects"
      ? t("tabProjects")
      : section === "templates"
        ? t("tabTemplates")
        : t("tabBrand");

  return (
    <LocaleTextProvider value={translateScreenUi}>
      <LocaleContext.Provider value={{ locale, t }}>
        <NavigationProvider adapter={navAdapter}>
          <div className="vs-root">
            {!isCanvasView && (section !== "studio" || activeProjects.length === 0) && (
              <header className="vs-headbar">
                <h2 className="vs-section-heading">{section === "studio" ? t("tabStudio") : sectionHeading}</h2>
                <div className="vs-row">
                  <button
                    type="button"
                    className="vs-brand-pill"
                    onClick={() => void navigateSection("brand")}
                  >
                    <span className="vs-dot" style={{ background: brandAccent }} />
                    <span>{t("brandChip", { slug: activeBrandSlug })}</span>
                  </button>
                  <Button size="sm" variant="secondary" onClick={() => void reload()}>
                    {t("refresh")}
                  </Button>
                  {!effectiveReadOnly && (
                    <Button size="sm" variant="primary" onClick={() => setNewOpen(true)}>
                      + {t("newVideo")}
                    </Button>
                  )}
                </div>
              </header>
            )}

            {error && <ErrorNotice onRetry={() => void reload()}>{error}</ErrorNotice>}
            {notice && <Notice className="text-ok">{notice}</Notice>}

            {loading && !dataset ? (
              <Loading>{t("loadingWorkspace")}</Loading>
            ) : section === "templates" ? (
              <TemplatesTab
                readOnly={effectiveReadOnly}
                saving={saving}
                onUseTemplate={(tpl) => void handleUseTemplate(tpl)}
              />
            ) : section === "brand" ? (
              <BrandTab
                brandList={brandList}
                activeBrand={activeBrand}
                activeSlug={activeBrandSlug}
                fallback={brandFallback}
                scenes={projectScenes.map((s) => s.profile)}
                onSelectBrand={(slug) => setActiveBrandSlug(slug)}
              />
            ) : !dataset || dataset.projects.length === 0 ? (
              <EmptyState title={t("emptyWorkspaceTitle")} name="video_projects">
                <p>{t("emptyWorkspaceBody")}</p>
                {!effectiveReadOnly && (
                  <div className="mt-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={saving}
                      onClick={() => void handleSeed()}
                    >
                      {t("seedStarter")}
                    </Button>
                  </div>
                )}
              </EmptyState>
            ) : isCanvasView && section === "projects" && !canvasLibraryPicked ? (
              <div className="vs-canvas-shell">
                <span className="vs-chip num">{t("canvasLibraryMode")}</span>
                <ProjectsTab
                  projects={dataset.projects}
                  scenes={dataset.scenes}
                  initialFilter={(routeParams.status as "all" | VideoStatus) || "all"}
                  readOnly={true}
                  onOpenProject={(key) => void handleOpenProject(key)}
                />
              </div>
            ) : isCanvasView && selectedProject ? (
              <CanvasCompactView
                project={selectedProject}
                scenes={projectScenes}
                brandAccent={brandAccent}
                readOnly={effectiveReadOnly}
                saving={saving}
                onSaveScene={handleSaveScene}
              />
            ) : section === "projects" ? (
              <ProjectsTab
                projects={dataset.projects}
                scenes={dataset.scenes}
                initialFilter={(routeParams.status as "all" | VideoStatus) || "all"}
                readOnly={effectiveReadOnly}
                saving={saving}
                onOpenProject={(key) => void handleOpenProject(key)}
                onArchiveProject={(p, arch) => void handleArchiveProject(p, arch)}
              />
            ) : activeProjects.length === 0 ? (
              <EmptyState title={t("emptyWorkspaceTitle")} name="video_projects">
                <p>{t("emptyWorkspaceBody")}</p>
                <div className="vs-row mt-2">
                  <Button size="sm" variant="secondary" onClick={() => void navigateSection("projects")}>
                    {t("tabProjects")}
                  </Button>
                  {!effectiveReadOnly && (
                    <Button size="sm" variant="primary" onClick={() => setNewOpen(true)}>
                      + {t("newVideo")}
                    </Button>
                  )}
                </div>
              </EmptyState>
            ) : selectedProject ? (
              <StudioTab
                project={selectedProject}
                allProjects={dataset.projects}
                scenes={projectScenes}
                renders={projectRenders}
                brandAccent={brandAccent}
                readOnly={effectiveReadOnly}
                saving={saving}
                onSelectProject={(key) => void handleOpenProject(key)}
                onOpenBrand={() => void navigateSection("brand")}
                onRefresh={() => void reload()}
                onNewVideo={() => setNewOpen(true)}
                onSaveProject={handleSaveProject}
                onSaveScene={handleSaveScene}
                onAddScene={handleAddScene}
                onDuplicateScene={handleDuplicateScene}
                onArchiveScene={handleArchiveScene}
                onSwapScenes={handleSwapScenes}
              />
            ) : null}

            {newOpen && (
              <DrawerShell
                kind="video_project"
                label={t("drawerNewTitle")}
                title={t("drawerNewTitle")}
                scrim="outlet"
                onClose={() => setNewOpen(false)}
                tabs={[
                  {
                    id: "create",
                    label: t("newVideo"),
                    panel: (
                      <form
                        id="vs-new-project-form"
                        className="vs-stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleUseTemplate(VIDEO_TEMPLATES[0], newTitle, newAspect);
                        }}
                      >
                        <Field label={t("projectTitleLabel")}>
                          {(props) => (
                            <input
                              {...props}
                              type="text"
                              className="field"
                              value={newTitle}
                              placeholder="Cold Brew Summer Launch — 9:16 Reel"
                              onChange={(e) => setNewTitle(e.target.value)}
                            />
                          )}
                        </Field>
                        <Field label={t("aspectLabel")}>
                          {(props) => (
                            <Select
                              id={props.id}
                              value={newAspect}
                              onChange={(v) => setNewAspect(v as VideoAspect)}
                              options={[
                                { value: "9:16", label: "9:16 Reels / Shorts" },
                                { value: "1:1", label: "1:1 Square Ad" },
                                { value: "16:9", label: "16:9 Landscape" },
                              ]}
                            />
                          )}
                        </Field>
                      </form>
                    ),
                  },
                ]}
                foot={
                  <div className="vs-row vs-end">
                    <Button size="sm" variant="secondary" onClick={() => setNewOpen(false)}>
                      {t("cancel")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={saving}
                      onClick={() => void handleUseTemplate(VIDEO_TEMPLATES[0], newTitle, newAspect)}
                    >
                      {t("createProjectBtn")}
                    </Button>
                  </div>
                }
              />
            )}
          </div>
        </NavigationProvider>
      </LocaleContext.Provider>
    </LocaleTextProvider>
  );
}
