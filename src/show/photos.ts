import { useEffect, useState } from "preact/hooks";
import { paths, type Db } from "./db";

/**
 * The contestants' photos, as data URLs, by seat; "" for none.
 *
 * Kept apart from the show: they are the only heavy thing in it, and the show
 * is written again at every edit and the stage at every key.
 */
export type Photos = [string, string];

type Stored = { s0?: string; s1?: string };

/** Pixels each side. Enough for the winner's, small enough for the database. */
const SIZE = 480;

export function usePhotos(db: Db, showId: string): Photos {
  const [photos, setPhotos] = useState<Photos>(["", ""]);
  useEffect(() => {
    setPhotos(["", ""]);
    if (!showId) return;
    return db.on<Stored>(paths.photos(showId), (v) =>
      setPhotos([v?.s0 ?? "", v?.s1 ?? ""]),
    );
  }, [db, showId]);
  return photos;
}

export function savePhoto(
  db: Db,
  showId: string,
  seat: number,
  photo: string,
): Promise<void> {
  return db.update(paths.photos(showId), { [`s${seat}`]: photo || null });
}

export async function copyPhotos(
  from: Db,
  fromId: string,
  to: Db,
  toId: string,
): Promise<void> {
  await to.set(paths.photos(toId), await from.get(paths.photos(fromId)));
}

/** The middle square of a picture, made small. Throws if it is not one. */
export async function readPhoto(file: Blob): Promise<string> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(SIZE, side);
  const ctx = canvas.getContext("2d")!;
  // A JPEG has no transparency, and would turn it black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    image,
    (image.width - side) / 2,
    // Faces are nearer the top than the middle of a tall picture.
    (image.height - side) / 4,
    side,
    side,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  image.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
