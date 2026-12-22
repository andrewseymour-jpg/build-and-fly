// Fill these in to run the game on your own hosting (see README.md).
// Leave them empty to run inside claude.ai (artifact mode) or offline (saves on this computer only).
globalThis.GAME_CONFIG = {
  supabaseUrl: 'https://xhsfcadgvsvaqwldbjqo.supabase.co',
  supabaseAnonKey: 'sb_publishable_lmvrOiVMD8plBTbhfyopEw_HOMQPjP2', // the project's publishable (or legacy anon) key (safe to ship in the page; Row Level Security protects data)
  testPanelOpen: true,    // true = anyone opens the teacher test panel (5 clicks on the logo) with no password. Set false before real class use.
  liveMsgsPerSec: 60,     // live map: position updates are spaced to keep the whole class under this many messages a second (free plan limit is 100)
  cesiumToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJub25jZSI6ImlUV0xMbXgzNUtSd3I5LTEiLCJqdGkiOiIzMGJhY2NiNS02M2Y4LTRmMDQtODViYi04ZmJiYmM1ODA5NDQiLCJpZCI6NTcxNzA2LCJzdWIiOiJhbmRyZXdzZXltb3VyLWpwZyIsImlzcyI6Imh0dHBzOi8vYXBpLmNlc2l1bS5jb20iLCJhdWQiOiJidWlsZGFuZGZseSIsImlhdCI6MTc5NzcyODczOX0.PPOVxXI4ej24fqw7TMWCe-QDRwm-jyMFwnnF1fZsUAs', // locked to this site's address in Cesium ion (Allowed URLs),        // free Cesium ion access token for satellite terrain (see README.md); '' = chart map only
  cesiumBaseUrl: '',      // leave '' to load CesiumJS from the jsDelivr CDN
};
