// Fill these in to run the game on your own hosting (see README.md).
// Leave them empty to run inside claude.ai (artifact mode) or offline (saves on this computer only).
globalThis.GAME_CONFIG = {
  supabaseUrl: '',        // e.g. 'https://abcdefgh.supabase.co'
  supabaseAnonKey: '',    // the project's anon/public key (safe to ship in the page; Row Level Security protects data)
  allowedEmailDomain: '', // e.g. 'avrsb.ca' to only let school Google accounts in; '' allows any Google account
  presenceSeconds: 2,     // how often each plane broadcasts its position to classmates (higher = fewer Realtime messages)
  cesiumToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJub25jZSI6ImlYcng3bWhxcnVTQU5wc2siLCJqdGkiOiIzMGJhY2NiNS02M2Y4LTRmMDQtODViYi04ZmJiYmM1ODA5NDQiLCJpZCI6NTcxNzA2LCJzdWIiOiJhbmRyZXdzZXltb3VyLWpwZyIsImlzcyI6Imh0dHBzOi8vYXBpLmNlc2l1bS5jb20iLCJhdWQiOiJidWlsZGFuZGZseSIsImlhdCI6MTc5NzcyMTMyN30.SkBY7n8r7STSDHUCM8BZLkNaZH_ttCreY0OEoAmngPU', // locked to this site's address in Cesium ion (Allowed URLs),        // free Cesium ion access token for satellite terrain (see README.md); '' = chart map only
  cesiumBaseUrl: '',      // leave '' to load CesiumJS from the jsDelivr CDN
};
