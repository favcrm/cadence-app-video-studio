import {
  ApiError,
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
import type { StoryboardDraft } from "../../domain/storyboard";
import {
  SYNTHETIC_BRANDS_FALLBACK,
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
import { ImportStoryboardDrawer } from "./ImportStoryboardDrawer";
import { LocaleContext, translate, type LocaleKey } from "./locale";
import { ProjectsTab } from "./ProjectsTab";
import {
  addSceneToProject,
  archiveSceneRecord,
  createProject,
  duplicateSceneRecord,
  loadBrandBundle,
  loadBrandCatalog,
  loadWorkspaceData,
  setProjectArchived,
  moveSceneOrder,
  orderProjectScenes,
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

  const [lastProjectKey, setLastProjectKey] = useState<string | null>(null);
  const [canvasProjectKey, setCanvasProjectKey] = useState<string | null>(null);
  const [brandList, setBrandList] = useState<BrandListResult>({
    default_slug: "default",
    destination_map: {},
    brands: [{ slug: "default", files: [], asset_count: 0 }],
  });
  const [activeBrandSlug, setActiveBrandSlug] = useState<string>("default");
  const [activeBrand, setActiveBrand] = useState<BrandBundle | null>(SYNTHETIC_BRANDS_FALLBACK.default);
  const [brandFallback, setBrandFallback] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importUncertain, setImportUncertain] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newAspect, setNewAspect] = useState<VideoAspect>("9:16");

  const section: Section = scopeSnap?.route.section ?? "projects";
  const routeParams = scopeSnap?.route.params ?? {};
  const routeRecordId = scopeSnap?.route.record_id || routeParams.id || null;
  const isCanvasView =
    surfaceRole === "canvas" || routeParams.mode === "preview" || routeParams.mode === "edit";
  const effectiveReadOnly =
    canvasReadOnly || routeParams.mode === "preview" || !scopeSnap?.actions.includes("records.update");
  const canCreate = !isCanvasView && !effectiveReadOnly && scopeSnap?.actions.includes("records.batch") === true;
  const canImport = canCreate && surfaceRole !== "drawer" && !importUncertain;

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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Video Studio.");
    } finally {
      setLoading(false);
    }
  }, [scopeSnap?.scope.installId, scopeSnap?.scope.digest]);

  const refreshRecords = async (table: "projects" | "scenes") => {
    if (!scopeSnap) return;
    const result = await loadWorkspaceData(scopeSnap.scope, dataset ?? undefined, table);
    setDataset(current => current ? { ...current, [table]: result[table] } : result);
  };

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    setCanvasProjectKey(null);
    setLastProjectKey(null);
  }, [scopeSnap?.scope.installId, scopeSnap?.scope.digest]);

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
        record_id: recordId ?? null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update view route.");
    }
  }, []);

  const navAdapter = useMemo<NavigationAdapter>(
    () => ({
      navigate: (href: string) => {
        const nextSection = (href.replace(/^#/, "") || "projects") as Section;
        void navigateSection(nextSection);
      },
      href: (href: string) => href,
      modifiedClicks: "prevent",
    }),
    [navigateSection],
  );

  const projectKey = section === "studio" ? routeRecordId : isCanvasView ? canvasProjectKey : null;
  const selectedProject = dataset?.projects.find((p) => p.profile.project_key === projectKey);
  const recentDraft = dataset?.projects.find((p) =>
    p.profile.archived !== true && p.profile.status === "draft" && p.profile.project_key === lastProjectKey,
  ) ?? dataset?.projects.find((p) => p.profile.archived !== true && p.profile.status === "draft");
  const projectBrandSlug = selectedProject?.profile.brand_slug ?? brandList.default_slug;

  useEffect(() => {
    setActiveBrandSlug(projectBrandSlug);
  }, [projectBrandSlug, projectKey]);

  useEffect(() => {
    if (!isCanvasView && selectedProject) setLastProjectKey(selectedProject.profile.project_key);
  }, [isCanvasView, selectedProject]);

  const projectScenes = useMemo(() => {
    if (!dataset || !selectedProject) return [];
    return orderProjectScenes(dataset.scenes.filter(
      (s) => s.profile.project_key === selectedProject.profile.project_key,
    ), selectedProject.profile.scene_order_json);
  }, [dataset, selectedProject]);

  const projectRenders = useMemo(() => {
    if (!dataset || !selectedProject) return [];
    return dataset.renders.filter(
      (r) => r.profile.project_key === selectedProject.profile.project_key,
    );
  }, [dataset, selectedProject]);

  const handleOpenProject = async (key: string) => {
    if (isCanvasView) {
      setCanvasProjectKey(key);
      return;
    }
    await navigateSection("studio", key);
  };

  const openBlank = () => {
    if (!canCreate) return;
    setNewTitle("");
    setNewAspect("9:16");
    setError(null);
    setNewOpen(true);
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
      await refreshRecords("projects");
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
      await refreshRecords("projects");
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
      await refreshRecords("scenes");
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
      await addSceneToProject(scopeSnap.scope, projectKey, nextOrder, { title: t("sceneNumber", { number: nextOrder }) });
      setNotice(t("savedNotice"));
      await refreshRecords("scenes");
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
      await refreshRecords("scenes");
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
      await refreshRecords("scenes");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove scene.");
    } finally {
      setSaving(false);
    }
  };

  const handleMoveScene = async (scene: StoredRecord<VideoSceneProfile>, index: number): Promise<boolean> => {
    if (!scopeSnap || !selectedProject) return false;
    setSaving(true);
    try {
      const moved = await moveSceneOrder(scopeSnap.scope, selectedProject, projectScenes, scene.id, index);
      if (moved) await refreshRecords("projects");
      return moved;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reorder scenes.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleCreateProject = async (title: string, aspect: VideoAspect, template?: VideoTemplate) => {
    const name = title.trim();
    if (!scopeSnap || !canCreate || saving || !name) return;
    setSaving(true);
    setError(null);
    try {
      const key = await createProject(scopeSnap.scope, {
        title: name,
        brandSlug: activeBrandSlug,
        aspect,
        content: template ? { kind: "template", template } : undefined,
      });
      setNewOpen(false);
      await reload();
      await navigateSection("studio", key);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("createProjectError"));
    } finally {
      setSaving(false);
    }
  };

  const handleImportStoryboard = async (draft: StoryboardDraft) => {
    if (!scopeSnap || !canImport) throw new Error("Import unavailable");
    let key: string;
    try {
      key = await createProject(scopeSnap.scope, {
        title: draft.title,
        brandSlug: activeBrandSlug,
        aspect: draft.aspect,
        content: { kind: "storyboard", draft },
      });
    } catch (error) {
      if (!(error instanceof ApiError) || (error.code !== "connection_lost" && error.code !== "uncertain")) throw error;
      setImportUncertain(true);
      setImportOpen(false);
      return;
    }
    setImportOpen(false);
    await reload();
    await navigateSection("studio", key);
  };

  const brandAccent = activeBrandSlug === "atelier-lumen" ? "#2563eb" : "#b45309";
  const translateScreenUi = useCallback(
    (english: string) =>
      locale === "zh-TW" && english === "Close" ? "關閉" : english,
    [locale],
  );

  const sectionHeading =
    section === "studio" ? t("tabStudio")
      : section === "projects" ? t("tabProjects")
        : section === "templates" ? t("tabTemplates") : t("tabBrand");

  return (
    <LocaleTextProvider value={translateScreenUi}>
      <LocaleContext.Provider value={{ locale, t }}>
        <NavigationProvider adapter={navAdapter}>
          <div className="vs-root">
            {!isCanvasView && (section !== "studio" || !selectedProject) && (
              <header className="vs-headbar">
                <h2 className="vs-section-heading">{sectionHeading}</h2>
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
                  {section === "projects" && canImport && (dataset?.projects.length ?? 0) > 0 && (
                    <Button size="sm" variant="secondary" disabled={saving} onClick={() => setImportOpen(true)}>
                      {t("importStoryboard")}
                    </Button>
                  )}
                  {canCreate && (dataset?.projects.length ?? 0) > 0 && (
                    <Button size="sm" variant="primary" disabled={saving} onClick={openBlank}>
                      {t("newVideo")}
                    </Button>
                  )}
                </div>
              </header>
            )}

            {error && <ErrorNotice onRetry={() => void reload()}>{error}</ErrorNotice>}
            {importUncertain && <ErrorNotice>{t("storyboardSaveUncertain")}</ErrorNotice>}
            {notice && <Notice className="text-ok">{notice}</Notice>}

            {loading && !dataset ? (
              <Loading>{t("loadingWorkspace")}</Loading>
            ) : section === "templates" ? (
              <TemplatesTab
                readOnly={!canCreate}
                saving={saving}
                onUseTemplate={(tpl) => void handleCreateProject(t("templateCopy", { title: tpl.title }), tpl.aspect, tpl)}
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
            ) : !dataset ? null : isCanvasView && section === "projects" && !canvasProjectKey ? (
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
                canLaunchEditor={!effectiveReadOnly && surfaceRole === "primary"}
                saving={saving}
                resumeProject={recentDraft}
                onOpenProject={(key) => void handleOpenProject(key)}
                onArchiveProject={(p, arch) => void handleArchiveProject(p, arch)}
                onNewBlank={canCreate ? openBlank : undefined}
                onBrowseTemplates={canCreate ? () => void navigateSection("templates") : undefined}
                onImportStoryboard={canImport ? () => setImportOpen(true) : undefined}
              />
            ) : !selectedProject ? (
              <EmptyState title={t(projectKey ? "projectUnavailable" : "chooseProject")} name="video_projects">
                <div className="vs-row mt-2">
                  {!isCanvasView && (
                    <Button size="sm" onClick={() => void navigateSection("projects")}>
                      {t("tabProjects")}
                    </Button>
                  )}
                </div>
              </EmptyState>
            ) : (
              <StudioTab
                key={selectedProject.id}
                project={selectedProject}
                allProjects={dataset.projects}
                scenes={projectScenes}
                clipLibrary={dataset.scenes}
                renders={projectRenders}
                brandAccent={brandAccent}
                readOnly={effectiveReadOnly || selectedProject.profile.archived === true}
                saving={saving}
                onSelectProject={(key) => void handleOpenProject(key)}
                onOpenBrand={() => void navigateSection("brand")}
                onRefresh={() => void reload()}
                onNewVideo={canCreate ? openBlank : undefined}
                onSaveProject={handleSaveProject}
                onSaveScene={handleSaveScene}
                onAddScene={handleAddScene}
                onDuplicateScene={handleDuplicateScene}
                onArchiveScene={handleArchiveScene}
                canReorder={!effectiveReadOnly}
                onMoveScene={handleMoveScene}
              />
            )}

            {importOpen && canImport && !newOpen && (
              <ImportStoryboardDrawer onClose={() => setImportOpen(false)} onCreate={handleImportStoryboard} />
            )}

            {newOpen && canCreate && (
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
                        className="vs-stack"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleCreateProject(newTitle, newAspect);
                        }}
                      >
                        {error && <ErrorNotice>{error}</ErrorNotice>}
                        <Field label={t("projectTitleLabel")}>
                          {(props) => (
                            <input
                              {...props}
                              type="text"
                              className="field"
                              value={newTitle}
                              maxLength={160}
                              required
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
                                { value: "9:16", label: "9:16" },
                                { value: "1:1", label: "1:1" },
                                { value: "16:9", label: "16:9" },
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
                      disabled={saving || !newTitle.trim()}
                      onClick={() => void handleCreateProject(newTitle, newAspect)}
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
