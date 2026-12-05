import { Button, DrawerShell, Field } from "@cadence/screen-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseStoryboard, type StoryboardDraft } from "../../domain/storyboard";
import { useLocale } from "./locale";

interface ImportStoryboardDrawerProps {
  onClose: () => void;
  onCreate: (draft: StoryboardDraft) => Promise<void>;
}

export function ImportStoryboardDrawer({ onClose, onCreate }: ImportStoryboardDrawerProps) {
  const { t } = useLocale();
  const [input, setInput] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const parsed = useMemo(() => parseStoryboard(input), [input]);

  useEffect(() => { textarea.current?.focus(); }, []);

  const submit = async () => {
    if (busy.current) return;
    setAttempted(true);
    setSaveError(false);
    if (!parsed.ok) {
      textarea.current?.focus();
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      await onCreate(parsed.draft);
    } catch {
      setSaveError(true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const validationError = attempted && !parsed.ok
    ? parsed.code === "scene" ? t("storyboardSceneError", { scene: parsed.scene })
      : t(parsed.code === "size" ? "storyboardSizeError" : parsed.code === "json" ? "storyboardJsonError" : "storyboardFormatError")
    : null;

  return (
    <DrawerShell
      kind="video_project"
      label={t("importStoryboard")}
      title={t("importStoryboard")}
      scrim="outlet"
      onClose={() => { if (!busy.current) onClose(); }}
      tabs={[{
        id: "import",
        label: t("importStoryboard"),
        panel: (
          <form className="vs-stack" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <p id="storyboard-help">{t("importStoryboardHelp")}</p>
            <Field label={t("storyboardInput")}>
              {(props) => (
                <textarea
                  {...props}
                  ref={textarea}
                  className="field"
                  rows={12}
                  value={input}
                  disabled={saving}
                  aria-invalid={validationError ? true : undefined}
                  aria-describedby={validationError ? "storyboard-help storyboard-error" : "storyboard-help"}
                  onChange={(event) => { setInput(event.target.value); setSaveError(false); }}
                />
              )}
            </Field>
            {validationError && <p id="storyboard-error" role="alert">{validationError}</p>}
            {saveError && <p role="alert">{t("storyboardSaveError")}</p>}
            <div aria-live="polite">
              {parsed.ok && t("storyboardImportSummary", { title: parsed.draft.title, aspect: parsed.draft.aspect, count: parsed.draft.scenes.length })}
            </div>
          </form>
        ),
      }]}
      foot={
        <div className="vs-row vs-end">
          <Button size="sm" variant="secondary" disabled={saving} onClick={onClose}>{t("cancel")}</Button>
          <Button size="sm" variant="primary" disabled={saving} onClick={() => void submit()}>
            {t(saving ? "storyboardSaving" : "createProjectBtn")}
          </Button>
        </div>
      }
    />
  );
}
