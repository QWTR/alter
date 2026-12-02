# ALTTER Studio — 3D world reference (read this before writing a World scene)

Everything is imported from `'alter-kit'`. Units: 1 = one metre, y is up, the ground is y = 0.
Things face **+z** (towards the usual camera); `face={deg}` turns them (90 = towards +x, -90 = towards -x).

## The camera — say what to show, not where to stand
`<World shot={{ on: [0, 1.2, 0], width: 3 }}>` — `on` = the point in the MIDDLE of the picture, `width` = how many metres fit
ACROSS the picture there. The camera finds its own place, in every format. A 9:16 reel is narrow: it shows `width` metres
across and 1.8 × that from top to bottom.
- one person, whole body: `on: [x, 1.0, z], width: 1.6` · face close-up: `on: [x, 1.65, z], width: 0.8`
- two people talking: `on` = the point between them at y 1.2, `width` = their distance + 1.6 · a whole room: `width: 6`
- `from`: the side the camera stands on — 0 front (default), 90 right, -90 left, 180 behind · `up`: 0 eye level, 12 (default), 60 high above
- it MOVES with keyframes (always move it a little): `shot={[{ t: 0, on: [0, 1.2, 0], width: 4, from: 15 }, { t: 3, on: [0, 1.3, 0], width: 3, from: 0 }]}`
Everything you want seen must be inside `width`: things at x = -1.5 and x = 1.5 need `width` ≥ 4.
(By hand instead: `cam={{ pos, look }}` or keyframes `[{ t, pos, look, fov? }]`; a chase cam: `follow={{ path, offset, look }}`.)

## The look — one word draws the whole film differently
`export const meta = { …, look: 'toon' }` (or one shot: `<World look="toon">`). The scene file stays the same.
| look | what it is | use it for |
|---|---|---|
| `cartoon` | **drawn people**: hand-drawn 2D doodle figures (white round heads, stick legs) standing in a film-lit 3D world | "kreskówka", "rysunkowa", stories, comedy — the viral drawn-people reels |
| `comic` | drawn people in colour + ink outlines on the whole world | "komiks", loud comedy |
| `paper` | drawn people as paper cut-outs with a white sticker edge, flat world | "wycinanka", kids, simple explainers |
| `sketch` | drawn people, everything black and white | "szkic", serious or ironic stories |
| `standard` | clean, bright, simple light (default, fastest) | everyday stories |
| `detailed` | film light: soft contact shadows, reflections, glow, a dark frame | "detailed", "cinematic", product / tech reels |
| `clay` | soft matte toy world, warm and deep | blocky mascots, cosy explainers |
| `toon` | 3D toy figures with flat shading and ink outlines | "toon 3D" |
| `simple` | flat colours, no shadows — silly on purpose | "simple", "dumb", meme reels |
| `pixel` | chunky retro pixels | retro / game jokes |
| `noir` | black and white, hard contrast | drama, detective parody |
In the four drawn looks you still write `<Person …>` and `<Crowd>` exactly as always (same props, poses, moods, paths, throws): they
are drawn in 2D by themselves, always turned to the camera, with real shadows. Every `<Animal>` is drawn in 2D too. Vehicles and things stay 3D.
Extra for people in every look: `scarf="#f2c230"`. Drawn people read best with strong plain colours and a hat or scarf each.
If the user named a look, use it. If not, show the ready picture `looks/sheet-pl.jpg` (or `sheet-en.jpg`) from the kit folder and ask.
Compare without editing the file: `--at 2 --format jpg --draft --look toon`.
**Mood light** (dark tech reels): `sky="dark"` + lamps: `<Light pos={[-2.5, 3.5, 3]} to={[0, 0.6, 0]} color="#ffd2b0" power={2} shadow />`
(a spotlight aimed at `to`) and `<Light pos={[2.5, 2, -2]} color="#ff5a3c" power={1.2} />` (a coloured glow from behind). 1–3 lamps.

Every model takes: `pos={[x, y, z]}` · `face={degrees}` · `scale` · `at={seconds}` (pops in) ·
`path={[[t, x, z], [t, x, z]]}` (moves along the ground; it turns to where it goes; people and animals walk, wheels turn).

A wrong `kind` never crashes: the renderer prints `WARN …` and uses a default. **Read every WARN line and fix it.**
If you import a name that does not exist, the renderer stops with `NOT IN THE KIT: …`.

**The scene check — run it after writing or changing a film:** `node render.mjs videos/<name>.tsx --check`
It plays the whole film small and fast, prints every problem as a `WARN` line, then `CHECK OK` or `CHECK n problems`, and
`SHEET <image>`: frames from start to end with their time — open that ONE image to see the whole film.
- `WARN COLLISION` — something goes into something: a person through a wall, two people in one spot, a car through a person.
- `WARN GROUND` — something is under the ground or hangs in the air with nothing under it.
- `WARN PATH` — a path is impossible: far too fast, time going backwards, a vehicle turning back on the spot.
- `WARN CAMERA` — the camera is inside a thing, behind a wall, or films nobody.
- `WARN FRAME` — a Panel, big text or a standing character is cut off by the edge of the picture. Everything must be whole on screen.
**Every WARN is a bug in the scene. Fix it** (the line says what, where and how) **and run `--check` again until it says CHECK OK.**
People need ≈ 0.6 m between them. Give characters a `name="Ola"` so the warning says who it is. Walls you build yourself:
`<Part solid="wall" … />` so they are checked too.

**How things move (so nothing looks wrong):** a `path` is `[[t, x, z], …]` with times that grow. The thing always points
where it goes and turns smoothly through corners — never set `face` on something that has a `path`. Real speeds: a walk
1.4 m/s (3 s for 4 m), a run 5 m/s, a car in town 14 m/s (a 3 s shot = about 40 m of road). A vehicle that must come back
needs a curve of 2–3 points, or a stop. To keep a car still in a shot give it `pos`, not a path.

## Rule 1 — the world must match the story
Use only what the script needs. A reel about coffee has a café, cups and people — **no cars**. Vehicles appear only
when the story is about one or the user asked. Never add a road, a car or a speedometer "for decoration".

## Rule 2 — nothing wrong on a model
- A normal car is `<Car kind="sedan|hatch|suv|sport|van|pickup" />`. It has **no** police lights and no siren, ever.
- Police = `<Car kind="police" />`, ambulance = `kind="ambulance"`, fire brigade = `kind="firetruck"`. Only these flash.
- Give each character and object its own look once (a `const`) and reuse it in every shot — same colours, hair, outfit, plate.
- Do not put a hat, a prop or an effect on something unless the script says so.

## Rule 3 — no model for it? Build it.
Never swap in "something similar" (a box for a washing machine, a car for a tractor). Build the thing from Parts:

```tsx
import { Model, Part } from 'alter-kit';
// built standing on y = 0, centred on x/z, front towards +z; sizes in metres
const WashingMachine = (p: any) => (
  <Model shadow={0.5} {...p}>
    <Part shape="round" size={[0.7, 0.9, 0.65]} pos={[0, 0.45, 0]} color="#f2f4f6" shine={0.6} />
    <Part shape="disc" size={[0.46, 0.05, 0.46]} pos={[0, 0.42, 0.33]} rot={[90, 0, 0]} color="#c9ccd1" metal={0.6} />
    <Part shape="disc" size={[0.36, 0.06, 0.36]} pos={[0, 0.42, 0.335]} rot={[90, 0, 0]} color="#27384d" shine={0.9} />
    <Part shape="box" size={[0.6, 0.1, 0.02]} pos={[0, 0.8, 0.33]} color="#d8dbe0" />
    <Part shape="ball" size={0.06} pos={[0.2, 0.8, 0.345]} color="#2d6bff" glow={1.5} />
  </Model>
);
// then: <WashingMachine pos={[1, 0, -2]} />
```
- `Part`: `shape` box | round (soft box) | ball | cyl | disc | cone | capsule | torus | dome | wedge (ramp) | prism (roof) ·
  `size` [w, h, d] or one number · `pos` · `rot` [x, y, z] **degrees** · `color` · `glow` 0–3 (lamps, screens) ·
  `opacity` · `shine` 0–1 · `metal` 0–1. cyl/disc/cone/capsule stand along y; lay them down with `rot={[90,0,0]}` or `[0,0,90]`.
- `Model`: `pos|path, face, scale, at` + `spin` (deg/s) · `bob` · `hop` · `sway` · `tilt` · `pulse` · `shadow` (radius).
- Use 8–25 parts: the main body, then the 3–6 details that make it recognisable (handles, buttons, wheels, a face, a label).
- After building, render one frame (`--at 0.5 --format jpg --draft`) and LOOK: is it recognisable, standing on the ground, the right size next to a person (1.9 m)?

## World
`<World sky shot|cam|follow look fov shake tint fog>` — `sky`: day | morning | sunset | dusk | night | overcast | snow | studio | indoor | dark | space | [top, bottom].
`shake` 0–0.15 only on a real impact. Real sun shadows are on by default.
Ground `{kind: grass|sand|snow|dirt|asphalt|concrete|wood|tiles|carpet|moon|stage, color}` · Road `{from, to, width, lanes, face, walk}` ·
Path `{from, to, width, face, color}` · Water `{pos, size [w,d], round}` · Clouds · Stars · SkyDisc `{moon}` · Rain · Snow.

## Scenery — a whole dressed place in one line (the middle is free for your characters)
`<Scenery kind="…" name="text on the sign" accent="#colour" night />`
- indoor (use `sky="indoor"`): kitchen · living · bedroom · office · bathroom · cafe · restaurant · shop · warehouse · classroom · gym · hospital
- outdoor: street (no cars) · park · garden · playground · beach · farm · forest · mountains · city · desert
- other: stage · space (`sky="space"`) · studio (a clean product podium)
Characters stand around `[0, 0, 0.5]` … `[0, 0, 2]` (indoors the back wall and its furniture are at z ≈ -3: keep z ≥ -2).
Camera: `shot={{ on: [0, 1.2, 0.5], width: 4.5, from: 15 }}`; close-up: `shot={{ on: [x, 1.6, z], width: 1 }}`.
Add your own Items and Models next to it. Do not add a second Ground.

## Person
`<Person pos shirt pants skin hair … />`
- look: `skin, shirt, pants, hair, shoes` (colours) · `hairStyle` short | long | bob | bun | ponytail | curly | bald | mohawk ·
  `hat` none | cap | helmet | hardhat | beanie | tophat | chef | crown | cowboy | party | headphones + `hatColor` ·
  `outfit` tshirt | hoodie | suit | dress | apron | coat | vest | uniform | tank · `glasses` (true | "sun") · `beard` ·
  `age` adult | child | elder · `height`, `build` (1 = normal)
- face: `mood` flat | smile | laugh | sad | shout | angry | surprised | sleep | love · `talk` (true or [from, to] s) · `cry` · `nod` · `no`
- body: `pose` stand | sit | lie | cheer | point | think | phone (a call: phone at the ear) | text (reading / typing on the phone, head down) |
  throw | carry | shrug | facepalm | dance | hips · `wave` · `jump` · `run`
- hand: `hold` phone | cup | bottle | bag | briefcase | book | flowers | box | umbrella | mic | sign | balloon | pizza | money | laptop |
  ball | rock | snowball | paper + `holdColor`, `holdText`
- a real throw: `throwAt={1.2} throwTo={[x, y, z]} throwItem="ball|rock|snowball|paper|…"` — the arm winds up, the thing
  leaves the hand at `throwAt` and flies in an arc to `throwTo` (e.g. the other person's chest, y ≈ 1.2) and stays there.
  **Never fake a throw** with an Item or Model on a `path` — it starts in the air and does not come from the hand.
- `name` — who it is (used in the COLLISION warnings).
- sitting: put a Chair/Sofa at the same `pos` and give `pose="sit"`. Lying on a Bed: same pos, `pos y = 0.5`, `pose="lie"`.
`<Crowd pos size={[w, d]} count cheer look={[x, z]} />` — up to 40 different people.

## Animal
`<Animal kind pos … />` — dog · cat · cow · pig · sheep · horse · fox · bear · rabbit · mouse · elephant · lion · deer · zebra ·
chicken · duck · penguin · frog · owl · fish. Props: `color, color2, collar, happy, sit, sleep, jump, talk, scale`.
`<Bird pos|path fly color />` (pigeon; black = crow, green = parrot). `<Robot color accent mood wave talk />`.

## Item — 120 everyday objects at real size
`<Item kind="…" pos color color2 text scale spin bob hop />` (on a table: `pos y = 0.75`; on a Cabinet: 0.96)
phone laptop tablet · box crate gift bag suitcase backpack cart chest barrel · cup mug glass bottle can · book books newspaper letter ·
pizza burger fries hotdog cake donut apple banana carrot bread cheese egg icecream · coin coins money moneybag trophy medal crown diamond key lock ·
ball basketball dumbbell skateboard controller headphones dice cards chess teddy duck-toy rocket-toy · guitar drum trumpet piano mic megaphone bell ·
hammer wrench axe shovel ladder broom bucket vacuum paint pencil scissors calculator · pan pot plate candle · clock alarm bulb battery plug ·
umbrella camera flag balloon heart star bomb magnet target chart globe satellite · tooth pill syringe bandage thermometer ·
toilet-paper soap toothbrush · flower cactus-pot watering-can log mushroom fish-bowl birdhouse bone · mailbox cone tent campfire snowman pumpkin sword shield potion
A giant hero prop: `scale={6}`.

## Places and furniture
Nature: Tree `{kind: pine|round|palm|birch|dead|blossom|autumn|apple}` · Trees (rows) · Bush `{flowers}` · Flowers · Grass · Rock · Mountains
Buildings: House `{floors, wall, roof, lit}` · Block · Shop `{name, awning}` · Tower · Barn
Rooms: Room `{w, d, h, wall, floor: wood|tiles|carpet|concrete, window, door}` · Wall · Door `{open}` · Window `{night, curtains}` · Picture `{text}` · Rug
Street: StreetLamp `{on}` · Bench · Bin · TrafficLight `{state}` · Fence `{length, kind}` · BusStop · Fountain · Stage3D · Sign `{text, bg, fg}`
Furniture: Table `{size, h, round}` · Chair `{kind: wood|office|stool|armchair}` · Sofa · Bed · Desk · Shelf · FloorLamp · Tv `{text}` ·
Screen `{text}` (whiteboard) · Fridge `{open}` · Plant `{kind}` · Cabinet (kitchen / shop counter) · Stove `{on}` · Sink · Bath · Toilet · Wardrobe · Prop (plain box)

## Vehicles (only when the story needs one)
Car `{kind: sedan|hatch|sport|suv|van|pickup|taxi|police|ambulance|firetruck|bus|truck, color, plate, text, driver, brake, lights, smoke, cargo}` ·
Bike `{rider}` · Boat `{kind: sail|motor|row}` · Plane · Helicopter · Rocket `{launch}` · Ufo `{beam}` · Train `{cars}` · AirBalloon

## Motion graphics inside the world (explainer / tech reels)
- `<Panel kind pos face at … />` — a floating screen whose content animates by itself. Its `pos` is its CENTRE (y ≈ 1.5).
  kind: `stat` {value (a number counts up), label, title} · `list` {title, items} rows tick off one by one · `chips` {title, items} buttons ·
  `window` {title, text} an app window, the text types itself · `call` {title: who, label: number} a phone ringing ·
  `chat` {items; a row starting with ">" is the other side} · `code` {items} · `title` {text}.
  Also: `frame` card | phone | window · `w`, `h` metres · `accent` · `light` · `step` (seconds between rows) · `tilt`.
  Turn it towards the camera a little (`face={-15}` when it stands on the right). One or two panels per shot, not five.
- `<Text3D text="49.5M" pos={[0, 0, -2]} size={2.4} color="#ffc400" at={0.3} />` — huge solid letters standing on the ground (`size` = letter height in metres).
- `<Mascot color mood talk wave shape top pos|path />` — a small blocky host (≈ 1 m): mood smile | flat | sad | surprised | angry | love | wink | sleep ·
  shape box | cube | tall · top none | antenna | cap | crown | headphones · `eyes` -1…1. Close-up: `shot={{ on: [x, 0.6, z], width: 1.6 }}`.
- `<Podium pos size />` — a round glowing base; what stands on it gets `pos y = 0.18`.
A typical explainer shot: `sky="dark"`, 2 Lights, a Podium with the Mascot on the left, one Panel on the right, `look: 'clay'` or `'detailed'`.

## Effects (small, only when the story calls for them)
Flame · Puffs (smoke / steam) · Sparkles · Hearts · Bubbles · Rain · Snow

## Overlays (flat, on top of the World; px on a 1080 × 1920 frame; `at` / `out` seconds)
Text, Title and Captions draw an edge around the letters by themselves (white words stay readable on a white wall) — never turn it off over a 3D picture. Keep words off faces and off Panels: `place="top"` or `"bottom"`, or a `y`.
Tag `{text, x, y}` name tag · Badge `{text, icon, mark}` · Say `{text, x, y, think}` speech / thought bubble ·
Gauge `{label, from, to, prefix, suffix, max, bad, good, icon}` a counter for ANY number (money, likes, stress, battery) ·
Notify `{title, text, reply}` phone message · Shout `{text, sub}` · Stamp `{text}` · Emoji `{icon, x, y}` · Arrow `{x, y, dir, text}` ·
Rating `{value, of, label}` · Timer `{from, to}` · Speedo (only for scenes about speed)

## A complete non-car example (two shots)
```tsx
import { Timeline, Scene, World, Scenery, Person, Animal, Item, Tag, Say, Gauge, Captions, Music } from 'alter-kit';
export const meta = { format: 'reel', seconds: 7, theme: 'midnight', look: 'standard' };
const ola = { skin: '#f3cda8', shirt: '#e84393', pants: '#2c3e66', hair: '#5a3b22', hairStyle: 'ponytail' } as const; // same in every shot
export default () => (<>
  <Timeline overlap={0}>
    <Scene dur={3.5} enter="none" exit="none">
      <World sky="indoor" shot={[{ t: 0, on: [0, 1.2, -0.8], width: 5, from: 20 }, { t: 3.5, on: [0, 1.2, -0.8], width: 4, from: 10 }]}>
        <Scenery kind="kitchen" />
        <Person {...ola} name="Ola" pos={[-0.6, 0, 0.4]} mood="surprised" pose="point" face={160} />
        <Animal kind="cat" pos={[1.6, 0.96, -2.75]} face={-20} sit />
        <Item kind="cake" pos={[0.4, 0.96, -2.9]} />
      </World>
      <Tag text="Ola, 29" x={360} y={520} />
      <Say text="To był mój tort!" x={420} y={700} at={1.2} />
    </Scene>
    <Scene dur={3.5} enter="none" exit="none">
      <World sky="indoor" shot={[{ t: 0, on: [1.6, 1.25, -2.75], width: 1.8 }, { t: 3.5, on: [1.6, 1.25, -2.75], width: 1.3 }]}>
        <Scenery kind="kitchen" />
        <Animal kind="cat" pos={[1.6, 0.96, -2.75]} face={10} happy />
      </World>
      <Gauge label="Wyrzuty sumienia" icon="😼" to={0} from={3} max={100} y={1450} />
    </Scene>
  </Timeline>
</>);
```
