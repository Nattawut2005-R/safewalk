(() => {
  const CATEGORY_LABELS = {
    smoke: "สูบบุหรี่ในพื้นที่ห้ามสูบ",
    dark: "ไฟทางดับ / ทางเดินมืด",
    block: "ขายของปิดถนน / ตั้งเต็นท์",
    other: "อื่นๆ",
  };

  const CATEGORY_ICONS = {
    smoke: "lucide:cigarette",
    dark: "lucide:lightbulb-off",
    block: "lucide:construction",
    other: "lucide:alert-triangle",
  };

  const TWENTY_MIN_MS = 20 * 60 * 1000;
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  const SENSOR_ALERT_THRESHOLD = 400;
  const SENSOR_WARN_THRESHOLD = 300;
  const DARK_THRESHOLD = 2500;

  const state = {
    allHazards: [],
    currentTab: "map",
    currentStatusFilter: "all",
    currentCategoryFilter: "all",
    lastDbErrorMsg: "",
    activePopupHazardId: null,
  };

  let mapInstance = null;
  let markerGroup = null;
  let userLocationMarker = null;
  let baseTileLayer = null;
  let referenceLabelLayer = null;
  let currentBasemapKey = "osm";
  let sensorLayerGroup = null;
  let sensorChannel = null;
  const votingInProgress = new Set();

  function getDb() {
    if (typeof sbClient !== "undefined" && sbClient) return sbClient;
    if (window.sbClient) return window.sbClient;
    if (window.supabaseClient) return window.supabaseClient;
    return null;
  }

  function formatReportedTime(createdAt) {
    if (!createdAt) return "ไม่ระบุเวลา";
    const d = new Date(createdAt);
    if (Number.isNaN(d.getTime())) return "ไม่ระบุเวลา";

    const now = new Date();
    const timeStr = d.toLocaleTimeString("th-TH", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    const sameDay =
      d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok" }) ===
      now.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok" });

    if (sameDay) {
      return `แจ้งเวลา ${timeStr} น.`;
    }

    const dateStr = d.toLocaleDateString("th-TH", {
      timeZone: "Asia/Bangkok",
      day: "numeric",
      month: "short",
    });
    return `แจ้ง ${dateStr} ${timeStr} น.`;
  }

  function showDbNotice(msg) {
    state.lastDbErrorMsg = msg || "";
    const el = document.getElementById("dbStatusNotice");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      el.innerHTML = "";
      return;
    }
    el.classList.remove("hidden");
    el.innerHTML = `<div class="card-title" style="color:var(--danger);"><iconify-icon icon="lucide:alert-triangle" width="16"></iconify-icon><span>เชื่อมฐานข้อมูลไม่สำเร็จ</span></div><div id="dbErrorDetail" class="card-sub" style="margin-top:4px;"></div>`;
    const detailEl = document.getElementById("dbErrorDetail");
    if (detailEl) detailEl.textContent = msg;
  }

  function getVoterKey() {
    try {
      let key = localStorage.getItem("safewalk_voter_key");
      if (!key) {
        key =
          "voter_" +
          (window.crypto && crypto.randomUUID
            ? crypto.randomUUID()
            : Math.random().toString(36).slice(2));
        localStorage.setItem("safewalk_voter_key", key);
      }
      return key;
    } catch (_) {
      return "voter_guest";
    }
  }

  function getMyVote(hazardId) {
    try {
      return localStorage.getItem(`safewalk_voted_${hazardId}`) || null;
    } catch (_) {
      return null;
    }
  }

  function setMyVote(hazardId, choice) {
    try {
      if (choice) {
        localStorage.setItem(`safewalk_voted_${hazardId}`, choice);
      } else {
        localStorage.removeItem(`safewalk_voted_${hazardId}`);
      }
    } catch (_) {}
  }

  async function syncMyVotesFromDb(db) {
    if (!db || !Array.isArray(state.allHazards) || state.allHazards.length === 0) return;
    const voterKey = getVoterKey();
    const hazardIds = state.allHazards.map((h) => h.id);

    const { data, error } = await db
      .from("hazard_votes")
      .select("hazard_id, vote_choice")
      .eq("voter_key", voterKey)
      .in("hazard_id", hazardIds);

    if (error) {
      console.warn("[SafeWalk syncMyVotesFromDb warning]:", error.message);
      return;
    }

    if (Array.isArray(data)) {
      data.forEach((row) => {
        if (row.hazard_id && row.vote_choice) {
          setMyVote(row.hazard_id, row.vote_choice);
        }
      });
    }
  }

  function isAdminCreatedHazard(item) {
    return Boolean(item.created_by_admin) || String(item.id || "").startsWith("HZ-ADM-");
  }

  function getAdminExpiryValue(item) {
    return item.end_at || item.expires_at || null;
  }

  function getReporterInfo(item) {
    const id = String(item?.id || "").trim();
    if (isAdminCreatedHazard(item)) {
      return {
        type: "admin",
        icon: "lucide:shield-check",
        label: "แอดมินแจ้ง",
      };
    }
    if (/^(RMUTK|HZ-LINE)/i.test(id)) {
      return {
        type: "line",
        icon: "lucide:message-circle",
        label: `แจ้งจากรหัส ${id}`,
      };
    }
    return {
      type: "web",
      icon: "lucide:hash",
      label: id ? `แจ้งจากรหัส ${id}` : "แจ้งผ่านระบบ",
    };
  }

  function isWithinScheduledWindow(item, nowMs = Date.now()) {
    if (item.start_at) {
      const startMs = new Date(item.start_at).getTime();
      if (!Number.isNaN(startMs) && nowMs < startMs) {
        return false;
      }
    }
    const expiryRaw = getAdminExpiryValue(item);
    if (expiryRaw) {
      const endMs = new Date(expiryRaw).getTime();
      if (!Number.isNaN(endMs) && nowMs > endMs) {
        return false;
      }
    }
    return true;
  }

  function getResolvedBasisMs(item, fallbackMs = Date.now()) {
    const raw = item.resolved_at || item.first_vote_at || item.updated_at || item.created_at;
    const ms = raw ? new Date(raw).getTime() : fallbackMs;
    return Number.isNaN(ms) ? fallbackMs : ms;
  }

  function isAdminKeptActive(item, nowMs = Date.now()) {
    if (!isAdminCreatedHazard(item)) return false;
    const expiryRaw = getAdminExpiryValue(item);
    if (expiryRaw) {
      const endMs = new Date(expiryRaw).getTime();
      if (!Number.isNaN(endMs)) return nowMs <= endMs;
    }
    return !item.is_resolved;
  }

  function computeState(item, nowMs = Date.now()) {
    const resVotes = Number(item.resolved_votes ?? 0);
    const unresVotes = Number(item.unresolved_votes ?? 0);
    const totalVotes = resVotes + unresVotes;
    const createdMs = new Date(item.created_at || nowMs).getTime();
    const ageMs = Number.isNaN(createdMs) ? 0 : Math.max(0, nowMs - createdMs);
    const within7Days = ageMs < SEVEN_DAYS_MS;

    if (isAdminCreatedHazard(item) && getAdminExpiryValue(item)) {
      const kept = isAdminKeptActive(item, nowMs);
      return {
        visibleOnList: kept,
        visibleOnMap: kept && isWithinScheduledWindow(item, nowMs),
        isResolved: Boolean(item.is_resolved),
        shouldMarkResolved: !kept && !item.is_resolved,
      };
    }

    const unvotedPinExpired = totalVotes === 0 && ageMs >= TWENTY_MIN_MS;
    const resolvedLeading = resVotes > unresVotes;
    let resolvedPinExpired = false;
    if (resolvedLeading) {
      const basisMs = getResolvedBasisMs(item, nowMs);
      resolvedPinExpired = (nowMs - basisMs) >= TWENTY_MIN_MS;
    }

    const visibleOnMap =
      isWithinScheduledWindow(item, nowMs) &&
      within7Days &&
      !unvotedPinExpired &&
      !resolvedPinExpired;

    const visibleOnList = within7Days;

    return {
      visibleOnList,
      visibleOnMap,
      isResolved: Boolean(item.is_resolved) || resolvedPinExpired,
      shouldMarkResolved: resolvedLeading && resolvedPinExpired && !item.is_resolved,
    };
  }

  async function syncResolvedDecisions() {
    const db = getDb();
    if (!db) return;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    for (const item of state.allHazards) {
      const st = computeState(item, nowMs);
      if (st.shouldMarkResolved && !item.is_resolved) {
        item.is_resolved = true;
        item.resolved_decided_at = nowIso;
        const { error } = await db
          .from("hazards")
          .update({
            is_resolved: true,
            resolved_decided_at: nowIso,
          })
          .eq("id", item.id);
        if (error) {
          console.error("[SafeWalk syncResolvedDecisions error]:", error);
        }
      }
    }
  }

  function createUserBlueDotIcon() {
    return L.divIcon({
      className: "safewalk-user-dot",
      html: `<div style="width:16px;height:16px;border-radius:50%;background:#2563eb;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(37,99,235,0.28), 0 2px 6px rgba(0,0,0,0.35);"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
  }

  function trackUserLocation() {
    if (!mapInstance || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;

        if (!userLocationMarker) {
          userLocationMarker = L.marker([lat, lng], {
            icon: createUserBlueDotIcon(),
            zIndexOffset: 1000,
          })
            .bindPopup("ตำแหน่งปัจจุบันของคุณ")
            .addTo(mapInstance);
        } else {
          userLocationMarker.setLatLng([lat, lng]);
        }
      },
      (err) => {
        console.warn("[SafeWalk geolocation warning]:", err.message);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  function applyBasemap(basemapKey) {
    if (!mapInstance || !window.L) return;
    currentBasemapKey = basemapKey === "hybrid" ? "hybrid" : "osm";

    if (baseTileLayer) {
      mapInstance.removeLayer(baseTileLayer);
      baseTileLayer = null;
    }
    if (referenceLabelLayer) {
      mapInstance.removeLayer(referenceLabelLayer);
      referenceLabelLayer = null;
    }

    if (currentBasemapKey === "hybrid") {
      baseTileLayer = L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, attribution: "Tiles © Esri" }
      ).addTo(mapInstance);

      referenceLabelLayer = L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, attribution: "Reference © Esri", pane: "overlayPane" }
      ).addTo(mapInstance);
    } else {
      baseTileLayer = L.tileLayer(
        "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        { maxZoom: 19, attribution: "© OpenStreetMap contributors" }
      ).addTo(mapInstance);
    }

    if (baseTileLayer && typeof baseTileLayer.bringToBack === "function") {
      baseTileLayer.bringToBack();
    }

    document.querySelectorAll("#basemapPickerPanel .basemap-option").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.basemap === currentBasemapKey);
    });
  }

  const RMUTK_BOUNDS = L.latLngBounds(
    [13.7112, 100.5335],
    [13.7186, 100.5410]
  );

  function initMap() {
    const mapEl = document.getElementById("map");
    if (!mapEl || !window.L) return;

    mapInstance = L.map("map", {
      minZoom: 16,
      maxZoom: 19,
      maxBounds: RMUTK_BOUNDS,
      maxBoundsViscosity: 1.0,
    });
    mapInstance.fitBounds(RMUTK_BOUNDS, { padding: [8, 8] });
    applyBasemap("osm");

    markerGroup = L.layerGroup().addTo(mapInstance);
    mapInstance.on("popupopen", (e) => {
      state.activePopupHazardId = e.popup?.options?.hazardId ?? null;
    });
    mapInstance.on("popupclose", (e) => {
      if ((e.popup?.options?.hazardId ?? null) === state.activePopupHazardId) {
        state.activePopupHazardId = null;
      }
    });

    trackUserLocation();
    initSensorMapPoints();
  }

  function invalidateMapSize() {
    if (mapInstance) {
      setTimeout(() => mapInstance.invalidateSize(), 120);
    }
  }

  function focusOnMap(lat, lng, hazardId = null) {
    if (hazardId !== null) {
      state.activePopupHazardId = hazardId;
    }
    window.SafeWalkUI?.switchTab("map");
    setTimeout(() => {
      if (!mapInstance) return;
      mapInstance.setView([lat, lng], 18);
      if (markerGroup && hazardId !== null) {
        markerGroup.eachLayer((layer) => {
          if (layer.options?.hazardId !== undefined && String(layer.options.hazardId) === String(hazardId)) {
            layer.openPopup();
          }
        });
      }
    }, 160);
  }

  function createCategoryPinIcon(category, isResolved) {
    const catKey = String(category || "").toLowerCase();
    const iconName = CATEGORY_ICONS[catKey] || (isResolved ? "lucide:check" : "lucide:alert-circle");
    const bg = isResolved ? "#16a34a" : "#dc2626";

    return L.divIcon({
      className: "safewalk-custom-pin",
      html: `<div style="width:32px;height:32px;border-radius:50%;background:${bg};color:#ffffff;display:flex;align-items:center;justify-content:center;border:2.5px solid #ffffff;box-shadow:0 2px 7px rgba(0,0,0,0.35);"><iconify-icon icon="${iconName}" width="16"></iconify-icon></div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
  }

  function getFilteredItems() {
    const nowMs = Date.now();
    return state.allHazards.filter((item) => {
      const st = computeState(item, nowMs);
      if (!st.visibleOnList) return false;

      const matchesStatus =
        state.currentStatusFilter === "resolved"
          ? st.isResolved
          : state.currentStatusFilter === "active"
          ? !st.isResolved
          : true;

      const matchesCategory =
        state.currentTab !== "list" ||
        state.currentCategoryFilter === "all" ||
        String(item.category || "").toLowerCase() === state.currentCategoryFilter;

      return matchesStatus && matchesCategory;
    });
  }

  function getMapPinItems() {
    const nowMs = Date.now();
    const filtered = getFilteredItems();

    if (state.currentStatusFilter !== "all") {
      return filtered;
    }

    return filtered.filter((item) => computeState(item, nowMs).visibleOnMap);
  }

  function buildPinPopupElement(item) {
    const st = computeState(item);
    const reporter = getReporterInfo(item);
    const catKey = String(item.category || "").toLowerCase();
    const catLabel = CATEGORY_LABELS[catKey] || item.category || "จุดเสี่ยง";
    const safeImgUrl = item.image_url ? String(item.image_url).trim() : "";
    const unresCount = Number(item.unresolved_votes ?? 0);
    const resCount = Number(item.resolved_votes ?? 0);
    const myVote = getMyVote(item.id);

    const popupWrap = document.createElement("div");
    popupWrap.className = "pin-popup-box";

    const badgeEl = document.createElement("span");
    badgeEl.className = `source-badge ${reporter.type}`;
    badgeEl.style.marginBottom = "4px";
    badgeEl.innerHTML = `<iconify-icon icon="${reporter.icon}" width="11"></iconify-icon>`;
    const badgeTxt = document.createElement("span");
    badgeTxt.textContent = reporter.label;
    badgeEl.appendChild(badgeTxt);
    popupWrap.appendChild(badgeEl);
    popupWrap.appendChild(document.createElement("br"));

    const titleEl = document.createElement("strong");
    titleEl.className = "pin-popup-title";
    titleEl.textContent = `${catLabel} (${st.isResolved ? "แก้ไขแล้ว" : "กำลังดำเนินการ"})`;
    popupWrap.appendChild(titleEl);

    const timeEl = document.createElement("div");
    timeEl.className = "pin-popup-time";
    timeEl.innerHTML = `<iconify-icon icon="lucide:clock" width="12"></iconify-icon><span>${formatReportedTime(item.created_at)}</span>`;
    popupWrap.appendChild(timeEl);

    const descEl = document.createElement("div");
    descEl.className = "pin-popup-desc";
    descEl.textContent = item.description || catLabel;
    popupWrap.appendChild(descEl);

    if (safeImgUrl) {
      const imgBox = document.createElement("div");
      imgBox.style.marginTop = "8px";
      const imgEl = document.createElement("img");
      imgEl.src = safeImgUrl;
      imgEl.alt = "รูปจุดเสี่ยง";
      imgEl.className = "popup-img";
      imgEl.title = "คลิกเพื่อดูรูปเต็มจอ";
      imgEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        window.SafeWalkUI?.openImageLightbox(safeImgUrl);
      });
      imgEl.addEventListener("error", () => {
        imgBox.style.display = "none";
      });
      imgBox.appendChild(imgEl);
      popupWrap.appendChild(imgBox);
    }

    const footerRow = document.createElement("div");
    footerRow.className = "pin-popup-footer";

    const voteArea = document.createElement("div");
    voteArea.className = "pin-popup-vote-area";

    const voteStack = document.createElement("div");
    voteStack.className = "pin-popup-vote-stack";

    const resBtn = document.createElement("button");
    resBtn.type = "button";
    resBtn.className = `pin-popup-vote-btn resolved ${myVote === "resolved" ? "picked" : ""}`;
    resBtn.innerHTML = `<iconify-icon icon="lucide:check-circle-2" width="16"></iconify-icon><span>แก้ไขแล้ว (${resCount})</span>`;
    resBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      state.activePopupHazardId = item.id;
      voteHazard(item.id, "resolved");
    });

    const unresBtn = document.createElement("button");
    unresBtn.type = "button";
    unresBtn.className = `pin-popup-vote-btn unresolved ${myVote === "unresolved" ? "picked" : ""}`;
    unresBtn.innerHTML = `<iconify-icon icon="lucide:x-circle" width="16"></iconify-icon><span>ยังไม่แก้ไข (${unresCount})</span>`;
    unresBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      state.activePopupHazardId = item.id;
      voteHazard(item.id, "unresolved");
    });

    voteStack.appendChild(resBtn);
    voteStack.appendChild(unresBtn);
    voteArea.appendChild(voteStack);

    if (myVote) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "pin-clear-vote-link";
      clearBtn.textContent = "ล้างโหวต";
      clearBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        state.activePopupHazardId = item.id;
        clearHazardVote(item.id);
      });
      voteArea.appendChild(clearBtn);
    }

    footerRow.appendChild(voteArea);
    popupWrap.appendChild(footerRow);
    return popupWrap;
  }

  function renderMap() {
    if (!mapInstance || !markerGroup) return;
    markerGroup.clearLayers();
    const items = getMapPinItems();
    let markerToReopen = null;

    items.forEach((item) => {
      const lat = Number(item.lat);
      const lng = Number(item.lng);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      const st = computeState(item);
      const catKey = String(item.category || "").toLowerCase();
      const popupWrap = buildPinPopupElement(item);

      const marker = L.marker([lat, lng], {
        icon: createCategoryPinIcon(catKey, st.isResolved),
      });
      marker.bindPopup(popupWrap, { hazardId: item.id });
      markerGroup.addLayer(marker);

      if (state.activePopupHazardId !== null && String(item.id) === String(state.activePopupHazardId)) {
        markerToReopen = marker;
      }
    });

    if (markerToReopen) {
      setTimeout(() => {
        markerToReopen.openPopup();
      }, 30);
    }

    if (items.length > 0 && state.currentStatusFilter !== "all") {
      const bounds = L.latLngBounds(items.map((x) => [Number(x.lat), Number(x.lng)]));
      mapInstance.fitBounds(bounds, { padding: [36, 36], maxZoom: 17 });
    }
  }

  async function voteHazard(hazardId, choice) {
    const key = String(hazardId);
    if (votingInProgress.has(key)) return;

    const target = state.allHazards.find((h) => String(h.id) === key);
    if (!target) return;

    const prevChoice = getMyVote(key);
    if (prevChoice === choice) return;

    votingInProgress.add(key);
    try {
      const db = getDb();
      const voterKey = getVoterKey();

      let nextResolved = Number(target.resolved_votes ?? 0);
      let nextUnresolved = Number(target.unresolved_votes ?? 0);

      if (prevChoice === "resolved") {
        nextResolved = Math.max(0, nextResolved - 1);
      } else if (prevChoice === "unresolved") {
        nextUnresolved = Math.max(0, nextUnresolved - 1);
      }

      if (choice === "resolved") {
        nextResolved += 1;
      } else if (choice === "unresolved") {
        nextUnresolved += 1;
      }

      const nowIso = new Date().toISOString();
      let firstVoteAt = target.first_vote_at || null;
      let resolvedAt = target.resolved_at || null;

      if (choice === "resolved") {
        if (!firstVoteAt) firstVoteAt = nowIso;
        if (nextResolved > nextUnresolved) {
          resolvedAt = nowIso;
        }
      } else if (nextUnresolved >= nextResolved) {
        resolvedAt = null;
      }

      target.resolved_votes = nextResolved;
      target.unresolved_votes = nextUnresolved;
      target.first_vote_at = firstVoteAt;
      target.resolved_at = resolvedAt;

      setMyVote(key, choice);
      window.SafeWalkUI?.refreshAllUI();

      if (db) {
        const voteRes = await db
          .from("hazard_votes")
          .upsert(
            {
              hazard_id: hazardId,
              voter_key: voterKey,
              vote_choice: choice,
            },
            { onConflict: "hazard_id,voter_key" }
          );

        if (voteRes.error) {
          console.error("[SafeWalk vote upsert error]:", voteRes.error);
          showDbNotice(`บันทึกโหวตไม่สำเร็จ: ${voteRes.error.message} (code: ${voteRes.error.code || "-"})`);
          return;
        }

        const updRes = await db
          .from("hazards")
          .update({
            resolved_votes: nextResolved,
            unresolved_votes: nextUnresolved,
            first_vote_at: firstVoteAt,
            resolved_at: resolvedAt,
          })
          .eq("id", hazardId);

        if (updRes.error) {
          console.error("[SafeWalk hazard update error]:", updRes.error);
          showDbNotice(`อัปเดตคะแนนโหวตไม่สำเร็จ: ${updRes.error.message} (code: ${updRes.error.code || "-"})`);
        } else {
          showDbNotice("");
        }
      }
    } finally {
      votingInProgress.delete(key);
    }
  }

  async function clearHazardVote(hazardId) {
    const key = String(hazardId);
    if (votingInProgress.has(key)) return;

    const target = state.allHazards.find((h) => String(h.id) === key);
    if (!target) return;

    const prevChoice = getMyVote(key);
    if (!prevChoice) return;

    votingInProgress.add(key);
    try {
      const db = getDb();
      const voterKey = getVoterKey();

      let nextResolved = Number(target.resolved_votes ?? 0);
      let nextUnresolved = Number(target.unresolved_votes ?? 0);

      if (prevChoice === "resolved") {
        nextResolved = Math.max(0, nextResolved - 1);
      } else if (prevChoice === "unresolved") {
        nextUnresolved = Math.max(0, nextUnresolved - 1);
      }

      const resolvedAt = nextResolved > nextUnresolved ? target.resolved_at || null : null;

      target.resolved_votes = nextResolved;
      target.unresolved_votes = nextUnresolved;
      target.resolved_at = resolvedAt;

      setMyVote(key, null);
      window.SafeWalkUI?.refreshAllUI();

      if (db) {
        const delRes = await db
          .from("hazard_votes")
          .delete()
          .eq("hazard_id", hazardId)
          .eq("voter_key", voterKey);

        if (delRes.error) {
          console.error("[SafeWalk vote delete error]:", delRes.error);
          showDbNotice(`ล้างโหวตไม่สำเร็จ: ${delRes.error.message} (code: ${delRes.error.code || "-"})`);
          return;
        }

        const updRes = await db
          .from("hazards")
          .update({
            resolved_votes: nextResolved,
            unresolved_votes: nextUnresolved,
            resolved_at: resolvedAt,
          })
          .eq("id", hazardId);

        if (updRes.error) {
          console.error("[SafeWalk hazard clear update error]:", updRes.error);
          showDbNotice(`อัปเดตคะแนนหลังล้างโหวตไม่สำเร็จ: ${updRes.error.message} (code: ${updRes.error.code || "-"})`);
        } else {
          showDbNotice("");
        }
      }
    } finally {
      votingInProgress.delete(key);
    }
  }

  async function loadHazardsFromSupabase() {
    const db = getDb();
    if (!db) {
      const msg = "ไม่พบตัวแปร sbClient จาก supabase-config.js";
      console.error("[SafeWalk DB init error]:", msg);
      showDbNotice(msg);
      window.SafeWalkUI?.refreshAllUI();
      return;
    }

    const { data, error } = await db
      .from("hazards")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[SafeWalk loadHazardsFromSupabase error]:", error);
      showDbNotice(`${error.message} (code: ${error.code || "-"}, details: ${error.details || "-"})`);
      window.SafeWalkUI?.refreshAllUI();
      return;
    }

    showDbNotice("");
    if (Array.isArray(data)) {
      state.allHazards = data;
      await syncMyVotesFromDb(db);
      await syncResolvedDecisions();
    }
    window.SafeWalkUI?.refreshAllUI();
    window.SafeWalkUI?.handleUrlTrackingParam();
  }

  function bindBasemapEvents() {
    const basemapBtn = document.getElementById("basemapToggleBtn");
    const basemapPanel = document.getElementById("basemapPickerPanel");

    basemapBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = basemapPanel?.classList.toggle("open");
      basemapBtn.classList.toggle("active", Boolean(isOpen));
    });

    document.querySelectorAll("#basemapPickerPanel .basemap-option").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        applyBasemap(btn.dataset.basemap || "osm");
        basemapPanel?.classList.remove("open");
        basemapBtn?.classList.remove("active");
      });
    });

    document.addEventListener("click", (e) => {
      if (!basemapPanel?.classList.contains("open")) return;
      const wrap = document.querySelector(".map-basemap-control");
      if (wrap && !wrap.contains(e.target)) {
        basemapPanel.classList.remove("open");
        basemapBtn?.classList.remove("active");
      }
    });
  }

  function getSmokeTierStyle(smokeVal) {
    const val = Number(smokeVal ?? 0);
    if (val >= SENSOR_ALERT_THRESHOLD) {
      return {
        tierKey: "red",
        pinBg: "#dc2626",
      };
    }
    if (val >= SENSOR_WARN_THRESHOLD) {
      return {
        tierKey: "yellow",
        pinBg: "#d97706",
      };
    }
    return {
      tierKey: "green",
      pinBg: "#16a34a",
    };
  }

  function isLdrDarkReached(row) {
    if (!row) return false;
    if (typeof row.is_dark === "boolean") {
      return row.is_dark;
    }
    const rawLight = row.light_value;
    if (rawLight === null || rawLight === undefined || Number.isNaN(Number(rawLight))) {
      return false;
    }
    const threshold = Number(window.RMUTK_DARK_THRESHOLD ?? DARK_THRESHOLD);
    return Number(rawLight) >= threshold;
  }

  function buildBulbSvg(isLit) {
    if (isLit) {
      return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;filter:drop-shadow(0 0 2px rgba(234,179,8,0.65));">
        <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.2 1.5 1.3 2.4h5c.1-.9.6-1.8 1.3-2.4A6 6 0 0 0 12 3z" fill="#facc15" stroke="#ca8a04" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
    }
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" style="flex-shrink:0;">
      <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.2 1.5 1.3 2.4h5c.1-.9.6-1.8 1.3-2.4A6 6 0 0 0 12 3z" fill="none" stroke="#9ca3af" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  function createSensorDotIcon(row) {
    const val = Number(row?.smoke_value ?? 0);
    const st = getSmokeTierStyle(val);
    const lit = isLdrDarkReached(row);
    const bulbSvg = buildBulbSvg(lit);

    let smokeContent = `<span>ปกติ</span>`;
    let totalWidth = 82;

    if (st.tierKey === "red") {
      smokeContent = `<iconify-icon icon="lucide:cigarette" width="13"></iconify-icon><span>มีคนสูบบุหรี่</span>`;
      totalWidth = 132;
    } else if (st.tierKey === "yellow") {
      smokeContent = `<span>เฝ้าระวัง</span>`;
      totalWidth = 96;
    }

    const halfW = Math.round(totalWidth / 2);

    return L.divIcon({
      className: "safewalk-sensor-pin",
      html: `
        <div style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;">
          <div class="safewalk-smoke-part" style="height:26px;padding:0 9px;border-radius:999px;background:${st.pinBg};color:#ffffff;font-size:11px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:4px;border:2px solid #ffffff;box-shadow:0 2px 7px rgba(0,0,0,0.35);cursor:pointer;">
            ${smokeContent}
          </div>
          <div class="safewalk-bulb-part" style="width:26px;height:26px;border-radius:50%;background:#ffffff;border:2px solid #e5e7eb;box-shadow:0 2px 6px rgba(0,0,0,0.28);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
            ${bulbSvg}
          </div>
        </div>
      `,
      iconSize: [totalWidth, 26],
      iconAnchor: [halfW, 13],
    });
  }

  function renderSensorPointsOnMap(rows) {
    if (!mapInstance || !window.L) return;
    if (!sensorLayerGroup) {
      sensorLayerGroup = L.layerGroup().addTo(mapInstance);
    }
    sensorLayerGroup.clearLayers();

    if (!Array.isArray(rows) || rows.length === 0) return;

    const latestByDevice = new Map();
    rows.forEach((row) => {
      const dev = String(row.device_id || "ESP32_NODE");
      if (!latestByDevice.has(dev)) {
        latestByDevice.set(dev, row);
      }
    });

    latestByDevice.forEach((row) => {
      const lat = Number(row.latitude);
      const lng = Number(row.longitude);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      const smokeVal = Number(row.smoke_value ?? 0);
      const marker = L.marker([lat, lng], {
        icon: createSensorDotIcon(row),
        zIndexOffset: 500,
      });

      marker.on("click", (ev) => {
        L.DomEvent.stopPropagation(ev);
        const clickedSmoke = ev.originalEvent?.target?.closest?.(".safewalk-smoke-part");
        if (clickedSmoke && typeof window.showBottomSmokeCard === "function") {
          window.showBottomSmokeCard({
            ...row,
            smoke_value: smokeVal,
            time_text: formatReportedTime(row.created_at),
          });
        }
      });

      sensorLayerGroup.addLayer(marker);
    });
  }

  async function initSensorMapPoints() {
    const db = getDb();
    if (!db || !mapInstance) return;

    const { data, error } = await db
      .from("sensor_readings")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) {
      console.warn("[SafeWalk sensor map load error]:", error.message);
      return;
    }

    renderSensorPointsOnMap(data || []);

    if (sensorChannel) {
      db.removeChannel(sensorChannel);
      sensorChannel = null;
    }

    sensorChannel = db
      .channel("safewalk-sensor-map-points")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "sensor_readings",
        },
        async () => {
          const { data: freshRows } = await db
            .from("sensor_readings")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(30);
          renderSensorPointsOnMap(freshRows || []);
        }
      )
      .subscribe();
  }

  window.SafeWalkCore = {
    CATEGORY_LABELS,
    state,
    formatReportedTime,
    getReporterInfo,
    computeState,
    syncResolvedDecisions,
    initMap,
    invalidateMapSize,
    focusOnMap,
    getFilteredItems,
    renderMap,
    loadHazardsFromSupabase,
    bindBasemapEvents,
  };
})();
