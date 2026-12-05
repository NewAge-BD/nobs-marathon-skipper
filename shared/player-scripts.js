// Player scripts are registered by the worker only after the user opts in.
const MS_PLAYER_SCRIPTS = [
  {
    "id": "marathon-media-keys",
    "matches": [
      "https://www.netflix.com/*",
      "https://www.primevideo.com/*",
      "https://www.amazon.de/*",
      "https://www.amazon.com/*",
      "https://www.amazon.co.uk/*",
      "https://www.amazon.at/*",
      "https://www.amazon.fr/*",
      "https://www.amazon.it/*",
      "https://www.amazon.es/*",
      "https://www.amazon.co.jp/*",
      "https://www.disneyplus.com/*",
      "https://apps.disneyplus.com/*",
      "https://www.crunchyroll.com/*"
    ],
    "js": [
      "content/mediakeys-main.js"
    ],
    "world": "MAIN",
    "allFrames": false,
    "runAt": "document_start",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-netflix",
    "matches": [
      "https://www.netflix.com/*"
    ],
    "js": [
      "shared/settings.js",
      "content/core.js",
      "content/markers.js",
      "content/netflix.js"
    ],
    "world": "ISOLATED",
    "allFrames": false,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-netflix-main",
    "matches": [
      "https://www.netflix.com/*"
    ],
    "js": [
      "content/netflix-main.js"
    ],
    "world": "MAIN",
    "allFrames": false,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-prime",
    "matches": [
      "https://www.primevideo.com/*",
      "https://www.amazon.de/*",
      "https://www.amazon.com/*",
      "https://www.amazon.co.uk/*",
      "https://www.amazon.at/*",
      "https://www.amazon.fr/*",
      "https://www.amazon.it/*",
      "https://www.amazon.es/*",
      "https://www.amazon.co.jp/*"
    ],
    "js": [
      "shared/settings.js",
      "content/core.js",
      "content/markers.js",
      "content/amazon.js"
    ],
    "world": "ISOLATED",
    "allFrames": false,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-disney",
    "matches": [
      "https://www.disneyplus.com/*",
      "https://apps.disneyplus.com/*"
    ],
    "js": [
      "shared/settings.js",
      "content/core.js",
      "content/markers.js",
      "content/disney.js"
    ],
    "world": "ISOLATED",
    "allFrames": false,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-disney-main",
    "matches": [
      "https://www.disneyplus.com/*",
      "https://apps.disneyplus.com/*"
    ],
    "js": [
      "content/disney-main.js"
    ],
    "world": "MAIN",
    "allFrames": false,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-crunchyroll",
    "matches": [
      "https://www.crunchyroll.com/*"
    ],
    "js": [
      "shared/settings.js",
      "content/core.js",
      "content/markers.js",
      "content/crunchyroll.js"
    ],
    "world": "ISOLATED",
    "allFrames": false,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-crunchyroll-vilos-media-keys",
    "matches": [
      "https://static.crunchyroll.com/vilos-v2/web/vilos/player.html*"
    ],
    "js": [
      "content/mediakeys-main.js"
    ],
    "world": "MAIN",
    "allFrames": true,
    "runAt": "document_start",
    "persistAcrossSessions": true
  },
  {
    "id": "marathon-crunchyroll-vilos",
    "matches": [
      "https://static.crunchyroll.com/vilos-v2/web/vilos/player.html*"
    ],
    "js": [
      "shared/settings.js",
      "content/core.js",
      "content/markers.js",
      "content/crunchyroll.js"
    ],
    "world": "ISOLATED",
    "allFrames": true,
    "runAt": "document_idle",
    "persistAcrossSessions": true
  }
];
