(() => {
  const {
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
  } = window.SafeWalkCore;

  let fanCenterIdx = 0;

  function getFanSlotsForViewport() {
    const w = window.innerWidth || 390;
    if (w >= 1024) {
      return [
        { x: -260, y: 22, rot: -15, scale: 0.85, z: 1, op: 0.72 },
        { x: -135, y: 8,  rot: -8,  scale: 0.92, z: 2, op: 0.9 },
        { x: 0,    y: 0,  rot: 0,   scale: 1,    z: 5, op: 1 },
        { x: 135,  y: 8,  rot: 8,   scale: 0.92, z: 2, op: 0.9 },
        { x: 260,  y: 22, rot: 15,  scale: 0.85, z: 1, op: 0.72 },
      ];
    }
    if (w >= 700) {
      return [
        { x: -195, y: 18, rot: -15, scale: 0.84, z: 1, op: 0.72 },
        { x: -100, y: 8,  rot: -8,  scale: 0.92, z: 2, op: 0.9 },
        { x: 0,    y: 0,  rot: 0,   scale: 1,    z: 5, op: 1 },
        { x: 100,  y: 8,  rot: 8,   scale: 0.92, z: 2, op: 0.9 },
        { x: 195,  y: 18, rot: 15,  scale: 0.84, z: 1, op: 0.72 },
      ];
    }
    return [
      { x: -125, y: 16, rot: -15, scale: 0.82, z: 1, op: 0.72 },
      { x: -64,  y: 8,  rot: -8,  scale: 0.91, z: 2, op: 0.9 },
      { x: 0,    y: 0,  rot: 0,   scale: 1,    z: 5, op: 1 },
      { x: 64,   y: 8,  rot: 8,   scale: 0.91, z: 2, op: 0.9 },
      { x: 125,  y: 16, rot: 15,  scale: 0.82, z: 1, op: 0.72 },
    ];
  }

  function openImageLightbox(url) {
    if (!url) return;
    const overlay = document.getElementById("imageLightbox");
    const img = document.getElementById("lightboxImg");
    if (!overlay || !img) return;
    img.src = url;
    overlay.classList.add("active");
  }

  function closeImageLightbox() {
    const overlay = document.getElementById("imageLightbox");
    const img = document.getElementById("lightboxImg");
    if (overlay) overlay.classList.remove("active");
    if (img) img.src = "";
  }

  function getSortedHazardsNewestToOldest() {
    return [...getFilteredItems()].sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
  }

  function updateSummaryCounts() {
    const nowMs = Date.now();
    let activeCount = 0;
    let resolvedCount = 0;

    state.allHazards.forEach((item) => {
      const st = computeState(item, nowMs);
      if (!st.visibleOnList) return;
      if (st.isResolved) {
        resolvedCount += 1;
      } else {
        activeCount += 1;
      }
    });

    const activeEl = document.getElementById("statActiveNum");
    const resolvedEl = document.getElementById("statResolvedNum");
    const badgeEl = document.getElementById("activeCountBadge");

    if (activeEl) activeEl.textContent = activeCount;
    if (resolvedEl) resolvedEl.textContent = resolvedCount;
    if (badgeEl) badgeEl.textContent = activeCount;

    document
      .getElementById("cardActiveStatus")
      ?.classList.toggle("selected", state.currentStatusFilter === "active");
    document
      .getElementById("cardResolvedStatus")
      ?.classList.toggle("selected", state.currentStatusFilter === "resolved");

    const banner = document.getElementById("activeFilterBanner");
    const label = document.getElementById("activeFilterLabel");
    if (banner && label) {
      const statusText =
        state.currentStatusFilter === "resolved"
          ? "รายการที่แก้ไขแล้ว"
          : state.currentStatusFilter === "active"
          ? "รายการที่กำลังดำเนินการ"
          : "ทั้งหมด";

      const catText =
        state.currentTab === "list" && state.currentCategoryFilter !== "all"
          ? ` · ${CATEGORY_LABELS[state.currentCategoryFilter] || state.currentCategoryFilter}`
          : "";

      const isFiltered =
        state.currentStatusFilter !== "all" ||
        (state.currentTab === "list" && state.currentCategoryFilter !== "all");

      banner.classList.toggle("show", isFiltered);
      label.textContent = `กำลังแสดง: ${statusText}${catText}`;
    }
  }

  function getSlotConfigForCount(totalItems, slotIdx) {
    const slots = getFanSlotsForViewport();
    if (totalItems <= 1) {
      return { x: 0, y: 0, rot: 0, scale: 1, z: 5, op: 1 };
    }
    if (totalItems === 2) {
      return slotIdx === 0
        ? { x: 0, y: 0, rot: 0, scale: 1, z: 5, op: 1 }
        : { x: slots[1].x, y: slots[1].y, rot: slots[1].rot, scale: slots[1].scale, z: 2, op: 0.85 };
    }
    if (totalItems === 3) {
      const pair3 = [
        { x: slots[1].x, y: slots[1].y, rot: slots[1].rot, scale: slots[1].scale, z: 2, op: 0.88 },
        { x: 0,           y: 0,           rot: 0,           scale: 1,              z: 5, op: 1 },
        { x: slots[3].x, y: slots[3].y, rot: slots[3].rot, scale: slots[3].scale, z: 2, op: 0.88 },
      ];
      return pair3[slotIdx] || pair3[1];
    }
    return slots[slotIdx] || slots[2];
  }

  function buildFanCardElement(item, itemIdx, isCenterCard) {
    const st = computeState(item);
    const reporter = getReporterInfo(item);
    const catKey = String(item.category || "").toLowerCase();
    const catTitle = CATEGORY_LABELS[catKey] || item.category || "จุดเสี่ยง";
    const safeImgUrl = item.image_url ? String(item.image_url).trim() : "";
    const hasImage = Boolean(safeImgUrl);

    const card = document.createElement("div");
    card.className = `fan-item-card ${hasImage ? "" : "text-only-card"} ${isCenterCard ? "is-center" : "is-side"}`;
    card.title = isCenterCard ? "คลิกเพื่อดูตำแหน่งบนแผนที่" : "คลิกเพื่อนำมาไว้ตรงกลาง";

    if (hasImage) {
      const img = document.createElement("img");
      img.src = safeImgUrl;
      img.alt = catTitle;
      img.className = "fan-item-top-img";
      img.title = "คลิกเพื่อดูรูปเต็มจอ";
      img.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openImageLightbox(safeImgUrl);
      });
      img.addEventListener("error", () => {
        img.remove();
        card.classList.add("text-only-card");
      });
      card.appendChild(img);
    }

    const body = document.createElement("div");
    body.className = "fan-item-body";

    const topMeta = document.createElement("div");
    topMeta.className = "fan-top-meta";

    const badge = document.createElement("span");
    badge.className = `source-badge ${reporter.type}`;
    badge.innerHTML = `<iconify-icon icon="${reporter.icon}" width="11"></iconify-icon>`;
    const badgeTxt = document.createElement("span");
    badgeTxt.textContent = reporter.label;
    badge.appendChild(badgeTxt);
    topMeta.appendChild(badge);

    const statusMini = document.createElement("span");
    statusMini.className = `status-tag ${st.isResolved ? "resolved" : "unresolved"}`;
    statusMini.textContent = st.isResolved ? "แก้ไขแล้ว" : "กำลังดำเนินการ";
    topMeta.appendChild(statusMini);

    body.appendChild(topMeta);

    const timeRow = document.createElement("div");
    timeRow.className = "fan-time-text";
    timeRow.innerHTML = `<iconify-icon icon="lucide:clock" width="12"></iconify-icon><span>${formatReportedTime(item.created_at)}</span>`;
    body.appendChild(timeRow);

    const title = document.createElement("div");
    title.className = "fan-item-title";
    title.textContent = catTitle;
    body.appendChild(title);

    const desc = document.createElement("div");
    desc.className = "fan-item-desc";
    desc.textContent = item.description || "ไม่ได้ระบุรายละเอียดเพิ่มเติม";
    body.appendChild(desc);

    const footer = document.createElement("div");
    footer.className = "fan-item-footer";
    footer.textContent = st.visibleOnMap ? "กดเพื่อดูบนแผนที่" : "ซ่อนหมุดบนแผนที่แล้ว";
    body.appendChild(footer);

    card.appendChild(body);

    card.addEventListener("click", () => {
      if (itemIdx === fanCenterIdx) {
        focusOnMap(Number(item.lat), Number(item.lng), item.id);
      } else {
        fanCenterIdx = itemIdx;
        renderFanCarousel();
      }
    });

    return card;
  }

  function renderFanCarousel() {
    const section = document.getElementById("fanCarouselSection");
    const deck = document.getElementById("fanDeck");
    const controlsEl = document.getElementById("fanControls");
    const dotsEl = document.getElementById("fanDots");
    const posLabel = document.getElementById("fanPositionLabel");
    if (!section || !deck || !dotsEl || !posLabel) return;

    const items = getSortedHazardsNewestToOldest();
    if (items.length === 0) {
      section.classList.remove("hidden");
      deck.innerHTML = `<div class="fan-empty-note">ไม่มีรายการตามตัวกรองที่เลือก${state.lastDbErrorMsg ? ` (${state.lastDbErrorMsg})` : ""}</div>`;
      dotsEl.innerHTML = "";
      posLabel.textContent = "0 / 0";
      controlsEl?.classList.add("hidden");
      return;
    }

    section.classList.remove("hidden");
    if (fanCenterIdx >= items.length || fanCenterIdx < 0) {
      fanCenterIdx = 0;
    }

    posLabel.textContent =
      items.length > 1
        ? `เรื่องที่ ${fanCenterIdx + 1} / ${items.length}`
        : "เรื่องที่ 1 / 1";

    if (controlsEl) {
      controlsEl.classList.toggle("hidden", items.length <= 1);
    }

    deck.innerHTML = "";

    if (items.length === 1) {
      const card = buildFanCardElement(items[0], 0, true);
      deck.appendChild(card);
      if (window.gsap) {
        gsap.fromTo(
          card,
          { x: 0, y: 0, rotation: 0, scale: 0.96, opacity: 0.7 },
          { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, zIndex: 5, duration: 0.3, ease: "power2.out" }
        );
      } else {
        card.style.transform = "translate(0px, 0px) rotate(0deg) scale(1)";
        card.style.opacity = "1";
        card.style.zIndex = "5";
      }
      dotsEl.innerHTML = "";
      return;
    }

    const slots = getFanSlotsForViewport();
    const visibleCount = Math.min(slots.length, items.length);
    const half = Math.floor(visibleCount / 2);

    for (let s = 0; s < visibleCount; s++) {
      const offsetFromCenter = s - half;
      const itemIdx = (fanCenterIdx + offsetFromCenter + items.length) % items.length;
      const item = items[itemIdx];
      const isCenterCard = offsetFromCenter === 0;
      const card = buildFanCardElement(item, itemIdx, isCenterCard);
      const slotCfg = getSlotConfigForCount(visibleCount, s);
      deck.appendChild(card);

      if (window.gsap) {
        gsap.fromTo(
          card,
          { scale: 0.92, opacity: 0.5 },
          {
            x: slotCfg.x,
            y: slotCfg.y,
            rotation: slotCfg.rot,
            scale: slotCfg.scale,
            opacity: slotCfg.op,
            zIndex: slotCfg.z,
            duration: 0.35,
            ease: "power2.out",
          }
        );
      } else {
        card.style.transform = `translate(${slotCfg.x}px, ${slotCfg.y}px) rotate(${slotCfg.rot}deg) scale(${slotCfg.scale})`;
        card.style.opacity = String(slotCfg.op);
        card.style.zIndex = String(slotCfg.z);
      }
    }

    dotsEl.innerHTML = "";
    const maxDots = Math.min(items.length, 10);
    for (let i = 0; i < maxDots; i++) {
      const dot = document.createElement("span");
      dot.className = `fan-dot ${i === fanCenterIdx % maxDots ? "active" : ""}`;
      dotsEl.appendChild(dot);
    }
  }

  function renderTrackStatus(rawCode) {
    const resultBox = document.getElementById("trackResultBox");
    if (!resultBox) return;

    const code = String(rawCode || "").trim().toUpperCase();
    resultBox.classList.remove("hidden");

    if (!code) {
      resultBox.innerHTML = `<div class="card-sub" style="color:var(--danger);">กรุณากรอกรหัสติดตามเรื่องก่อนครับ</div>`;
      return;
    }

    const item = state.allHazards.find((h) => String(h.id || "").trim().toUpperCase() === code);
    if (!item) {
      resultBox.innerHTML = `<div class="card-sub" style="color:var(--danger);">ไม่พบรหัส <strong>${code}</strong> ในระบบ (หรือรายการอาจถูกลบ/เกิน 7 วันแล้ว)</div>`;
      return;
    }

    const st = computeState(item);
    const catKey = String(item.category || "").toLowerCase();
    const catLabel = CATEGORY_LABELS[catKey] || item.category || "จุดเสี่ยง";
    const resVotes = Number(item.resolved_votes ?? 0);
    const unresVotes = Number(item.unresolved_votes ?? 0);
    const currentStep = st.isResolved ? 3 : 2;

    const stepRowHtml = (stepNum, title, desc) => {
      const done = currentStep >= stepNum;
      const isCurrent = currentStep === stepNum;
      const dotColor = done ? "var(--primary)" : "var(--border)";
      return `
        <div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:8px;opacity:${done ? "1" : "0.55"};">
          <div style="width:22px;height:22px;border-radius:50%;background:${dotColor};color:#ffffff;font-size:11px;font-weight:800;display:grid;place-items:center;flex-shrink:0;margin-top:1px;">
            ${done && !isCurrent ? "✓" : stepNum}
          </div>
          <div style="min-width:0;">
            <div style="font-size:13px;font-weight:800;color:${isCurrent ? "var(--primary)" : "var(--text)"};">${title}</div>
            <div class="card-sub">${desc}</div>
          </div>
        </div>
      `;
    };

    resultBox.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <strong style="font-size:14px;">รหัส ${item.id} · ${catLabel}</strong>
        <span class="status-tag ${st.isResolved ? "resolved" : "unresolved"}">
          ${st.isResolved ? "ขั้นที่ 3: แก้ไขแล้ว" : "ขั้นที่ 2: กำลังดำเนินการ"}
        </span>
      </div>
      ${stepRowHtml(1, "ขั้นที่ 1: รับเรื่องเข้าระบบแล้ว", `${formatReportedTime(item.created_at)} · ${item.description || "-"}`)}
      ${stepRowHtml(2, "ขั้นที่ 2: กำลังดำเนินการ / ตรวจสอบพื้นที่", `ผลโหวตจากผู้ใช้งาน: แก้ไขแล้ว ${resVotes} · ยังไม่แก้ไข ${unresVotes}`)}
      ${stepRowHtml(3, "ขั้นที่ 3: แก้ไขเรียบร้อยแล้ว", st.isResolved ? "ยืนยันการแก้ไขปัญหาเรียบร้อยแล้ว" : "รอการยืนยันหรือโหวตว่าแก้ไขแล้ว")}
      <button type="button" id="trackFocusMapBtn" style="margin-top:4px;background:var(--surface);color:var(--primary);border:1.5px solid var(--primary);border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
        <iconify-icon icon="lucide:map-pin" width="13"></iconify-icon>
        <span>ดูตำแหน่งบนแผนที่</span>
      </button>
    `;

    document.getElementById("trackFocusMapBtn")?.addEventListener("click", () => {
      focusOnMap(Number(item.lat), Number(item.lng), item.id);
    });
  }

  function handleUrlTrackingParam() {
    const urlId = new URLSearchParams(window.location.search).get("id");
    if (urlId) {
      const inputEl = document.getElementById("trackCodeInput");
      if (inputEl) inputEl.value = urlId;
      switchTab("list");
      renderTrackStatus(urlId);
    }
  }

  function refreshAllUI() {
    updateSummaryCounts();
    renderMap();
    renderFanCarousel();
  }

  function switchTab(tabName) {
    state.currentTab = tabName;
    document.getElementById("mapSection")?.classList.toggle("hidden", tabName !== "map");
    document.getElementById("listSection")?.classList.toggle("hidden", tabName !== "list");
    document.getElementById("guideSection")?.classList.toggle("hidden", tabName !== "guide");

    document.getElementById("tabMapBtn")?.classList.toggle("active", tabName === "map");
    document.getElementById("tabListBtn")?.classList.toggle("active", tabName === "list");
    document.getElementById("tabGuideBtn")?.classList.toggle("active", tabName === "guide");

    refreshAllUI();

    if (tabName === "map") {
      invalidateMapSize();
    }
  }

  function bindEvents() {
    document.getElementById("lightboxCloseBtn")?.addEventListener("click", closeImageLightbox);
    document.getElementById("imageLightbox")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeImageLightbox();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeImageLightbox();
    });

    document.getElementById("tabMapBtn")?.addEventListener("click", () => {
      state.currentStatusFilter = "all";
      switchTab("map");
    });
    document.getElementById("tabListBtn")?.addEventListener("click", () => switchTab("list"));
    document.getElementById("tabGuideBtn")?.addEventListener("click", () => switchTab("guide"));

    document.getElementById("trackCodeBtn")?.addEventListener("click", () => {
      renderTrackStatus(document.getElementById("trackCodeInput")?.value);
    });

    document.getElementById("trackCodeInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        renderTrackStatus(e.target.value);
      }
    });

    bindBasemapEvents();

    document.getElementById("cardActiveStatus")?.addEventListener("click", () => {
      state.currentStatusFilter = state.currentStatusFilter === "active" ? "all" : "active";
      fanCenterIdx = 0;
      switchTab("map");
      refreshAllUI();
    });

    document.getElementById("cardResolvedStatus")?.addEventListener("click", () => {
      state.currentStatusFilter = state.currentStatusFilter === "resolved" ? "all" : "resolved";
      fanCenterIdx = 0;
      switchTab("map");
      refreshAllUI();
    });

    document.querySelectorAll("#categoryFilterBar .cat-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        document
          .querySelectorAll("#categoryFilterBar .cat-chip")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.currentCategoryFilter = btn.dataset.category || "all";
        fanCenterIdx = 0;
        refreshAllUI();
      });
    });

    document.getElementById("resetFilterBtn")?.addEventListener("click", () => {
      state.currentStatusFilter = "all";
      state.currentCategoryFilter = "all";
      fanCenterIdx = 0;
      document.querySelectorAll("#categoryFilterBar .cat-chip").forEach((b) => {
        b.classList.toggle("active", b.dataset.category === "all");
      });
      refreshAllUI();
    });

    document.getElementById("fanPrevOlderBtn")?.addEventListener("click", () => {
      const items = getSortedHazardsNewestToOldest();
      if (items.length <= 1) return;
      fanCenterIdx = (fanCenterIdx - 1 + items.length) % items.length;
      renderFanCarousel();
    });

    document.getElementById("fanNextNewerBtn")?.addEventListener("click", () => {
      const items = getSortedHazardsNewestToOldest();
      if (items.length <= 1) return;
      fanCenterIdx = (fanCenterIdx + 1) % items.length;
      renderFanCarousel();
    });

    document.getElementById("themeToggleBtn")?.addEventListener("click", () => {
      const isDark = document.body.classList.toggle("dark-mode");
      const iconEl = document.getElementById("themeToggleIcon");
      const textEl = document.getElementById("themeToggleText");
      if (iconEl) iconEl.setAttribute("icon", isDark ? "lucide:sun" : "lucide:moon");
      if (textEl) textEl.textContent = isDark ? "โหมดสว่าง" : "โหมดกลางคืน";
    });

    window.addEventListener("resize", () => {
      if (state.currentTab === "list") {
        renderFanCarousel();
      }
    });
  }

  window.SafeWalkUI = {
    openImageLightbox,
    switchTab,
    refreshAllUI,
    handleUrlTrackingParam,
  };

  initMap();
  bindEvents();
  loadHazardsFromSupabase();
  setInterval(() => {
    syncResolvedDecisions().then(refreshAllUI);
  }, 20000);
  function renderSensorReading(row) {
    if (!row) return;
    const valEl = document.getElementById("liveSmokeValue");
    const metaEl = document.getElementById("liveSensorMeta");
    const val = row.smoke_value ?? "--";
    const dev = row.device_id || "ESP32";
    const timeText = formatReportedTime
      ? formatReportedTime(row.created_at)
      : (row.created_at || "");

    if (valEl) valEl.textContent = String(val);
    if (metaEl) metaEl.textContent = `${dev} · ${timeText}`;
  }

  async function startSensorLiveView() {
    const db =
      (typeof sbClient !== "undefined" && sbClient) ||
      window.sbClient ||
      window.supabaseClient ||
      null;
    if (!db) {
      console.warn("[SafeWalk sensor] ไม่พบ sbClient");
      return;
    }

    const { data, error } = await db
      .from("sensor_readings")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      console.warn("[SafeWalk sensor load error]:", error.message);
    } else if (Array.isArray(data) && data[0]) {
      renderSensorReading(data[0]);
    }

    db.channel("safewalk-sensor-readings-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "sensor_readings" },
        (payload) => {
          if (payload?.new) renderSensorReading(payload.new);
        }
      )
      .subscribe();
  }

  startSensorLiveView();
})();
