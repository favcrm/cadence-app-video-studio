import { Button } from "@cadence/screen-ui";
import { useState } from "react";
import {
  VIDEO_TEMPLATES,
  fmtDeciseconds,
  type VideoAspect,
  type VideoTemplate,
} from "../../domain/video";
import { useLocale } from "./locale";

interface TemplatesTabProps {
  readOnly: boolean;
  saving: boolean;
  onUseTemplate: (tpl: VideoTemplate) => void;
}

export function TemplatesTab({ readOnly, saving, onUseTemplate }: TemplatesTabProps) {
  const { t } = useLocale();
  const [arFilter, setArFilter] = useState<"all" | VideoAspect>("all");
  const list = VIDEO_TEMPLATES.filter((tpl) => arFilter === "all" || tpl.aspect === arFilter);

  return (
    <div className="vs-stack">
      <div className="vs-toolbar">
        <div className="vs-seg" role="group" aria-label={t("aspectLabel")}>
          {(["all", "9:16", "1:1", "16:9"] as const).map((f) => (
            <button
              key={f}
              type="button"
              className="vs-seg-btn"
              aria-pressed={arFilter === f}
              onClick={() => setArFilter(f)}
            >
              {f === "all" ? t("filterAll") : f}
            </button>
          ))}
        </div>
      </div>

      <div className="vs-cards-grid">
        {list.map((tpl) => (
          <article key={tpl.id} className="vs-card">
            <div
              className="vs-card-thumb"
              style={{ background: `linear-gradient(145deg, #161a22, ${tpl.accent}44)` }}
            >
              <span className="vs-thumb-badge">{tpl.category}</span>
              <div className="vs-tpl-center">
                <div className="vs-art-kicker num">{tpl.aspect}</div>
                <div className="vs-art-hook">{tpl.title}</div>
              </div>
              <span className="vs-thumb-dur num">
                {fmtDeciseconds(tpl.duration_ds)} · {tpl.scenes.length}
              </span>
            </div>
            <div className="vs-card-body">
              <div className="vs-card-title">{tpl.title}</div>
              <div className="vs-muted">{tpl.desc}</div>
              {!readOnly && (
                <div className="vs-card-foot">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={saving}
                    onClick={() => onUseTemplate(tpl)}
                  >
                    {t("useTemplate")}
                  </Button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
