(function () {
  const STORAGE_KEY = "safewalk_lang";

  const LANG_LABELS = {
    th: { flagClass: "flag-th", text: "ไทย" },
    en: { flagClass: "flag-en", text: "EN" },
    zh: { flagClass: "flag-zh", text: "中文" }
  };

  const TRANSLATIONS = {
    th: {
      page_title: "RMUTK SafeWalk — แผนที่ทางเดินปลอดภัย มทร.กรุงเทพ",
      brand_sub: "มทร.กรุงเทพ · โหมดติดตามสถานะ",
      theme_dark: "โหมดกลางคืน",
      theme_light: "โหมดสว่าง",
      tab_map: "แผนที่",
      tab_reports: "เรื่องที่คนแจ้งเข้ามา",
      tab_guide: "คู่มือใช้เว็บ",
      basemap_title: "แผนที่พื้นหลัง",
      basemap_osm_name: "OSM ปกติ",
      basemap_osm_sub: "แผนที่ถนนมาตรฐาน",
      basemap_hybrid_name: "ดาวเทียม + ชื่อสถานที่",
      live_sensor_title: "ค่าเซนเซอร์สด (ESP32)",
      waiting_data: "รอรับข้อมูล...",
      track_title: "ติดตามเรื่องที่แจ้งด้วยรหัส",
      track_placeholder: "กรอกรหัส เช่น RMUTK-33C526",
      search_btn: "ค้นหา",
      status_active: "กำลังดำเนินการ",
      status_resolved: "แก้ไขแล้ว",
      cat_all: "ทั้งหมด",
      cat_smoke: "ควันบุหรี่",
      cat_dark: "ไฟทางดับ",
      cat_block: "กีดขวาง",
      cat_other: "อื่นๆ",
      fan_heading: "เลื่อนดูเรื่องที่แจ้ง (ใหม่ → เก่า)",
      guide_line_title: "แจ้งเหตุจุดเสี่ยงใน มทร.กรุงเทพ ผ่าน LINE",
      guide_line_desc: "สามารถแจ้งจุดเสี่ยงบนทางเดินในมหาวิทยาลัยผ่าน LINE Official Account ได้ทันที พร้อมรับรหัสติดตามสถานะบนหน้าเว็บ",
      guide_line_id_label: "LINE ID สำหรับแจ้งเหตุ",
      guide_line_add: "แอดไลน์ @970rwiqv",
      guide_line_steps: "วิธีแจ้งเหตุ: แอดไลน์ @970rwiqv → กดหรือพิมพ์ แจ้งเหตุ → แนบรูปภาพ (หรือกดข้าม) → เลือกหมวดหมู่ → ส่งตำแหน่งที่ตั้ง → รอรับรหัสอ้างอิงเพื่อดูหมุดบนแผนที่",
      guide_map_title: "วิธีใช้งานหน้าแผนที่และรายการ",
<<<<<<< HEAD
      smoke_tier_title: "ระดับสีค่าควันจากเซนเซอร์",
      smoke_green_label: "🟢 เขียว",
      smoke_green_sub: "ปกติ",
      smoke_yellow_label: "🟡 เหลือง",
      smoke_yellow_sub: "เฝ้าระวัง",
      smoke_red_label: "🔴 แดง",
      smoke_red_range: "400 ขึ้นไป",
      smoke_red_sub: "เกินเกณฑ์",
      pin_legend_title: "ความหมายหมุดบนแผนที่",
      pin_red_desc: "● หมุดสีแดง: กำลังดำเนินการ",
      pin_green_desc: "● หมุดสีเขียว: แก้ไขแล้ว",
      pin_blue_desc: "● จุดสีน้ำเงิน: ตำแหน่งของคุณ",
      guide_map_tip: "กดที่หมุดบนแผนที่เพื่อดูเวลาที่แจ้ง โหวตสถานะ หรือกดที่รูปภาพเพื่อขยายดูเต็มจอได้",
=======
>>>>>>> 0357dfad08b0f7eef5f30524bee19d9156c4d1e8
      guide_map_desc: "• หมุดสีแดง คือจุดเสี่ยงที่กำลังดำเนินการ / หมุดสีเขียว คือรายการที่แก้ไขแล้ว / จุดสีน้ำเงิน คือตำแหน่งปัจจุบันของคุณ • กดที่หมุดบนแผนที่เพื่อดูเวลาที่แจ้ง โหวต แก้ไขแล้ว หรือ ยังไม่แก้ไข ได้ • กดที่รูปภาพในการ์ดหรือบนแผนที่เพื่อขยายดูรูปเต็มจอได้",
      guide_emergency_title: "เบอร์สายด่วนกรณีฉุกเฉิน",
      em_191: "เหตุด่วนเหตุร้าย",
      em_1669: "เจ็บป่วยฉุกเฉิน",
      em_199: "ดับเพลิง / กู้ภัย"
    },
    en: {
      page_title: "RMUTK SafeWalk — Campus Safety Map",
      brand_sub: "RMUTK · Live Status Mode",
      theme_dark: "Dark Mode",
      theme_light: "Light Mode",
      tab_map: "Map",
      tab_reports: "Reported Issues",
      tab_guide: "User Guide",
      basemap_title: "Basemap",
      basemap_osm_name: "Standard OSM",
      basemap_osm_sub: "Standard Street Map",
      basemap_hybrid_name: "Satellite + Labels",
      live_sensor_title: "Live Sensor Reading (ESP32)",
      waiting_data: "Waiting for data...",
      track_title: "Track Report by Code",
      track_placeholder: "Enter code e.g. RMUTK-33C526",
      search_btn: "Search",
      status_active: "In Progress",
      status_resolved: "Resolved",
      cat_all: "All",
      cat_smoke: "Cigarette Smoke",
      cat_dark: "Broken Light",
      cat_block: "Obstruction",
      cat_other: "Other",
      fan_heading: "Swipe Reports (Newest → Oldest)",
      guide_line_title: "Report Campus Hazards via LINE",
      guide_line_desc: "Report walkway hazards on campus via our LINE Official Account and get a tracking code to view on the map.",
      guide_line_id_label: "LINE ID for Reporting",
      guide_line_add: "Add LINE @970rwiqv",
      guide_line_steps: "How to report: Add LINE @970rwiqv → Tap/type แจ้งเหตุ → Attach photo (or skip) → Select category → Share location → Receive tracking ID.",
      guide_map_title: "How to Use Map & Reports",
<<<<<<< HEAD
      smoke_tier_title: "Smoke Sensor Color Levels",
      smoke_green_label: "🟢 Green",
      smoke_green_sub: "Normal",
      smoke_yellow_label: "🟡 Yellow",
      smoke_yellow_sub: "Warning",
      smoke_red_label: "🔴 Red",
      smoke_red_range: "400 & above",
      smoke_red_sub: "Above Threshold",
      pin_legend_title: "Map Pin Meanings",
      pin_red_desc: "● Red pin: In Progress",
      pin_green_desc: "● Green pin: Resolved",
      pin_blue_desc: "● Blue dot: Your Location",
      guide_map_tip: "Tap a pin on the map to view report time, vote on status, or tap an image to view full screen.",
=======
>>>>>>> 0357dfad08b0f7eef5f30524bee19d9156c4d1e8
      guide_map_desc: "• Red pins are active hazards / Green pins are resolved / Blue dot is your location • Tap any pin to view report time and vote Resolved or Unresolved • Tap photos to view full-screen.",
      guide_emergency_title: "Emergency Hotlines",
      em_191: "Police / Emergency",
      em_1669: "Medical Emergency",
      em_199: "Fire / Rescue"
    },
    zh: {
      page_title: "RMUTK SafeWalk — 校园安全步行地图",
      brand_sub: "曼谷皇家理工大学 · 实时状态模式",
      theme_dark: "深色模式",
      theme_light: "浅色模式",
      tab_map: "地图",
      tab_reports: "已上报事件",
      tab_guide: "使用指南",
      basemap_title: "底图切换",
      basemap_osm_name: "标准地图",
      basemap_osm_sub: "标准街道地图",
      basemap_hybrid_name: "卫星图 + 地名",
      live_sensor_title: "实时传感器数据 (ESP32)",
      waiting_data: "等待数据中...",
      track_title: "通过编号查询进度",
      track_placeholder: "输入编号 例如 RMUTK-33C526",
      search_btn: "查询",
      status_active: "处理中",
      status_resolved: "已解决",
      cat_all: "全部",
      cat_smoke: "烟雾/吸烟",
      cat_dark: "路灯损坏",
      cat_block: "道路障碍",
      cat_other: "其他",
      fan_heading: "滑动查看上报记录（最新 → 最早）",
      guide_line_title: "通过 LINE 上报校园安全隐患",
      guide_line_desc: "可通过 LINE 官方账号即时上报校园步道隐患，并获取追踪编号在网页地图查看状态。",
      guide_line_id_label: "上报专用 LINE ID",
      guide_line_add: "添加好友 @970rwiqv",
      guide_line_steps: "上报步骤：添加 @970rwiqv → 发送“แจ้งเหตุ” → 上传照片（或跳过） → 选择类别 → 发送位置 → 获取追踪编号。",
      guide_map_title: "地图与列表使用说明",
<<<<<<< HEAD
      smoke_tier_title: "传感器烟雾颜色等级",
      smoke_green_label: "🟢 绿色",
      smoke_green_sub: "正常",
      smoke_yellow_label: "🟡 黄色",
      smoke_yellow_sub: "预警",
      smoke_red_label: "🔴 红色",
      smoke_red_range: "400 以上",
      smoke_red_sub: "超出阈值",
      pin_legend_title: "地图标记说明",
      pin_red_desc: "● 红色标记：处理中",
      pin_green_desc: "● 绿色标记：已解决",
      pin_blue_desc: "● 蓝色圆点：您的位置",
      guide_map_tip: "点击地图上的标记可查看上报时间、投票状态，或点击图片全屏查看。",
=======
>>>>>>> 0357dfad08b0f7eef5f30524bee19d9156c4d1e8
      guide_map_desc: "• 红色标记为处理中的隐患 / 绿色标记为已解决 / 蓝点为您的当前位置 • 点击标记可查看上报时间并投票确认是否已解决 • 点击图片可全屏放大查看。",
      guide_emergency_title: "紧急求助电话",
      em_191: "报警电话",
      em_1669: "医疗急救",
      em_199: "火警 / 救援"
    }
  };

  function getLang() {
    const saved = localStorage.getItem(STORAGE_KEY);
    return TRANSLATIONS[saved] ? saved : "th";
  }

  function t(key) {
    const lang = getLang();
    return (TRANSLATIONS[lang] && TRANSLATIONS[lang][key]) || TRANSLATIONS.th[key] || key;
  }

  function syncLangButton(lang) {
    const meta = LANG_LABELS[lang] || LANG_LABELS.th;
    const flagEl = document.getElementById("langCurrentFlag");
    const labelEl = document.getElementById("langCurrentLabel");
    if (flagEl) flagEl.className = `flag-badge ${meta.flagClass}`;
    if (labelEl) labelEl.textContent = meta.text;
  }

  function applyTranslations() {
    const lang = getLang();
    document.documentElement.lang = lang;
    document.title = t("page_title");
    syncLangButton(lang);

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(key);
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", t(key));
    });

    const themeTextEl = document.getElementById("themeToggleText");
    if (themeTextEl) {
<<<<<<< HEAD
      const isDarkMode =
        document.body.classList.contains("dark-mode") ||
        document.documentElement.getAttribute("data-theme") === "dark";
      themeTextEl.textContent = t(isDarkMode ? "theme_light" : "theme_dark");
=======
      const isLight = document.documentElement.getAttribute("data-theme") === "light";
      themeTextEl.textContent = t(isLight ? "theme_light" : "theme_dark");
>>>>>>> 0357dfad08b0f7eef5f30524bee19d9156c4d1e8
    }

    window.dispatchEvent(new CustomEvent("safewalk:langchange", { detail: { lang } }));
  }

  function setLang(lang) {
    if (!TRANSLATIONS[lang]) return;
    localStorage.setItem(STORAGE_KEY, lang);
    applyTranslations();
  }

  function initI18n() {
    const toggleBtn = document.getElementById("langToggleBtn");
    const menuEl = document.getElementById("langMenu");

    if (toggleBtn && menuEl) {
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        menuEl.classList.toggle("hidden");
      });

      menuEl.querySelectorAll(".lang-option").forEach((opt) => {
        opt.addEventListener("click", (e) => {
          e.stopPropagation();
          const chosen = opt.getAttribute("data-lang");
          setLang(chosen);
          menuEl.classList.add("hidden");
        });
      });

      document.addEventListener("click", () => {
        menuEl.classList.add("hidden");
      });
    }

    applyTranslations();
  }

  window.SafeWalkI18n = { t, getLang, setLang, applyTranslations };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initI18n);
  } else {
    initI18n();
  }
})();