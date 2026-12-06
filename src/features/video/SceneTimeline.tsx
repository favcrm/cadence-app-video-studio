import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { sceneSourceLabel, type StoredRecord, type VideoSceneProfile } from "../../domain/video";
import { useLocale } from "./locale";

type Scene = StoredRecord<VideoSceneProfile>;
type Gesture =
  | { kind: "move"; pointerId: number; scene: Scene; from: number; to: number; startX: number; startScroll: number }
  | { kind: "trim"; pointerId: number; scene: Scene; startX: number; width: number; duration: number };

export function clampSceneDuration(value: number): number {
  return Math.max(15, Math.min(100, Math.round(value / 5) * 5));
}

export function sceneDropIndex(from: number, displacement: number, items: ArrayLike<Pick<HTMLElement, "getBoundingClientRect">>): number {
  if (Math.abs(displacement) < 4) return from;
  const source = items[from].getBoundingClientRect();
  const center = source.left + source.width / 2 + displacement;
  let to = from;
  const step = displacement > 0 ? 1 : -1;
  for (let i = from + step; i >= 0 && i < items.length; i += step) {
    const bounds = items[i].getBoundingClientRect();
    if (step > 0 ? center < bounds.left + bounds.width / 2 : center > bounds.left + bounds.width / 2) break;
    to = i;
  }
  return to;
}

interface Props {
  scenes: Scene[];
  selectedIndex: number;
  readOnly: boolean;
  disabled: boolean;
  canReorder: boolean;
  onSelect: (index: number) => void;
  onMove: (scene: Scene, index: number) => void;
  onTrim: (scene: Scene, duration: number) => void;
}

export function SceneTimeline({ scenes, selectedIndex, readOnly, disabled, canReorder, onSelect, onMove, onTrim }: Props) {
  const { locale, t } = useLocale();
  const lane = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [preview, setPreview] = useState<Gesture | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const cancel = () => { gesture.current = null; setPreview(null); };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current) {
        event.preventDefault();
        event.stopPropagation();
        cancel();
        setAnnouncement(t("timelineCancelled"));
      }
    };
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, [t]);
  useEffect(() => { if (disabled || readOnly) cancel(); }, [disabled, readOnly]);

  const begin = (event: ReactPointerEvent<HTMLButtonElement>, next: Gesture) => {
    if (disabled || !event.isPrimary || event.button !== 0 || gesture.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = next;
    setPreview(next);
  };
  const update = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    let next: Gesture;
    if (current.kind === "trim") {
      next = { ...current, duration: clampSceneDuration(current.scene.profile.duration_ds + (event.clientX - current.startX) * current.scene.profile.duration_ds / current.width) };
    } else {
      const items = lane.current?.querySelectorAll<HTMLElement>("[data-scene-index]");
      if (!items?.length) return;
      const displacement = event.clientX - current.startX;
      if (Math.abs(displacement) >= 4) {
        const rect = lane.current!.getBoundingClientRect();
        if (event.clientX < rect.left + 30) lane.current!.scrollLeft -= 12;
        if (event.clientX > rect.right - 30) lane.current!.scrollLeft += 12;
      }
      const to = sceneDropIndex(current.from, displacement + lane.current!.scrollLeft - current.startScroll, items);
      next = { ...current, to: Math.abs(displacement) < 4 ? current.from : to };
    }
    gesture.current = next;
    setPreview(next);
  };
  const finish = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    cancel();
    if (current.kind === "move" && current.from !== current.to) {
      onMove(current.scene, current.to);
    } else if (current.kind === "trim" && current.duration !== current.scene.profile.duration_ds) {
      onTrim(current.scene, current.duration);
    }
  };
  const cancelPointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (gesture.current?.pointerId === event.pointerId) cancel();
  };
  const pointerProps = { onPointerMove: update, onPointerUp: finish, onPointerCancel: cancelPointer, onLostPointerCapture: cancelPointer };

  return (
    <>
      <div className="vs-track-lane" ref={lane}>
        {scenes.map((scene, index) => {
          const trimmed = preview?.kind === "trim" && preview.scene.id === scene.id ? preview.duration : scene.profile.duration_ds;
          const drop = preview?.kind === "move" && preview.from !== preview.to && preview.to === index;
          return (
            <div key={scene.id} data-scene-index={index} className={`vs-scene-block ${index === selectedIndex ? "is-selected" : ""} ${drop ? (preview!.kind === "move" && preview!.to > preview!.from ? "is-drop-after" : "is-drop-before") : ""}`} style={{ flex: `${Math.max(15, trimmed)} 0 0` }}>
              <button type="button" className="vs-scene-select" onClick={() => onSelect(index)}>
                <span className="vs-block-title">{scene.profile.title}</span>
                <span className="vs-block-meta num"><span>{sceneSourceLabel(scene.profile.source, locale)}</span><span>{(trimmed / 10).toFixed(1)}s</span></span>
              </button>
              {!readOnly && <>
                <button type="button" className="vs-drag-handle" disabled={disabled || !canReorder} aria-label={t("reorderScene", { title: scene.profile.title })} title={t("reorderScene", { title: scene.profile.title })} onPointerDown={(event) => begin(event, { kind: "move", pointerId: event.pointerId, scene, from: index, to: index, startX: event.clientX, startScroll: lane.current!.scrollLeft })} {...pointerProps}>⋮⋮</button>
                <button type="button" className="vs-trim-handle" disabled={disabled} aria-label={t("trimScene", { title: scene.profile.title })} title={t("trimScene", { title: scene.profile.title })} onPointerDown={(event) => begin(event, { kind: "trim", pointerId: event.pointerId, scene, startX: event.clientX, width: event.currentTarget.parentElement!.getBoundingClientRect().width, duration: scene.profile.duration_ds })} {...pointerProps}>│</button>
              </>}
            </div>
          );
        })}
      </div>
      <span className="vs-timeline-status" role="status">{announcement}</span>
    </>
  );
}
