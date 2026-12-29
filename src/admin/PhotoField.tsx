import { useState } from "preact/hooks";
import type { Db } from "../show/db";
import { readPhoto, savePhoto } from "../show/photos";

/** A contestant's photo. It is saved, and on the screens, as soon as chosen. */
export function PhotoField(props: {
  db: Db;
  showId: string;
  seat: number;
  name: string;
  photo: string;
}) {
  const { db, showId, seat, photo } = props;
  const [error, setError] = useState("");

  async function pick(file: File | undefined): Promise<void> {
    if (!file) return;
    setError("");
    let small: string;
    try {
      small = await readPhoto(file);
    } catch {
      setError("No puc obrir aquesta imatge. Prova-ho amb un JPG o un PNG.");
      return;
    }
    await put(small);
  }

  async function put(value: string): Promise<void> {
    try {
      await savePhoto(db, showId, seat, value);
    } catch (err) {
      console.warn("[admin] photo not saved", err);
      setError("No s'ha pogut desar la foto. Torna-ho a provar.");
    }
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
        <button class="sm danger" onClick={() => void put("")}>
          Treu-la
        </button>
      )}
      {error && <span class="error">{error}</span>}
    </div>
  );
}
