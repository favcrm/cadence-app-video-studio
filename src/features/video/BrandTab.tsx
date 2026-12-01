import { Notice } from "@cadence/screen-ui";
import {
  evaluateBrandCompliance,
  type BrandBundle,
  type BrandListResult,
  type VideoSceneProfile,
} from "../../domain/video";
import { useLocale } from "./locale";

interface BrandTabProps {
  brandList: BrandListResult;
  activeBrand: BrandBundle | null;
  activeSlug: string;
  fallback: boolean;
  scenes: readonly VideoSceneProfile[];
  onSelectBrand: (slug: string) => void;
}

export function BrandTab({
  brandList,
  activeBrand,
  activeSlug,
  fallback,
  scenes,
  onSelectBrand,
}: BrandTabProps) {
  const { t } = useLocale();
  const compliance = evaluateBrandCompliance(scenes, activeBrand);
  const files = activeBrand?.files ?? {};

  return (
    <div className="vs-stack">
      <div className="vs-toolbar">
        <div>
          <h2 className="vs-section-heading">{t("brandKitTitle")}</h2>
          <div className="vs-muted">{t("brandSourceNote", { slug: activeSlug })}</div>
        </div>
        <div className="vs-seg" role="group" aria-label={t("projectBrandLabel")}>
          {brandList.brands.map((b) => (
            <button
              key={b.slug}
              type="button"
              className="vs-seg-btn"
              aria-pressed={b.slug === activeSlug}
              onClick={() => onSelectBrand(b.slug)}
            >
              {b.slug}
            </button>
          ))}
        </div>
      </div>

      {fallback && <Notice>{t("brandFallbackNotice")}</Notice>}

      <Notice className={compliance.ok ? "text-ok" : "bg-warn/10 border-warn/40 text-warn"}>
        {compliance.ok ? (
          <span>
            {t("brandComplianceOk")}
            {compliance.protectedMatches.length > 0 &&
              ` (${compliance.protectedMatches.join(", ")})`}
          </span>
        ) : (
          <div>
            <div>{t("brandComplianceWarn")}</div>
            <ul>
              {[...compliance.forbiddenHits, ...compliance.lengthWarnings].map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          </div>
        )}
      </Notice>

      <div className="vs-brand-grid">
        {(["brand.md", "guardrails.md", "examples.md", "visual.md"] as const).map((name) => (
          <section key={name} className="vs-panel-card">
            <div className="vs-chip num">{name}</div>
            <pre className="vs-pre">{files[name] ?? "—"}</pre>
          </section>
        ))}
      </div>

      <section className="vs-panel-card">
        <div className="vs-chip num">assets/* & _map.json</div>
        {activeBrand && activeBrand.assets.length > 0 ? (
          <ul className="vs-asset-list num">
            {activeBrand.assets.map((a) => (
              <li key={a.path}>
                {a.name} · {a.mime} · {a.size} B
              </li>
            ))}
          </ul>
        ) : (
          <div className="vs-muted">{t("noBrandAssets", { slug: activeSlug })}</div>
        )}
        {Object.keys(brandList.destination_map).length > 0 && (
          <pre className="vs-pre">{JSON.stringify(brandList.destination_map, null, 2)}</pre>
        )}
      </section>
    </div>
  );
}
