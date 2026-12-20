// Satellite terrain (GeoFS-style) with CesiumJS: Bing satellite imagery draped over Cesium World Terrain.
// Cesium draws the globe in a layer behind the Three.js canvas; Three.js still draws the planes, clouds and labels.
// Needs a free Cesium ion token in js/config.js (cesiumToken). With no token, or if loading fails, the game
// uses the built-in chart terrain instead.
globalThis.makeTerrain = function (cfg) {
  cfg = cfg || {};
  const VERSION = '1.148.1';
  const token = (cfg.cesiumToken || '').trim();
  const base = (cfg.cesiumBaseUrl || `https://cdn.jsdelivr.net/npm/cesium@${VERSION}/Build/Cesium/`).replace(/\/?$/, '/');
  const offline = token === 'offline-test'; // bundled low-res Natural Earth imagery, flat globe: for testing without a network
  const T = { available: !!token, ready: false, failed: '', viewer: null, elev: {} };
  let loading = null, C = null;

  const addScript = src => new Promise((ok, bad) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('Could not download ' + src)); document.head.appendChild(s); });
  const addCss = href => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); };

  // airports: id -> [lon, lat]; returns their ground heights (m) once terrain is known
  T.load = function (host, creditHost, airports) {
    if (!T.available) return Promise.reject(new Error('No Cesium token'));
    if (loading) return loading;
    loading = (async () => {
      window.CESIUM_BASE_URL = base;
      addCss(base + 'Widgets/widgets.css');
      await addScript(base + 'Cesium.js');
      C = window.Cesium;
      let terrainProvider, baseLayer;
      if (offline) {
        terrainProvider = new C.EllipsoidTerrainProvider();
        baseLayer = C.ImageryLayer.fromProviderAsync(C.TileMapServiceImageryProvider.fromUrl(C.buildModuleUrl('Assets/Textures/NaturalEarthII')));
      } else {
        C.Ion.defaultAccessToken = token;
        terrainProvider = await C.createWorldTerrainAsync(); // rejects if the token is wrong or the network blocks Cesium
        baseLayer = C.ImageryLayer.fromWorldImagery({ style: C.IonWorldImageryStyle.AERIAL });
      }
      const v = new C.Viewer(host, {
        terrainProvider, baseLayer, creditContainer: creditHost,
        animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
        navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, vrButton: false,
        useDefaultRenderLoop: false, scene3DOnly: true, shadows: false, msaaSamples: 1, requestRenderMode: false,
      });
      const sc = v.scene;
      sc.screenSpaceCameraController.enableInputs = false;
      sc.globe.maximumScreenSpaceError = 3;   // a little coarser than default: easier on Chromebooks
      sc.globe.tileCacheSize = 300;
      sc.globe.enableLighting = true;         // real sun position: the land darkens at sunset
      sc.globe.showGroundAtmosphere = true;
      sc.fog.enabled = true; sc.fog.density = 1.6e-4;
      sc.highDynamicRange = false;
      if (sc.postProcessStages && sc.postProcessStages.fxaa) sc.postProcessStages.fxaa.enabled = false;
      v.clock.shouldAnimate = false;
      T.viewer = v;
      // airport ground heights, most detailed available
      const ids = Object.keys(airports || {});
      if (ids.length && !offline) {
        try {
          const pts = ids.map(id => C.Cartographic.fromDegrees(airports[id][0], airports[id][1]));
          await C.sampleTerrainMostDetailed(terrainProvider, pts);
          ids.forEach((id, i) => { if (isFinite(pts[i].height)) T.elev[id] = pts[i].height; });
        } catch (e) { /* keep fallback heights */ }
      }
      T.ready = true;
      return T;
    })().catch(e => {
      let m = e && (e.message || (e.statusCode && 'HTTP ' + e.statusCode + (e.response ? ' ' + String(e.response).slice(0, 120) : ''))) || String(e);
      if (/401|403|Invalid access token|not authorized/i.test(m)) m += ' (check the token and its Allowed URLs in Cesium ion)';
      T.failed = m; T.ready = false; loading = null; throw e;
    });
    return loading;
  };

  // ground height under a point if its tiles are loaded (undefined otherwise)
  const carto = () => C && new C.Cartographic();
  let tmpC = null;
  T.heightAt = function (lon, lat) {
    if (!T.ready) return undefined;
    tmpC = tmpC || carto();
    tmpC.longitude = lon * Math.PI / 180; tmpC.latitude = lat * Math.PI / 180; tmpC.height = 0;
    const h = T.viewer.scene.globe.getHeight(tmpC);
    return typeof h === 'number' && isFinite(h) ? h : undefined;
  };

  // Put the Cesium camera where the Three.js camera is. The Three.js world is a local frame at the plane:
  // x = east, y = height above the ellipsoid, z = -north. (lon, lat) is the plane's point, (px, pz) its Three.js x/z.
  let enu = null, v3 = null, d3 = null, u3 = null;
  T.sync = function (cam, lon, lat, px, pz, simSeconds) {
    if (!T.ready) return;
    const v = T.viewer;
    enu = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(lon, lat, 0), undefined, enu || new C.Matrix4());
    const p = cam.position;
    v3 = C.Matrix4.multiplyByPoint(enu, new C.Cartesian3(p.x - px, -(p.z - pz), p.y), v3 || new C.Cartesian3());
    const e = cam.matrixWorld.elements; // columns: x axis (right), y axis (up), z axis (back)
    d3 = C.Matrix4.multiplyByPointAsVector(enu, new C.Cartesian3(-e[8], e[10], -e[9]), d3 || new C.Cartesian3());
    u3 = C.Matrix4.multiplyByPointAsVector(enu, new C.Cartesian3(e[4], -e[6], e[5]), u3 || new C.Cartesian3());
    C.Cartesian3.normalize(d3, d3); C.Cartesian3.normalize(u3, u3);
    v.camera.setView({ destination: v3, orientation: { direction: d3, up: u3 } });
    // Three.js fov is vertical; Cesium's applies to the wider side
    const asp = cam.aspect, fv = cam.fov * Math.PI / 180;
    v.camera.frustum.fov = asp > 1 ? 2 * Math.atan(Math.tan(fv / 2) * asp) : fv;
    v.camera.frustum.near = 1;
    // game clock starts at 06:00 Atlantic Daylight Time (09:00 UTC) on the longest day of the year
    if (typeof simSeconds === 'number') v.clock.currentTime = C.JulianDate.fromDate(new Date(Date.UTC(2026, 5, 21, 9, 0, 0) + simSeconds * 1000), v.clock.currentTime);
  };
  // rain hides the distant land: thicker fog (0 = clear, 1 = heavy rain)
  let fogK = -1;
  T.weather = function (k) { if (!T.ready) return; k = Math.round(k * 20) / 20; if (k === fogK) return; fogK = k; T.viewer.scene.fog.density = 1.6e-4 + k * 1.1e-3; };
    T.render = function () { if (!T.ready) return; T.viewer.resize(); T.viewer.render(); };

  // A flat satellite map with street and town names, for finding your house. Click to drop a pin.
  // o: { spot: {lon, lat, name}, plane: {lon, lat}, airports: [{lon, lat, name}], onPick(lon, lat) }
  // Returns { setSpot(lon, lat, name), close() }. Only works once the satellite terrain has loaded.
  T.openMap = function (host, o) {
    if (!T.ready || !C) return null;
    const v = new C.Viewer(host, {
      sceneMode: C.SceneMode.SCENE2D, mapProjection: new C.WebMercatorProjection(),
      baseLayer: C.ImageryLayer.fromWorldImagery({ style: C.IonWorldImageryStyle.AERIAL_WITH_LABELS }),
      terrainProvider: new C.EllipsoidTerrainProvider(), geocoder: true,
      animation: false, timeline: false, baseLayerPicker: false, homeButton: false, sceneModePicker: false,
      navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, msaaSamples: 1,
    });
    v.scene.globe.enableLighting = false;
    const css = c => C.Color.fromCssColorString(c);
    const lbl = (text, col) => ({ text, font: '600 15px sans-serif', fillColor: C.Color.WHITE, outlineColor: css(col), outlineWidth: 4, style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -20), disableDepthTestDistance: Infinity });
    for (const a of o.airports || []) v.entities.add({ position: C.Cartesian3.fromDegrees(a.lon, a.lat), point: { pixelSize: 10, color: css('#0b3d57'), outlineColor: C.Color.WHITE, outlineWidth: 2 }, label: lbl('✈ ' + a.name, '#0b3d57') });
    if (o.plane) v.entities.add({ position: C.Cartesian3.fromDegrees(o.plane.lon, o.plane.lat), point: { pixelSize: 14, color: css('#ffd23f'), outlineColor: css('#0b2533'), outlineWidth: 3 }, label: lbl('You are here', '#7a5c00') });
    let pin = null;
    const setSpot = (lon, lat, name) => {
      if (pin) v.entities.remove(pin); pin = null;
      if (typeof lon !== 'number') return;
      pin = v.entities.add({ position: C.Cartesian3.fromDegrees(lon, lat), point: { pixelSize: 16, color: css('#ff3fa4'), outlineColor: C.Color.WHITE, outlineWidth: 3 }, label: lbl(name || 'My spot', '#a0005a') });
    };
    if (o.spot) setSpot(o.spot.lon, o.spot.lat, o.spot.name);
    const h = new C.ScreenSpaceEventHandler(v.scene.canvas);
    h.setInputAction(e => {
      const c = v.camera.pickEllipsoid(e.position, v.scene.globe.ellipsoid); if (!c) return;
      const g = C.Cartographic.fromCartesian(c), lon = C.Math.toDegrees(g.longitude), lat = C.Math.toDegrees(g.latitude);
      if (o.onPick) o.onPick(lon, lat);
    }, C.ScreenSpaceEventType.LEFT_CLICK);
    const f = o.spot || o.plane;
    v.camera.setView({ destination: f ? C.Cartesian3.fromDegrees(f.lon, f.lat, o.spot ? 6000 : 60000) : C.Rectangle.fromDegrees(-66.6, 43.3, -59.7, 47.3) });
    return { setSpot, close() { h.destroy(); v.destroy(); } };
  };
  return T;
};
