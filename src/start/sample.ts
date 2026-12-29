import { starterDoc } from "../doc/types";
import { defaultSettings, type GameKind, type Show } from "../show/types";

export const TRIAL_ID = "trial";

/** For the final count and the winner, which are nothing without points. */
export const SAMPLE_POINTS: Record<GameKind, [number, number]> = {
  spelling: [2, 1],
  song: [3, 4],
  quote: [1, 1],
  donut: [19, 16],
};

/** The public in a tie, by id, for when nobody has scored in the trial. */
export const SAMPLE_PUBLIC: Record<string, string> = {
  sample_ona: "Ona",
  sample_pol: "Pol",
};

/** Every game, with a few questions each, to try things with. */
export function sampleShow(): Show {
  const now = new Date().toISOString();
  const players: Show["players"] = ["Maria", "Joan"];
  const doc = starterDoc();
  return {
    id: TRIAL_ID,
    title: "El Donut · Prova",
    createdAt: now,
    updatedAt: now,
    players,
    // The whole screen: the trial is for seeing what every game has.
    settings: { ...defaultSettings(), lightScreen: false },
    order: [
      {
        type: "spelling",
        id: "spelling",
        title: "Picalletres",
        points: 1,
        items: [
          {
            id: "w1",
            word: "esbarzer",
            definition: "Planta amb punxes que fa mores.",
            seat: 0,
          },
          {
            id: "w2",
            word: "col·legi",
            definition: "Lloc on van els nens a aprendre.",
            seat: 1,
          },
          {
            id: "w3",
            word: "excursió",
            definition: "Sortida d'un dia, sovint a la muntanya.",
            seat: 0,
          },
          {
            id: "w4",
            word: "ganivet",
            definition: "Eina de tallar que es posa a taula.",
            seat: 1,
          },
        ],
      },
      {
        type: "song",
        id: "song",
        title: "Endevina la cançó",
        points: 1,
        artistPoints: 1,
        items: [
          {
            id: "s1",
            title: "Californication",
            artist: "Red Hot Chili Peppers",
            year: "1999",
            blurb: "",
            seconds: 7,
            link: "https://www.youtube.com/watch?v=YlUKcNNmywk",
          },
          {
            id: "s2",
            title: "Yellow",
            artist: "Coldplay",
            year: "2000",
            blurb: "",
            seconds: 7,
            link: "https://www.youtube.com/watch?v=yKNxeF4KMsY",
          },
          {
            id: "s3",
            title: "Hips Don't Lie",
            artist: "Shakira",
            artistAlso: "Wyclef Jean",
            year: "2006",
            blurb: "",
            seconds: 3,
            link: "https://www.youtube.com/watch?v=DUT5rEU6pqM",
          },
        ],
      },
      {
        type: "quote",
        id: "quote",
        title: "Qui ho ha dit?",
        points: 1,
        items: [
          {
            id: "q1",
            quote: "Ser o no ser, aquesta és la qüestió.",
            options: [
              { label: "Hamlet", note: "William Shakespeare" },
              { label: "Don Quixot", note: "Miguel de Cervantes" },
            ],
            correct: 0,
            seat: 0,
          },
          {
            id: "q2",
            quote: "Penso, per tant existeixo.",
            options: [
              { label: "Plató", note: "" },
              { label: "René Descartes", note: "Discurs del mètode" },
            ],
            correct: 1,
            seat: 1,
          },
        ],
      },
      {
        type: "donut",
        id: "donut",
        title: "El Donut",
        points: 1,
        doc: {
          ...doc,
          boards: doc.boards.map((b, i) => ({ ...b, player: players[i] })),
        },
      },
    ],
  };
}
