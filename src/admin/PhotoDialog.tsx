import { useEffect, useRef, useState } from "preact/hooks";
import {
  cropPhoto,
  loadImage,
  MAX_ZOOM,
  PHOTO_SIZE,
  settled,
  type Original,
} from "../show/photos";

/**
 * Where the photo sits in its circle, and whether it is in black and white.
 * Nothing changes on the screens until it is saved.
 */
export function PhotoDialog(props: {
  name: string;
  original: Original;
  /** Resolves to whether it was saved. */
  onSave: (photo: string, original: Original) => Promise<boolean>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const from = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [value, setValue] = useState(props.original);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    dialog.current!.showModal();
    loadImage(props.original.image).then(setImage, () =>
      setError("No puc obrir aquesta imatge."),
    );
  }, []);

  useEffect(() => {
    if (image) cropPhoto(canvas.current!, image, value);
  }, [image, value]);

  const change = (patch: Partial<Original>) =>
    image && setValue((v) => settled(image, { ...v, ...patch }));

  /** By so many pixels of the page, the photo following the pointer. */
  function drag(dx: number, dy: number): void {
    if (!image) return;
    const shown = canvas.current!.getBoundingClientRect().width;
    setValue((v) => {
      const side = Math.min(image.width, image.height) / v.zoom;
      return settled(image, {
        ...v,
        x: v.x - (dx / shown) * (side / image.width),
        y: v.y - (dy / shown) * (side / image.height),
      });
    });
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError("");
    const photo = canvas.current!.toDataURL("image/jpeg", 0.85);
    if (await props.onSave(photo, value)) return props.onClose();
    setSaving(false);
    setError("No s'ha pogut desar la foto. Torna-ho a provar.");
  }

  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-6, 0],
    ArrowRight: [6, 0],
    ArrowUp: [0, -6],
    ArrowDown: [0, 6],
  };

  return (
    <dialog
      ref={dialog}
      class="photo-dialog"
      aria-label={`Ajusta la foto de ${props.name}`}
      onClose={props.onClose}
    >
      <h2>Foto de {props.name}</h2>
      <div
        class="photo-stage"
        tabIndex={0}
        role="group"
        aria-label="Arrossega la foto, o mou-la amb les fletxes"
        onKeyDown={(e) => {
          const by = ARROWS[e.key];
          if (!by) return;
          e.preventDefault();
          drag(...by);
        }}
        onPointerDown={(e) => {
          if (from.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const was = from.current;
          if (was?.pointer !== e.pointerId) return;
          drag(e.clientX - was.x, e.clientY - was.y);
          from.current = { ...was, x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (from.current = null)}
        onPointerCancel={() => (from.current = null)}
        onWheel={(e) => {
          e.preventDefault();
          change({ zoom: value.zoom * Math.exp(-e.deltaY / 800) });
        }}
      >
        <canvas ref={canvas} width={PHOTO_SIZE} height={PHOTO_SIZE} />
      </div>
      <p class="muted">Arrossega la foto per col·locar-la dins del cercle.</p>
      <label class="field">
        <span>Mida</span>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={value.zoom}
          onInput={(e) => change({ zoom: Number(e.currentTarget.value) })}
        />
      </label>
      <label class="check">
        <input
          type="checkbox"
          checked={value.bw}
          onChange={(e) => change({ bw: e.currentTarget.checked })}
        />
        Blanc i negre
      </label>
      {error && <p class="error">{error}</p>}
      <div class="row">
        <button
          class="primary"
          disabled={!image || saving}
          onClick={() => void save()}
        >
          {saving ? "Desant…" : "Desa"}
        </button>
        <button onClick={() => dialog.current!.close()}>Cancel·la</button>
      </div>
    </dialog>
  );
}
