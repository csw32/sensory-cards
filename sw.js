// Offline cache. build_web.py fills in the version and file list.
const VERSION = "7baae9dc48e3";
const FILES = [
 "./",
 "app-icon-192.png",
 "app-icon-512.png",
 "app.js",
 "apple-touch-icon.png",
 "data.json",
 "fonts/andika-bold.woff2",
 "fonts/andika.woff2",
 "fonts/atkinson-bold.woff2",
 "fonts/atkinson.woff2",
 "icons/animal-walk.png",
 "icons/arrive-school.png",
 "icons/bath.png",
 "icons/body-ok.png",
 "icons/bored.png",
 "icons/buzzy-body.png",
 "icons/cant-start.png",
 "icons/car.png",
 "icons/carry-light.png",
 "icons/changing-plans.png",
 "icons/clothes-touch.png",
 "icons/comfy-clothes.png",
 "icons/dance.png",
 "icons/dont-know.png",
 "icons/draw-build.png",
 "icons/drop-task.png",
 "icons/ear-defenders.png",
 "icons/fresh-air.png",
 "icons/frustrated.png",
 "icons/grown-up-helps.png",
 "icons/hard-to-stop.png",
 "icons/hard-to-think.png",
 "icons/headache.png",
 "icons/heart-fast.png",
 "icons/heavy-body.png",
 "icons/help-me.png",
 "icons/help-working-out.png",
 "icons/homework.png",
 "icons/hot-cold.png",
 "icons/hot-sweaty.png",
 "icons/hug.png",
 "icons/hungry.png",
 "icons/hurting.png",
 "icons/jaw-tight.png",
 "icons/keep-playing.png",
 "icons/leave-house.png",
 "icons/look-cards.png",
 "icons/low-battery.png",
 "icons/mind-racing.png",
 "icons/music.png",
 "icons/noise-off.png",
 "icons/not-now.png",
 "icons/one-step.png",
 "icons/play-dough.png",
 "icons/point-card.png",
 "icons/quiet-place.png",
 "icons/read.png",
 "icons/reminder.png",
 "icons/rest.png",
 "icons/save-place.png",
 "icons/screen-off.png",
 "icons/shoes-on.png",
 "icons/shoulders-tense.png",
 "icons/sit-with-me.png",
 "icons/sleepy-eyes.png",
 "icons/snack.png",
 "icons/softer-light.png",
 "icons/something-else.png",
 "icons/space-please.png",
 "icons/squeeze-cushion.png",
 "icons/start-with-me.png",
 "icons/stretch.png",
 "icons/switch-tasks.png",
 "icons/tag-out.png",
 "icons/teeth.png",
 "icons/thirsty.png",
 "icons/tight-hands-jaw.png",
 "icons/tight-tummy.png",
 "icons/tired.png",
 "icons/toilet.png",
 "icons/too-bright.png",
 "icons/too-loud.png",
 "icons/too-many-demands.png",
 "icons/too-much-at-once.png",
 "icons/walk-pace.png",
 "icons/wall-push.png",
 "icons/warm-cool.png",
 "icons/whats-next.png",
 "icons/wriggly-legs.png",
 "icons/write-next-step.png",
 "index.html",
 "manifest.webmanifest",
 "style.css"
];
const CACHE = "cards-" + VERSION;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("cards-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Same-site files come from the cache first; messages (ntfy) always go to the network.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request)).then(hit => hit || fetch(e.request)));
});
