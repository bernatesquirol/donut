import { useState } from "preact/hooks";
import type { Db } from "../show/db";
import { readPicture, savePhoto, WIFI } from "../show/photos";

/** The picture of the QR that connects to the Wi-Fi, for the entrance. */
export function WifiField(props: { db: Db; showId: string; picture: string }) {
  const { db, showId, picture } = props;
  const [error, setError] = useState("");

  async function put(value: string): Promise<void> {
    try {
      await savePhoto(db, showId, WIFI, value, null);
    } catch (err) {
      console.warn("[admin] wifi QR not saved", err);
      setError("No s'ha pogut desar el QR. Torna-ho a provar.");
    }
  }

  async function pick(file: File | undefined): Promise<void> {
    if (!file) return;
    setError("");
    let small: string;
    try {
      small = await readPicture(file);
    } catch {
      setError("No puc obrir aquesta imatge. Prova-ho amb un JPG o un PNG.");
      return;
    }
    await put(small);
  }

  return (
    <div class="field wifi">
      <span>
        QR del wifi (opcional): surt a l'entrada, al costat de l'altre
      </span>
      <div class="row wifi-field">
        {picture && <img src={picture} alt="QR del wifi" />}
        <label class="file-button sm">
          {picture ? "Canvia el QR" : "+ QR del wifi"}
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
        {picture && (
          <button
            class="sm danger"
            onClick={() => {
              setError("");
              void put("");
            }}
          >
            Treu-lo
          </button>
        )}
        {error && <span class="error">{error}</span>}
      </div>
    </div>
  );
}
