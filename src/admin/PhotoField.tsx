import { useState } from "preact/hooks";
import type { Db } from "../show/db";
import {
  originalOf,
  readOriginal,
  savePhoto,
  type Original,
} from "../show/photos";
import { PhotoDialog } from "./PhotoDialog";

/** A contestant's photo: chosen, adjusted in a popup and, once saved, on the screens. */
export function PhotoField(props: {
  db: Db;
  showId: string;
  seat: number;
  name: string;
  photo: string;
}) {
  const { db, showId, seat, photo } = props;
  const [error, setError] = useState("");
  const [adjusting, setAdjusting] = useState<Original | null>(null);

  async function pick(file: File | undefined): Promise<void> {
    if (!file) return;
    setError("");
    try {
      setAdjusting(await readOriginal(file));
    } catch {
      setError("No puc obrir aquesta imatge. Prova-ho amb un JPG o un PNG.");
    }
  }

  async function adjust(): Promise<void> {
    setError("");
    try {
      setAdjusting(await originalOf(db, showId, seat, photo));
    } catch (err) {
      console.warn("[admin] photo not loaded", err);
      setError("No s'ha pogut obrir la foto. Torna-ho a provar.");
    }
  }

  async function put(
    value: string,
    original: Original | null,
  ): Promise<boolean> {
    try {
      await savePhoto(db, showId, seat, value, original);
      return true;
    } catch (err) {
      console.warn("[admin] photo not saved", err);
      return false;
    }
  }

  async function remove(): Promise<void> {
    setError("");
    if (!(await put("", null)))
      setError("No s'ha pogut treure la foto. Torna-ho a provar.");
  }

  return (
    <div class="row photo-field">
      {photo ? (
        <img src={photo} alt={`Foto de ${props.name}`} />
      ) : (
        <span class="no-photo">Sense foto</span>
      )}
      <label class="file-button sm">
        {photo ? "Canvia la foto" : "+ Foto"}
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const input = e.currentTarget;
            void pick(input.files?.[0]);
            // So that choosing the same file again counts as a change.
            input.value = "";
          }}
        />
      </label>
      {photo && (
        <>
          <button class="sm" onClick={() => void adjust()}>
            Ajusta
          </button>
          <button class="sm danger" onClick={() => void remove()}>
            Treu-la
          </button>
        </>
      )}
      {error && <span class="error">{error}</span>}
      {adjusting && (
        <PhotoDialog
          name={props.name}
          original={adjusting}
          onSave={put}
          onClose={() => setAdjusting(null)}
        />
      )}
    </div>
  );
}
