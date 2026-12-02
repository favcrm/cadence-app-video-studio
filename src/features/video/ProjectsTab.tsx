import { Button, EmptyState } from "@cadence/screen-ui";
import { useState } from "react";
import {
  fmtDeciseconds,
  projectTotalDs,
  type StoredRecord,
  type VideoProjectProfile,
  type VideoSceneProfile,
  type VideoStatus,
} from "../../domain/video";
import { useLocale } from "./locale";
import { SceneArtwork } from "./SceneStage";

type ProjectFilter = "all" | VideoStatus | "archived";

interface ProjectsTabProps {
  projects: StoredRecord<VideoProjectProfile>[];
  scenes: StoredRecord<VideoSceneProfile>[];
  initialFilter?: ProjectFilter;
  readOnly?: boolean;
  saving?: boolean;
  onOpenProject: (projectKey: string) => void;
  onArchiveProject?: (project: StoredRecord<VideoProjectProfile>, archived: boolean) => void;
}

export function ProjectsTab({
  projects,
  scenes,
  initialFilter = "all",
  readOnly = false,
  saving = false,
  onOpenProject,
  onArchiveProject,
}: ProjectsTabProps) {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>(initialFilter);

  const q = query.trim().toLowerCase();
  const filtered = projects.filter((p) => {
    const isArchived = p.profile.archived === true;
    if (filter === "archived") {
      if (!isArchived) return false;
    } else {
      if (isArchived) return false;
      if (filter !== "all" && p.profile.status !== filter) return false;
    }
    if (
      q &&
      !p.profile.title.toLowerCase().includes(q) &&
      !p.profile.brand_slug.toLowerCase().includes(q) &&
      !p.profile.engine.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="vs-stack">
      <div className="vs-toolbar">
        <input
          type="search"
          className="field vs-search"
          value={query}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="vs-seg" role="group" aria-label="Filter projects">
          {(
            [
              ["all", t("filterAll")],
              ["ready", t("filterReady")],
              ["rendering", t("filterRendering")],
              ["draft", t("filterDraft")],
              ["archived", t("filterArchived")],
            ] as [ProjectFilter, string][]
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className="vs-seg-btn"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title={t("noMatchProjects")} name="video_projects">
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              {t("clearFilters")}
            </Button>
          </div>
        </EmptyState>
      ) : (
        <div className="vs-cards-grid">
          {filtered.map((p) => {
            const pScenes = scenes.filter((s) => s.profile.project_key === p.profile.project_key);
            const first = pScenes[0]?.profile;
            const dur = projectTotalDs(pScenes.map((s) => s.profile));
            const isArchived = p.profile.archived === true;
            return (
              <article key={p.id} className="vs-card">
                <button
                  type="button"
                  className="vs-card-thumb"
                  onClick={() => onOpenProject(p.profile.project_key)}
                >
                  {first && (
                    <SceneArtwork
                      scene={first}
                      brandSlug={p.profile.brand_slug}
                      accent="#61afef"
                      compact
                    />
                  )}
                  <span className="vs-thumb-badge">
                    {isArchived ? t("filterArchived") : p.profile.status}
                  </span>
                  <span className="vs-thumb-dur num">{fmtDeciseconds(dur)}</span>
                </button>
                <div className="vs-card-body">
                  <div className="vs-card-title">{p.profile.title}</div>
                  <div className="vs-card-meta num">
                    <span>
                      {p.profile.brand_slug} · {p.profile.aspect}
                    </span>
                    <span>{pScenes.length} scenes</span>
                  </div>
                  <div className="vs-card-foot">
                    {!readOnly && onArchiveProject && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={saving}
                        onClick={() => onArchiveProject(p, !isArchived)}
                      >
                        {isArchived ? t("restoreProject") : t("archiveProject")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onOpenProject(p.profile.project_key)}
                    >
                      {t("openInStudio")}
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
