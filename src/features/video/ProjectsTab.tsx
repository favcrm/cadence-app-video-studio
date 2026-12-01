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

interface ProjectsTabProps {
  projects: StoredRecord<VideoProjectProfile>[];
  scenes: StoredRecord<VideoSceneProfile>[];
  initialFilter?: "all" | VideoStatus;
  onOpenProject: (projectKey: string) => void;
}

export function ProjectsTab({
  projects,
  scenes,
  initialFilter = "all",
  onOpenProject,
}: ProjectsTabProps) {
  const { t } = useLocale();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | VideoStatus>(initialFilter);

  const q = query.trim().toLowerCase();
  const filtered = projects.filter((p) => {
    if (filter !== "all" && p.profile.status !== filter) return false;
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
            ] as ["all" | VideoStatus, string][]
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
                  <span className="vs-thumb-badge">{p.profile.status}</span>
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
                    <Button
                      size="sm"
                      variant="secondary"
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
