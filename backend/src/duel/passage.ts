const pool = (
  "about above across act after again air all also always and animal another any " +
  "around as ask at away back be because become before begin best better between big " +
  "both bring build but by call can carry change child city close come could course " +
  "day develop did do down each earth end enough even every eye face fact family far " +
  "feel few find first follow for form from get give go good great group grow hand " +
  "hard have he head help here high hold home house how if in into it just keep kind " +
  "know land large last late learn leave life light like line little live long look " +
  "made make man many may mean might more most move much must my name near need never " +
  "new next night no now number of off old on once one only open or other our out " +
  "over own part people place play point power present put read real right run same " +
  "say school see seem set she should show side small so some sound start state still " +
  "such take tell than that the their them then there these they thing think this " +
  "those through time to together too turn two under up us use very walk want water " +
  "way we well what when where which while who will with word work world would write " +
  "year you your"
).split(" ");

// english-v1. Keep the pool and generator stable for passage replay.
export function passage(seed: number, count: number) {
  const words: string[] = [];
  let state = seed;
  while (words.length < count) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const word = pool[Math.floor((state / 2 ** 32) * pool.length)];
    if (!words.slice(-5).includes(word)) words.push(word);
  }
  return words;
}
