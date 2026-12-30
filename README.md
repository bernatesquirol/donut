# donut

The alphabet game, with a console for whoever is running it.

Two contestants, one clock each, and a ring of the whole alphabet apiece — the
donut. The host reads a clue, the contestant answers, and the host rules on it
with one key. Right keeps the clock running; a wrong answer or a pass stops it
and hands over. Whoever has the most letters when both clocks are spent takes
the round.

The clue is only on screen while the clock is running, so a pause is never
free thinking time: the host starts the clock and reads in one move.

There is a creator for writing the clues and a published view for sharing a
round, both around the same PixiJS scene the game runs.

```
npm install
npm run dev      # http://localhost:8080, and on the Wi-Fi for phones (scan the QR on /screen)
npm run build    # lint + tsc + vite build, exactly what CI runs
npm run preview  # serve the built site exactly as it will be deployed
```

## The surfaces

| URL        | What it is                                  | Built with             |
| ---------- | ------------------------------------------- | ---------------------- |
| `/`        | every page, and a trial of every game       | Preact                 |
| `/donut`   | the host's console, full-screen             | PixiJS                 |
| `/play`    | one contestant's screen, live               | PixiJS                 |
| `/creator` | authoring: a clue per letter, save, publish | Preact                 |
| `/view`    | one published round, from a link            | Preact + PixiJS        |
| `/admin`   | a whole show: prepare it, then run it       | Preact (+ the console) |
| `/screen`  | the big screen behind the stage             | Preact + PixiJS        |
| `/join`    | a phone in the audience                     | Preact                 |

Each is a dynamic import, so opening the game never downloads the creator.

**Trying things out.** `/` has the big screen, a phone and the controls side
by side with sample questions, one button per game. No session is needed: the
trial lives in this browser only (`?live.trial=on`), apart from the real
sessions and from Firebase. _Sessió_ swaps the sample questions for a session
prepared in the admin: a copy of it as it is at that moment, sounds included, so
nothing done there changes the real one. For the same reason the QR code on it
is the real one: a phone that scans it joins the open session, not the trial.

The console resolves its round in that order of preference:

| URL               | Plays                                                     |
| ----------------- | --------------------------------------------------------- |
| `/donut`          | the last document saved in this browser, else the demo    |
| `/?id=<docId>`    | this browser's copy if it has one, else the published one |
| `/?id=…&v=<hash>` | that exact published version, ignoring any local copy     |

So a published round is playable from a link on a machine that has never
opened the creator — the console, keyboard and all, not just the board. The
creator prints all three links once you publish.

If an `?id=` cannot be resolved either locally or from the store, `/` says so
and stops. It deliberately does not fall back to the local working copy:
quietly playing a different round looks exactly like the link working.

`/view?id=…` is the read-only board for the same published document, for
anyone who should see a round without being able to rule on it. It shows one
question — the one being read out — and says which side of the stage the
contestant who has to answer it is sitting on. Not the expected answer, and
not the other donut's question: it is a link, and anyone with the link can
open it.

## A whole show

The programme is more than the donut: four games, ad breaks, three public
wildcards per contestant and a points table, read off a script. The three routes above
it all are built around that script.

**Preparation (`/admin` → Preparació).** Paste the episode script as it is,
straight from Word or the PDF. [`src/show/parse.ts`](src/show/parse.ts)
recognises the headings — `PICALLETRES`, `ENDEVINA LA CANÇÓ` (with its
`7 segons` / `3 segon` / `1 segon` phases), `QUI HO HA DIT?`, `DONUT 1` /
`DONUT 2`, `PUBLICITAT - …` — whatever is written around
them. Pasting from Word keeps bold, which is how the script marks the right
name of each quote. Check what was understood, and fix anything in the tables.
Songs have no sound here: somebody plays them. The session saves itself to Firebase a second after the
last change, and keeps unsaved changes in the browser until it has.

The presenter's own text becomes blocks that introduce or conclude each prova.
They stay in the preparation: neither Directe nor the big screen shows them.

Every prova is shown in full and every text is a field; on the donut, click a
clue or a letter on the board itself. Those editors are drawn from a
JSON Schema per prova in [`src/show/schema.ts`](src/show/schema.ts): to give a
question a new field, add it there and to its type in `src/show/types.ts`.

Each contestant can have a photo. A popup places it in its circle, zooms it and,
if wanted, turns it black and white; _Ajusta_ opens it again. The result is kept in
`donut-live/photos/<show>`, apart from the session, and shows on the big screen;
what it was cut from is in `donut-live/photoOriginals/<show>`, for the admin only.

**Fitting the big screen (`/admin` → Pantalla).** Margins, one by one or all at
once, and the size of the texts, saved with the session. The previews are the
real `/screen` at the size of each kind of projector, for every scene of the
session. If the session is open, the real screen changes at the same time and
shows a dotted line where the margins end. _Pantalla senzilla_, on in a new session, has
only four pages: the entrance, the logo again with the two contestants, their photos and
names at the foot, from the first prova on, the donut, and the logo at the end. No points are on it, and
only a question to the public covers it. Without it, every question has its own scene.

The wildcards are only in the admin, and the definitions of Picalletres too: they are
read aloud, and neither the big screen nor the phones show them.

**The show's name** on the big screen is a picture,
`public/assets/el-donut.png`: white on transparent, for a black background.
To change it, replace the file.

**Running it (`/admin` → Directe).** The switch at the top of the admin, _Obre-la_, points
`donut-live/current` at the session, and every `/screen` and `/join` that is
connected follows — one link per role, never one per episode. It is one
document: the whole programme from the logo to the last winner, every question
with its answer, and the controls opened under the one that is on the big
screen. With _Pantalla senzilla_ no question is on it, so none opens: every one has its
`✓` `✕`, or its song and artist points, in its place, to rule in any order, and
the box at the side changes what the big screen shows. There are no arrow keys. The totals,
the donut's point per letter included, are at the foot, with the public wildcards,
which can be spent or given back by hand. In the donut, a click on any letter
asks it, or asks it again. _Mou els requadres_ lets you drag the panels; that browser
remembers where. The admin's state, the donut's round included, is saved as it
changes, so a reloaded tab carries on, with the clock stopped.

**The code.** Every run of a session has its own four-letter code, and the
public's names, answers and points are kept under it. _Reinicia la partida_
makes a new one: every phone is asked for it and starts with no name and no
points. Only one session is alive at a time: creating one (_+ Nova sessió_) or
starting one opens it and takes the code away from every other, so all their
phones and admin windows are out of them. The QR carries the code; whoever types the address is asked for it.

The same switch closes the session to the public, at any moment: the phones are
out, there is no QR and no public wildcard, and the game goes on with the
contestants' points as they were. Opening it again gives it a new code.

**The big screen** starts at the entrance: the station's logo and "El Donut" on
black, with the QR and the public's table in a strip on the right while the
session is open. After it the QR is gone for the whole show; the table comes
back while a question is put to the public.
A picture of the Wi-Fi's own QR, uploaded in the preparation, goes beside the other,
to be scanned first. Its light/dark button shows when the pointer is on its corner.

**Sounds.** Right, wrong, ten seconds left, time up and claps each have a sound,
built in until the preparation gives it a file or a YouTube link. Unticked there,
it does not sound at all. The claps are fired by hand, from _Sons_ in Directe.
Every admin page plays them, and the donut's, whoever fired them and whatever tab it
is on: those of the session it has selected, and of the one on the big screen.
Browsers keep a page silent until somebody clicks on it, and the top of the admin
says so until then. An uploaded file stays on the computer it was loaded on, and the others
play the built-in sound instead; a YouTube link sounds on all of them.

**Offline mode.** _Mode offline_, at the top of the admin, runs the show in one
browser, with no network: the admin in one tab and `/screen` in another, both of
which follow the switch by themselves. There are no phones, so the wildcards are
spent by hand. While there is a connection the admin keeps a copy of the session
in the browser, so it can be pressed after the network has gone. **Open both
tabs before that**: a page cannot be loaded without it. Songs on YouTube do not
sound either. Pressing it again saves what was done to Firebase and goes back; with
no connection it says so and stays offline. A session that somebody changed online meanwhile
is kept apart, as «… (fora de línia)». See [`src/show/offline.ts`](src/show/offline.ts).

**The show in a file.** _Descarrega-ho tot_, in the admin, downloads one HTML file
with the admin, the big screen and a copy of the session, points included. A
double click opens it in Chrome or Edge, with no internet, no server and nothing to
install, and _Pantalla gran_ opens the other tab. It is a session of its own: it is
kept in that browser, under that file, and nothing goes back to Firebase. It has no
phones, no uploaded sounds and nothing from YouTube. The build makes it empty, as
`offline.html`: see [`offlineFile.ts`](offlineFile.ts) and [`src/file`](src/file/file.ts).

**The public.** People scan the QR or type the code, then a name (it pops up on the big screen),
and wait. When a contestant spends the public wildcard — or the donut's clock is
stopped to ask the room, which spends none — the question appears on every phone: a Catalan
on-screen keyboard for spelling and the donut (the phone's own keyboard, with
its dictionary, never opens), two text boxes for a song, two buttons for a
quote. A countdown runs on every screen, for the seconds each prova gives the
public in the preparation (0 for no limit), and the answers close when it ends.
Answers are marked automatically ([`src/show/judge.ts`](src/show/judge.ts):
exact spelling for Picalletres, forgiving for the rest). In Directe a panel
floats at the foot of the window while the question lasts: one button closes the
answers and puts the counts on the big screen without saying which is right; the
contestant then answers, and marking that answer, there or in its row, reveals
the right one and gives the public its points; the last button takes it off the
screen. Any group of identical answers can be flipped there too.

Which proves can ask the public is set next to their seconds, at the top of the
preparation: all of them but the donut, until somebody ticks it.

**What the screens can read.** The big screen and the phones read a `Stage`
([`src/show/stage.ts`](src/show/stage.ts)) the admin publishes, not the
session, and a stage never carries an answer before it is revealed — the same
rule as the donut's `LiveMatch`. The database rules for `donut-shows` and
`donut-live` are open, by choice; the session itself is readable by anyone who
goes looking.

**The donut's rule.** The script says _en cas d'errar, seguiu jugant_: a wrong
answer costs the letter, not the turn. That is the default for a show (a strike
limit nobody reaches); a checkbox in the preparation restores the classic rule.

## The keys

Everything the host does mid-round is a key, because the clock is running
while they do it. Press `H` in the game for this list on screen.

| Key               | What it does                                         |
| ----------------- | ---------------------------------------------------- |
| `C` `←` `ENTER`   | right — scores, and the clock keeps running          |
| `X` `→` `BACKSP.` | wrong — in a show the turn goes on; see below        |
| `SPACE`           | canvidemot — hands over, the letter comes back later |
| `P`               | start or pause the clock                             |
| `TAB`             | change contestant, pausing the clock                 |
| `↓` `↑`           | next or previous letter, without ruling this one     |
| `Z`               | undo — including a hand-over or a clock that ran out |
| `O`               | reopen this letter, as if it had never been asked    |
| `1` `2`           | add / take 10s on the left contestant's clock        |
| `9` `0`           | take / add 10s on the right contestant's clock       |
| `A`               | show or hide the answer                              |
| `M`               | mute or unmute the cues                              |
| `R`               | restart the round — asks first                       |

Directe has the same keys, but for the arrows, plus `K` to ask the public. They
are the donut's while it is on the big screen. Without _Pantalla senzilla_, in the other proves `C` and
`X` rule the answer and `SPACE` goes on to the next question. The panel
_Tecles_ lists the ones that work at each moment.

`Z` covers everything, so a mis-key under time pressure is always
recoverable — including the clock hitting zero, which is snapshotted like any
other action.

Everything except `R`. Restarting empties the undo history along with the
round, so it is the one key with nothing left to take it back, and the one
key that asks: it stops the clock and puts up a card. `S` (or `Y`) or a tap on the
`RESTART` button goes through; `N`, Escape, a tap anywhere else, and every
other key mean no. Deliberately not Enter — Enter is `markCorrect`, the key a
host presses more than all the others put together, and a dialog that took it
as yes would throw the round away the first time someone mis-keyed `R` and
carried on ruling.

Both clocks can be set by hand, whoever has the table: the two keys at the
left-hand end of the number row belong to the contestant on the left of the
stage, the two at the right-hand end to the one on the right, and the outer
key of each pair adds. Either seat, because the usual reason to reach for
this is that the studio interrupted the contestant who is _not_ playing yet,
and making the host wait for the table to come round to fix it is no use. A
clock that had run out brings its contestant back into the round. The step is
`game.timeStep`, 10 seconds by default — `?game.timeStep=30` for a longer
one, and the key card rewords itself to match. A finished round does not
reopen: `Z` takes back whatever ended it first.

One mistake costs the turn — `game.strikes`, which defaults to 1. Raise it for
a gentler round: `?game.strikes=2` gives each contestant two mistakes before
the table passes, the status line turns red and reads `STRIKE 1 OF 2` while one
is outstanding, and the key card rewords itself to match. Strikes are counted
per turn rather than per round, so they clear whenever a contestant loses the
table — which means a pass wipes one.

The stage is a column per contestant: their donut, and under it the questions
that are theirs. Three questions on the console at once, because three is how
many could be the next one the host reads out — a right answer keeps the clock
and moves this contestant on a letter, and anything else hands the table over.

```
        PLAYER 1                      PLAYER 2
        ( donut )                     ( donut )

   CURRENT · PLAYER 1             NEXT · PLAYER 2
   what is being asked            what they are sitting on

   NEXT · PLAYER 1
   where a right answer goes
```

A row of panels across the foot answers "what am I asking" and leaves "whose
is it" to a label. Putting each question under the ring it belongs to answers
both without reading anything: the contestant with the table has two panels
in their column, the other has one, and the columns swap shape the moment the
table does. Exactly one panel says `CURRENT` and it is the one ringed in
accent; everything else is that contestant's `NEXT`.

Panels are the same height whichever column they are in and the stacks are
top-aligned, so the two questions actually on the table sit on one line with
the read-ahead hanging below its own — rather than inflating a question
nobody has been asked yet to twice the size of the one being read out.

Each clue is set at the largest size it actually fits at — measured, not
guessed from a ratio — in whatever is left of the panel once the heading, the
wording and the answer have taken their rooms, so a short clue is big and a
long one shrinks instead of running out of its box. `game.roscoSize` scales
the rings if you want more or less room for the clues.

Two cases cannot be columns, and both fall back to one row across the foot
with the donuts sharing the middle: a round-wide notice like `RES PER PREGUNTAR`,
which belongs to no donut, and a stage narrow enough that a column would be
thinner than a readable panel. In the narrow case the panels are given up in
order, the read-ahead first and then the opponent's; the question in play is
never dropped, and its panel names the side of the stage to look at since it
is no longer sitting under it.

Contestants' screens and `/view` are unaffected — both get the question in
play and nothing else, drawn as the single panel under the donut of whoever
has to answer it. The wire could not carry more if it wanted to: it has room
for the letter on the table and no field for an answer.

Stopping the clock hides the clue on the contestants' screens and on `/view`
— `game.hideCluePaused`, on by default — so a pause is not free thinking
time. The letter stays on show, because the donut is already pointing at it;
it is the clue that goes. `?game.hideCluePaused=off` leaves it up. A session run
from the admin never sends the clue at all: the big screen only says
"Comença per A" or "Conté la A", and the clue is read aloud.

The console is exempt. Stopping the clock is what a host does in order to
adjudicate a disputed answer, or to take a breath before reading the next one
out, and neither works off a blank panel — so the host keeps the clue and the
answer whether the clock is running or not.

The cues (right, wrong, pass, hand-over, the last few seconds ticking down,
time up, round over) are synthesised with an oscillator in
[`src/game/audio.ts`](src/game/audio.ts) rather than loaded, so there are no
audio files to lose and nothing to wait for. Browsers will not start an
`AudioContext` without a gesture, which is what the card on the way in is for.

## Live screens

The host console publishes the state of a round in progress to Firebase
Realtime Database, and each contestant opens their own screen:

```
/play?id=<docId>&k=<liveKey>&seat=<name>
```

Their donut large, the opponent's small beside it, both clocks, and the clue
while the clock runs. The creator prints the link for each contestant — the
seat is their _name_, so the link is readable, which also means renaming a
contestant breaks the link you already sent them.

Three things about the design are worth knowing before changing any of it.

**No answer ever reaches the wire.** `MatchState` holds every clue and every
answer, so publishing it would put the whole round in a database the
contestants' own screens read. What goes out is a `LiveMatch`
([`src/live/types.ts`](src/live/types.ts)): letters, rulings, scores, and the
current clue. There is no field for an answer, so no later change can start
sending one by accident. The scene renders a `MatchView`
([`src/game/view.ts`](src/game/view.ts)) rather than the state, which is what
makes that boundary structural instead of a rule someone has to remember.

**The clock is an anchor, not a reading.** A reading is stale the moment it is
sent, and a screen given one would show a frozen clock between rulings — the
host only writes when something happens. So the payload carries _when the run
started_, in server time via `/.info/serverTimeOffset`, and every screen runs
the same countdown off its own frame loop. A contestant's laptop being two
minutes out does not make their clock two minutes wrong.

**The room name needs the document's `liveKey`.** The document id is not a
secret — it is in every published share link and in the S3 catalogue — so with
open rules it alone would let anyone who had seen a link write into a live
round. The key is the unguessable half; regenerate it in the creator to shut
out links you have handed out.

### Setting it up

Locally: copy the web config from Firebase console → Project settings → Your
apps into `.env.local` (see [`.env.example`](.env.example)). That file is
gitignored.

In production the same five names are **Actions repository variables** —
Settings → Secrets and variables → Actions → Variables:

```
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_DATABASE_URL
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_APP_ID
```

Variables and not secrets, for the same reason as `VITE_PRESIGN_ENDPOINT`:
Vite inlines them into the bundle, so they are public the moment the site is
deployed. Calling them secrets would hide them from the build log and nowhere
else. A web config identifies a project; it authorises nothing.

Then deploy the rules, which is the part that actually protects anything:

```
npx firebase deploy --only database --project <projectId>
```

[`database.rules.json`](database.rules.json) is what this expects — the rooms
subtree is world-readable and world-writable, everything else is closed. That
is the deliberate trade the `liveKey` pays for: no auth step, nothing to sign
in to, and a round is only reachable by someone holding a link.

Be clear-eyed about what that leaves open. The config is in the public bundle,
so anyone can write to `donut-rooms/<anything>` — they cannot find or corrupt
a _specific_ round without its `liveKey`, but they can fill the database with
junk. For a scheduled recording that is fine. If the site is public and busy,
the fix is anonymous auth plus a rule that only a room's creator may write to
it, and App Check to keep other people's builds out.

**Leave the config unset and the live screens still work** — over a
same-browser transport that uses `storage` events, so both screens work on one
machine. Which is also how the whole flow is tested: two tabs, no project.
The host's status bar says `LIVE` or `LIVE · LOCAL` so it is never a mystery
which one you have.

## The one idea

A **document** describes the round; the **scene** renders it; a **match**
decides what any of it means.

```
src/doc/types.ts     GameDoc — two boards, a clue and an answer per letter
src/game/match.ts    the rules and the clocks, with no pixi in the file
src/game/Scene.ts    draws a GameDoc plus a MatchState, one frame at a time
src/game/controls.ts the key table, which is also the on-screen guide
```

The scene is a renderer and nothing else:

```ts
scene.setDoc(doc); // content in
scene.setState(state); // the live match, on every change
scene.resize(w, h); // the host owns the size; the scene never reads the window
scene.update(deltaMS); // one tick
scene.onTap = (hit) => {}; // a letter was clicked, in document terms
```

`createGame()` builds the match as well as the scene, so every surface obeys
the rules — the creator's preview really does put the first playable letter on
the table and read the authored time limit. Only `/` binds a keyboard to it,
which is why the preview is live but silent and still.

Two consequences worth knowing:

- **The clock is read, not accumulated.** Pixi's ticker clamps `deltaMS` to
  100ms, so integrating per-frame deltas makes the clock run slow on a machine
  dropping frames or in a throttled tab. `Match` anchors to `performance.now()`
  instead; 150 seconds is 150 seconds. The clock is injectable
  (`MatchOptions.now`) so the rules can be tested without waiting.
- **A letter with no clue is not in play.** The game steps over it and the
  donut draws it faintly, so a half-authored board is playable rather than
  broken. That is also what makes the creator's preview useful from the first
  clue you type.
- **The creator's preview is the host's redaction.** Its clock never starts,
  which used to mean blanking the one thing being authored; the host is now
  exempt from that rule for its own reasons, and the preview gets it free.

## Authoring

`/creator` is the real game on top and a clue per letter underneath. Clicking a
letter on the donut selects its row; typing a clue puts that letter into play
in the preview immediately.

A round is 26 clues and 26 answers, twice, and nobody types that into a form.
So **Paste a list** takes whatever shape the round was written in and reads it
into the board — a document, a chat message, a column out of a spreadsheet:

```
A - terme que els xavals fan servir per dir el cool que és algú (aura)
B. el millor i el pitjor servei de Barcelona alhora (bicing)

A<TAB>clue<TAB>answer          straight out of Excel
clue<TAB>answer                letters taken from the order instead
```

A letter in front is used when there is one, an answer in brackets or in a
column of its own is picked up, and a line that neither announces a letter nor
carries an answer is read as the line above wrapping. `Contains` is inferred
when the answer holds the letter somewhere other than the front. The card
shows what it understood before anything is written, and you can also paste
straight into the table — a list dropped on a row fills downwards from it.
[`src/doc/paste.ts`](src/doc/paste.ts) has the rules and nothing else; the
card is [`PasteList.tsx`](src/creator/PasteList.tsx).

Each contestant gets their own board. They are separate on purpose: the two
take turns on the same clock, so sharing clues would mean the second one had
already heard the answers. `Contains` is for letters no useful word begins
with — the host reads "contains X" instead of "starts with X".

Saving is local and automatic. Publishing writes an immutable version to a
bucket and moves a catalogue pointer — the only thing anyone else can see —
and then shows the three links above. Editing afterwards does not change what
those links serve until you publish again, which is what makes the pinned
`&v=` one safe to send ahead of a recording.

## What's in the box

```
src/
  main.ts            route table
  router.ts          path router, root-relative or under a subpath
  config.ts          every tunable, overridable from the query string
  theme.ts           palette + metrics for the pixi side
  screens.css        the same palette for the DOM screens
  doc/
    types.ts         GameDoc, parseDoc, newDoc, starterDoc
    paste.ts         a pasted list -> rows -> a board
    storage.ts       the local working copy (localStorage)
    remote.ts        publishing: catalogue + per-document version history
  game/
    match.ts         the rules and the clocks
    view.ts          MatchView — what a screen draws, and may know
    controls.ts      the key table
    audio.ts         the cues, synthesised
    Rosco.ts         one contestant's donut
    QuestionPanel.ts one question on the table, active or waiting
    Scene.ts         the playing surface
    game.ts          createGame(host) — pixi + a match, sized to any element
    board.ts         createBoard(host) — the same scene with no rules behind it
    mount.ts         route `/`: full-screen, keyboard, sound
  live/
    types.ts         LiveMatch (the wire format) + LiveTransport
    project.ts       MatchView <-> LiveMatch
    session.ts       HostSession (publishes) + ClientSession (follows)
    localTransport.ts  a same-browser stand-in, for one-machine rehearsal
  player/            route `/play`
  creator/           Preact authoring UI
  viewer/            route `/view`
  ui/                hand-written pixi widgets
  persistence/       generic versioned snapshot storage
    firebase/        Realtime Database, as a LiveTransport
```

**`src/config.ts`** — any leaf is overridable from the URL by dotted path, so
you can tune a build you already deployed:

```
/donut?game.timeLimit=30&game.strikes=2&game.showAnswer=off&game.volume=0
```

`theme` says whether each site starts light or dark: the big screen
(on black), the public's phones (`join`) and the admin dark, everything else light. Every site has a sun or moon button
to switch, and that browser remembers it; `?theme.join=light` in a link beats
both.

`game.timeLimit` overrides the document, which is how you run a short round
without re-authoring one. Unknown keys warn and fall back to the default.

**`src/ui/`** — `KeyGuide` (the card on the way in, and the `H` overlay) plus
`IconButton`, `Toggle`, `Stepper`, `Selector` and `ScrollView`, which nothing
uses yet. Hand-rolling pixi widgets is tedious enough that they are worth
keeping around; delete the ones you don't reach for.

**`src/persistence/`** — content-addressed snapshots with a version index,
behind a `StorageAdapter`. Ships with `LocalStorageAdapter`, `S3Adapter`
(presigned URLs) and `CompositeAdapter` (local cache + authoritative remote).
Documents are immutable and named by hash, so a `?v=<hash>` link keeps
resolving forever.

## Storage and publishing

Publishing needs a presign endpoint: a small server that answers
`GET <endpoint>?op=get|put|delete&key=…` with `{ "url": "<presigned-url>" }`,
authorises the caller itself, and rejects keys outside your prefix. Nothing
secret reaches the client. Set `VITE_PRESIGN_ENDPOINT` (see `.env.example`),
or leave it unset and publishing stays in localStorage — every screen still
works, it just tells you nothing is shared.

Two things that will bite you:

- **CORS.** Presigned URLs work from `curl` and fail in the browser unless the
  bucket returns `Access-Control-Allow-Origin`. `src/doc/remote.ts` names this
  in the error message, because the symptom is a bare "Failed to fetch".
- **Secure contexts.** Hashing uses `crypto.subtle`, which does not exist on a
  plain-HTTP LAN address. Use `localhost` or https.

## Deploying

Push to `main`. `.github/workflows/deploy.yml` runs `npm run build` (lint and
tsc included, so a broken commit fails there) and publishes `dist/` to Pages.

Two bits of setup: enable Pages with **GitHub Actions** as the source in
Settings → Pages, and — only if you are publishing to a bucket — add
`VITE_PRESIGN_ENDPOINT` as an Actions repository _variable_. It is a variable
and not a secret on purpose: Vite inlines it into the bundle, so calling it a
secret would only hide it from the build log.

Pages serves no history fallback, so `vite.config.ts` copies `index.html` to
`404.html` and lets the router resolve the path.

The site is built for the **root**, so the links you hand out are the short
ones: `example.com/creator`, `example.com/play?seat=Ana`. That is what a
custom domain, a `<user>.github.io` repo and any ordinary static host serve.
A GitHub Pages _project_ page is the exception — it is served from
`<user>.github.io/<repo>/` whether you like it or not, and assets that do not
know that prefix all 404. For that one case set a `BASE_PATH` repository
variable to `/<repo>/`; the workflow passes it to the build and
[`src/router.ts`](src/router.ts) prefixes and strips it. Leave it unset
otherwise.
