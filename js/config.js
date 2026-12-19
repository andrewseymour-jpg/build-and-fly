// Fill these in to run the game on your own hosting (see README.md).
// Leave them empty to run inside claude.ai (artifact mode) or offline (saves on this computer only).
globalThis.GAME_CONFIG = {
  supabaseUrl: '',        // e.g. 'https://abcdefgh.supabase.co'
  supabaseAnonKey: '',    // the project's anon/public key (safe to ship in the page; Row Level Security protects data)
  allowedEmailDomain: '', // e.g. 'avrsb.ca' to only let school Google accounts in; '' allows any Google account
  presenceSeconds: 2,     // how often each plane broadcasts its position to classmates (higher = fewer Realtime messages)
  cesiumToken: '',        // free Cesium ion access token for satellite terrain (see README.md); '' = chart map only
  cesiumBaseUrl: '',      // leave '' to load CesiumJS from the jsDelivr CDN
};
