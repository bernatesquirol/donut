import { useEffect, useState } from "preact/hooks";
import { paths, type Db } from "./db";

/**
 * The contestants' photos, as data URLs, by seat; "" for none.
 *
 * Kept apart from the show: they are the only heavy thing in it, and the show
 * is written again at every edit and the stage at every key.
 *
 * The third is the QR of the Wi-Fi, for the entrance: see WIFI.
 */
export type Photos = [string, string, string];

/** Where the Wi-Fi's QR is among the photos. */
export const WIFI = 2;

type Stored = { s0?: string; s1?: string; s2?: string };

/** Pixels each side. Enough for the winner's, small enough for the database. */
export const PHOTO_SIZE = 480;

/** Of the original, on its longest side: room to zoom in. */
const ORIGINAL_SIZE = 1200;

export const MAX_ZOOM = 4;

/**
 * The picture a photo was cut from and how, to adjust it again. Apart from
 * the photos, so that the screens do not download it.
 */
export interface Original {
  image: string;
  /** The centre of the cut, as a share of the width and of the height. */
  x: number;
  y: number;
  /** 1: the largest square that fits. */
  zoom: number;
  /** Black and white. */
  bw: boolean;
}

export function usePhotos(db: Db, showId: string): Photos {
  const [photos, setPhotos] = useState<Photos>(["", "", ""]);
  useEffect(() => {
    setPhotos(["", "", ""]);
    if (!showId) return;
    return db.on<Stored>(paths.photos(showId), (v) =>
      setPhotos([v?.s0 ?? "", v?.s1 ?? "", v?.s2 ?? ""]),
    );
  }, [db, showId]);
  return photos;
}

/** With no photo, both are taken away. */
export function savePhoto(
  db: Db,
  showId: string,
  seat: number,
  photo: string,
  original: Original | null,
): Promise<void> {
  return db.update("", {
    [`${paths.photos(showId)}/s${seat}`]: photo || null,
    [`${paths.originals(showId)}/s${seat}`]: original,
  });
}

/** What to adjust: the original or, for a photo from before, itself. */
export async function originalOf(
  db: Db,
  showId: string,
  seat: number,
  photo: string,
): Promise<Original> {
  const kept = await db.get<Original>(`${paths.originals(showId)}/s${seat}`);
  return kept ?? { image: photo, x: 0.5, y: 0.5, zoom: 1, bw: false };
}

export async function copyPhotos(
  from: Db,
  fromId: string,
  to: Db,
  toId: string,
): Promise<void> {
  await to.set(paths.photos(toId), await from.get(paths.photos(fromId)));
}

/** The whole of a picture, made smaller. Throws if it is not one. */
async function shrink(file: Blob, longest: number) {
  const image = await createImageBitmap(file);
  const { width, height } = image;
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d")!;
  // A JPEG has no transparency, and would turn it black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return { canvas, width, height };
}

/** As it is, and sharp: for a QR. */
export async function readPicture(file: Blob): Promise<string> {
  return (await shrink(file, 700)).canvas.toDataURL("image/png");
}

/** A contestant's picture, ready to be adjusted. */
export async function readOriginal(file: Blob): Promise<Original> {
  const { canvas, width, height } = await shrink(file, ORIGINAL_SIZE);
  const side = Math.min(width, height);
  return {
    image: canvas.toDataURL("image/jpeg", 0.85),
    x: 0.5,
    // Faces are nearer the top than the middle of a tall picture.
    y: ((height - side) / 4 + side / 2) / height,
    zoom: 1,
    bw: false,
  };
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** The same cut, kept inside the picture. */
export function settled(
  image: { width: number; height: number },
  cut: Original,
): Original {
  const zoom = Math.max(1, Math.min(MAX_ZOOM, cut.zoom));
  const side = Math.min(image.width, image.height) / zoom;
  const inside = (centre: number, length: number) => {
    const half = side / 2 / length;
    return Math.max(half, Math.min(1 - half, centre));
  };
  return {
    ...cut,
    zoom,
    x: inside(cut.x, image.width),
    y: inside(cut.y, image.height),
  };
}

/** Draw the photo that comes out of a cut. */
export function cropPhoto(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  cut: Original,
): void {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const side = Math.min(image.width, image.height) / cut.zoom;
  ctx.drawImage(
    image,
    cut.x * image.width - side / 2,
    cut.y * image.height - side / 2,
    side,
    side,
    0,
    0,
    width,
    height,
  );
  if (!cut.bw) return;
  // Not ctx.filter: Safari has gone without it for years.
  const pixels = ctx.getImageData(0, 0, width, height);
  const { data } = pixels;
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    data[i] = data[i + 1] = data[i + 2] = grey;
  }
  ctx.putImageData(pixels, 0, 0);
}
