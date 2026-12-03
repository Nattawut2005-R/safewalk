(function () {
  const SMOKE_THRESHOLD = 400;
  const DEVICE_ID = "ESP32_SAFEWALK_01";

  let smokeMarker = null;
  let smokeCircle = null;

  function getLeafletMap() {
    if (window.map && typeof window.map.setView === "function") return window.map;
    if (window.safewalkMap && typeof window.safewalkMap.setView === "function") return window.safewalkMap;
    return null;
  }

  function getSupabase() {
    if (window.supabaseClient) return window.supabaseClient;
    if (window.sb) return window.sb;
    if (window.supabase && typeof window.supabase.from === "function") return window.supabase;
    return null;
  }

  function formatThaiTime(isoString) {
    if (!isoString) return "-";
    const d = new Date(isoString);
    return d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function getTier3(val) {
    if (typeof window.getSmokeTier3Level === "function") {
      return window.getSmokeTier3Level(val);
    }
    const n = Number(val);
    if (n >= SMOKE_THRESHOLD) {
      return { key: "red", labelTh: "แดง • เกินเกณฑ์", color: "#dc2626" };
    }
    if (n >= 300) {
      return { key: "yellow", labelTh: "เหลือง • เฝ้าระวัง", color: "#d97706" };
    }
    return { key: "green", labelTh: "เขียว • ปกติ", color: "#16a34a" };
  }

  function buildSmokeCardPopupHtml(row, val, tier, timeText) {
    const deviceLabel = row.device_id || DEVICE_ID;
    const isDanger = tier.key === "red";
    const isWarn = tier.key === "yellow";

    const bannerBg = isDanger ? "#fee2e2" : isWarn ? "#facc15" : "#dcfce7";
    const bannerBorder = isDanger ? "#ef4444" : isWarn ? "#eab308" : "#22c55e";
    const numBoxBg = isDanger
      ? "rgba(220,38,38,0.16)"
      : isWarn
      ? "rgba(161,98,7,0.16)"
      : "rgba(21,128,61,0.16)";
    const textAccent = isDanger ? "#991b1b" : isWarn ? "#713f12" : "#14532d";
    const statusShort = isDanger ? "เกินเกณฑ์" : isWarn ? "เฝ้าระวัง" : "ปกติ";
    const faceSvg = isDanger
      ? `<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="${textAccent}" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01"/><path d="M8.5 16c1-1.5 2.3-2 3.5-2s2.5.5 3.5 2"/></svg>`
      : isWarn
      ? `<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="${textAccent}" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01"/><line x1="9" y1="15.5" x2="15" y2="15.5"/></svg>`
      : `<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="${textAccent}" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01"/><path d="M8.5 14.5c1 1.5 2.3 2 3.5 2s2.5-.5 3.5-2"/></svg>`;

    const topAlertTag = isDanger
      ? `<div style="background:#dc2626;color:#fff;font-size:11px;font-weight:800;padding:3px 10px;">🚨 ตรวจพบควันเกินเกณฑ์ (≥ ${SMOKE_THRESHOLD})</div>`
      : "";

    return `
      <div style="min-width:255px;border-radius:12px;overflow:hidden;border:1.5px solid ${bannerBorder};font-family:inherit;">
        ${topAlertTag}
        <div style="background:#ffffff;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid #e5e7eb;">
          <span style="font-size:12px;font-weight:800;color:#111827;">● ${deviceLabel}</span>
          <span style="font-size:11px;color:#6b7280;">${timeText}</span>
        </div>
        <div style="background:${bannerBg};padding:10px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div style="background:${numBoxBg};border-radius:8px;padding:6px 10px;text-align:center;min-width:58px;">
            <div style="font-size:20px;font-weight:900;line-height:1.1;color:${textAccent};">${val}</div>
            <div style="font-size:9px;font-weight:700;color:${textAccent};opacity:0.85;margin-top:2px;">MQ-2</div>
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:16px;font-weight:800;color:${textAccent};line-height:1.2;">${statusShort}</div>
            <div style="font-size:11px;color:${textAccent};opacity:0.85;margin-top:2px;">${tier.labelTh}</div>
          </div>
          <div style="flex-shrink:0;">${faceSvg}</div>
        </div>
      </div>
    `;
  }

  function renderSmokeReading(row) {
    if (!row) return;
    const val = Number(row.smoke_value ?? 0);
    const lat = Number(row.latitude ?? 13.7138);
    const lng = Number(row.longitude ?? 100.5364);
    const timeText = formatThaiTime(row.created_at);
    const tier = getTier3(val);
    const isDanger = tier.key === "red";

    const mapInstance = getLeafletMap();
    if (!mapInstance || typeof L === "undefined") return;

    if (smokeMarker) {
      mapInstance.removeLayer(smokeMarker);
      smokeMarker = null;
    }
    if (smokeCircle) {
      mapInstance.removeLayer(smokeCircle);
      smokeCircle = null;
    }

    smokeCircle = L.circle([lat, lng], {
      color: tier.color,
      fillColor: tier.color,
      fillOpacity: isDanger ? 0.25 : 0.16,
      radius: 35
    }).addTo(mapInstance);

    const badgeIcon = L.divIcon({
      className: "smoke-tier-pin",
      html: `<div style="background:${tier.color};color:#fff;font-weight:800;font-size:12px;padding:3px 8px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.25);white-space:nowrap;">${val}</div>`,
      iconSize: [44, 24],
      iconAnchor: [22, 12]
    });

    const popupHtml = buildSmokeCardPopupHtml(row, val, tier, timeText);

    smokeMarker = L.marker([lat, lng], { icon: badgeIcon })
      .addTo(mapInstance)
      .bindPopup(popupHtml, { maxWidth: 290 });

    if (isDanger) {
      smokeMarker.openPopup();
    }
  }

  async function fetchLatestSmoke() {
    const sb = getSupabase();
    if (!sb) return;
    try {
      const { data, error } = await sb
        .from("sensor_readings")
        .select("*")
        .eq("device_id", DEVICE_ID)
        .order("id", { ascending: false })
        .limit(1);

      if (!error && data && data.length > 0) {
        renderSmokeReading(data[0]);
      }
    } catch (err) {
      console.error("fetchLatestSmoke error:", err);
    }
  }

  function subscribeSmokeRealtime() {
    const sb = getSupabase();
    if (!sb || typeof sb.channel !== "function") return;

    sb.channel("smoke-alert-map")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "sensor_readings" },
        (payload) => {
          if (payload && payload.new) {
            renderSmokeReading(payload.new);
          }
        }
      )
      .subscribe();
  }

  function initSmokeMonitor() {
    setTimeout(() => {
      fetchLatestSmoke();
      subscribeSmokeRealtime();
    }, 800);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSmokeMonitor);
  } else {
    initSmokeMonitor();
  }

  function refreshMapSize() {
    const m = window.map || window.safewalkMap;
    if (m && typeof m.invalidateSize === "function") {
      m.invalidateSize();
    }
  }

  window.addEventListener("load", () => setTimeout(refreshMapSize, 300));
  window.addEventListener("resize", refreshMapSize);
})();