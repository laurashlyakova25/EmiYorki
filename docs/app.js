(() => {
  "use strict";

  const CATEGORIES = [
    { id: "health", label: "Здоровье", icon: "🩺", cls: "cat-health" },
    { id: "feeding", label: "Кормление", icon: "🥣", cls: "cat-feeding" },
    { id: "walk", label: "Прогулка", icon: "🐾", cls: "cat-walk" },
    { id: "care", label: "Уход", icon: "🪮", cls: "cat-care" },
    { id: "behavior", label: "Поведение", icon: "💛", cls: "cat-behavior" },
    { id: "event", label: "Событие", icon: "🎉", cls: "cat-event" },
    { id: "note", label: "Заметка", icon: "📝", cls: "cat-note" },
  ];

  const REMINDER_TYPES = [
    { id: "medicine", label: "Лекарство", icon: "💊" },
    { id: "vaccine", label: "Прививка", icon: "💉" },
    { id: "treatment", label: "Обработка", icon: "🛡️" },
    { id: "vet", label: "Ветеринар", icon: "🏥" },
    { id: "other", label: "Другое", icon: "🔔" },
  ];

  const RECURRENCE_LABELS = {
    none: "Разово",
    daily: "Ежедневно",
    weekly: "Раз в неделю",
    monthly: "Раз в месяц",
    yearly: "Раз в год",
  };

  let fbAuth = null;
  let fbDb = null;

  const state = {
    firebaseReady: false,
    user: null,
    diaries: [],
    activeDiaryId: null,
    activeDiary: null,
    pets: [],
    entries: [],
    reminders: [],
    weightLogs: [],
    activeTab: "home",
    authMode: "login",
    isLoading: false,
    hasPendingWrites: false,
    fromCache: false,
    simulatedOffline: false,
    browserOffline: !navigator.onLine,
    networkError: null,
    pendingOps: [],
    pendingInviteToken: null,
    invitePreview: null,
    activeConflict: null,
    // Firestore unsubscribe handles
    unsubDiaries: null,
    unsubDiaryDetail: [],
    // Filters
    feedSearch: "",
    feedCategory: "all",
    feedDatePreset: "all",
    feedDateFrom: "",
    feedDateTo: "",
    feedingDate: "",
    remFilter: "upcoming",
    // Modals
    entryPhotos: [],
    petAvatarData: "",
    lastInviteUrl: "",
  };

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function friendlyAuthError(err) {
    const code = err?.code || "";
    if (code === "auth/operation-not-allowed") {
      return "Вход по почте и паролю пока выключен в Firebase (включите Email/Password в Authentication → Sign-in method).";
    }
    if (code === "auth/popup-closed-by-user") {
      if (window.navigator.standalone) {
        return "Внутри иконки на экране «Домой» iPhone блокирует окно Google. Войдите по почте и паролю ниже (один раз).";
      }
      return "Окно входа Google закрылось до завершения. Откройте ссылку в обычном Safari (не из Telegram) или войдите по почте ниже.";
    }
    if (code === "auth/unauthorized-domain") {
      return "Добавьте ваш домен (laurashlyakova25.github.io) в Firebase → Authentication → Settings → Authorized domains.";
    }
    if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
      return "Неверная почта или пароль. Если вы здесь впервые — переключитесь на «Создать аккаунт».";
    }
    if (code === "auth/email-already-in-use") {
      return "Эта почта уже зарегистрирована — выберите вкладку «Войти».";
    }
    if (code === "auth/weak-password") {
      return "Пароль должен быть не короче 6 символов.";
    }
    return err?.message || "Ошибка входа";
  }

  function showToast(message, kind = "ok") {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  function isOffline() {
    return state.simulatedOffline || state.browserOffline || !navigator.onLine;
  }

  function genId(prefix = "id") {
    if (window.crypto && crypto.randomUUID) {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function nowIso() {
    return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function toLocalInputValue(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function localInputToIso(val) {
    if (!val) return nowIso();
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return nowIso();
    return d.toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  function formatTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function formatDateShort(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const k = dayKey(d);
    const time = formatTime(isoStr);
    if (k === dayKey(now)) return `сегодня в ${time}`;
    if (k === dayKey(yest)) return `вчера в ${time}`;
    return `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })} в ${time}`;
  }

  function dayKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function formatDayHeading(isoStr) {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "Дата";
    const now = new Date();
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const k = dayKey(d);
    if (k === dayKey(now)) return "Сегодня";
    if (k === dayKey(yest)) return "Вчера";
    return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  }

  function getSelectedFeedingDate() {
    if (!state.feedingDate) state.feedingDate = dayKey(new Date());
    return state.feedingDate;
  }

  function shiftDateStr(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d + deltaDays);
    return dayKey(dt);
  }

  function formatFeedingDayTitle(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const now = new Date();
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const short = dt.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
    if (dateStr === dayKey(now)) return `Сегодня, ${short}`;
    if (dateStr === dayKey(yest)) return `Вчера, ${short}`;
    return dt.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  }

  function formatFeedingChipLabel(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const now = new Date();
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (dateStr === dayKey(now)) return "Сегодня";
    if (dateStr === dayKey(yest)) return "Вчера";
    return dt.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  }

  function pluralizeFeedings(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return `${n} кормление`;
    if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return `${n} кормления`;
    return `${n} кормлений`;
  }

  function formatAge(birthDateStr) {
    if (!birthDateStr) return null;
    const b = new Date(birthDateStr);
    if (Number.isNaN(b.getTime())) return null;
    const now = new Date();
    let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
    if (now.getDate() < b.getDate()) months -= 1;
    if (months < 0) return null;
    const years = Math.floor(months / 12);
    const remMonths = months % 12;
    const yearWord = (y) => {
      if (y % 10 === 1 && y % 100 !== 11) return "год";
      if ([2, 3, 4].includes(y % 10) && ![12, 13, 14].includes(y % 100)) return "года";
      return "лет";
    };
    if (years === 0) return `${remMonths} мес.`;
    if (remMonths === 0) return `${years} ${yearWord(years)}`;
    return `${years} ${yearWord(years)} ${remMonths} мес.`;
  }

  function getCategoryInfo(id) {
    return CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
  }

  function getReminderTypeInfo(id) {
    return REMINDER_TYPES.find((t) => t.id === id) || REMINDER_TYPES[REMINDER_TYPES.length - 1];
  }

  function getActivePet() {
    return state.pets[0] || null;
  }

  function getUserDisplayName(user) {
    if (!user) return "Участник";
    return user.displayName || (user.email ? user.email.split("@")[0] : "Участник");
  }

  function getBaseAppUrl() {
    return `${window.location.origin}${window.location.pathname}`;
  }

  // ---------------- FIREBASE CONFIG & INIT ----------------

  function getFirebaseConfig() {
    try {
      const override = localStorage.getItem("pet_diary_fb_override");
      if (override) {
        const parsed = JSON.parse(override);
        if (parsed && parsed.apiKey && parsed.projectId) return parsed;
      }
    } catch {
      // Ignore invalid override
    }
    const cfg = window.PET_DIARY_FIREBASE_CONFIG;
    if (cfg && cfg.apiKey && cfg.apiKey !== "YOUR_API_KEY" && cfg.projectId !== "YOUR_PROJECT_ID") {
      return cfg;
    }
    return null;
  }

  function parseFirebaseConfigInput(rawText) {
    const trimmed = (rawText || "").trim();
    if (!trimmed) throw new Error("Вставьте настройки firebaseConfig");
    try {
      return JSON.parse(trimmed);
    } catch {
      // Allow JS object syntax copied directly from Firebase Console
      const match = trimmed.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("Не удалось распознать объект конфигурации");
      const jsonish = match[0]
        .replace(/\/\/.*$/gm, "")
        .replace(/([a-zA-Z0-9_]+)\s*:/g, '"$1":')
        .replace(/'/g, '"')
        .replace(/,\s*}/g, "}");
      return JSON.parse(jsonish);
    }
  }

  async function initFirebase() {
    const cfg = getFirebaseConfig();
    if (!cfg || !window.firebase) {
      state.firebaseReady = false;
      return false;
    }
    if (!firebase.apps.length) {
      firebase.initializeApp(cfg);
    }
    fbAuth = firebase.auth();
    fbDb = firebase.firestore();

    try {
      await fbDb.enablePersistence({ synchronizeTabs: true });
    } catch {
      // Multi-tab or private mode fallback; Firestore still works online
    }
    state.firebaseReady = true;
    return true;
  }

  // ---------------- OFFLINE QUEUE (FOR VERSIONED CONFLICT CHECKS) ----------------

  function opsKey(diaryId) {
    const uid = state.user?.uid || "anon";
    return `pet_diary_fb_ops_${uid}_${diaryId}`;
  }

  function loadPendingOps(diaryId) {
    if (!diaryId) return [];
    try {
      const raw = localStorage.getItem(opsKey(diaryId));
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function savePendingOps(diaryId, ops) {
    state.pendingOps = ops;
    if (diaryId) {
      try {
        localStorage.setItem(opsKey(diaryId), JSON.stringify(ops));
      } catch {
        // Ignore storage quota errors
      }
    }
    updateSyncUI();
  }

  // ---------------- PHOTO COMPRESSION (STORED IN FIRESTORE) ----------------

  function compressImageFile(file, maxDim = 760, quality = 0.68) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Файл не является изображением"));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------------- REALTIME SUBSCRIPTIONS ----------------

  function unsubscribeAll() {
    if (state.unsubDiaries) {
      state.unsubDiaries();
      state.unsubDiaries = null;
    }
    unsubscribeDiaryDetails();
  }

  function unsubscribeDiaryDetails() {
    for (const unsub of state.unsubDiaryDetail) {
      try {
        unsub();
      } catch {
        // Ignore
      }
    }
    state.unsubDiaryDetail = [];
  }

  function subscribeUserDiaries(uid) {
    unsubscribeAll();
    state.isLoading = true;
    renderLoadingState();

    state.unsubDiaries = fbDb
      .collection("diaries")
      .where("memberIds", "array-contains", uid)
      .onSnapshot(
        (snap) => {
          state.networkError = null;
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          list.sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
          state.diaries = list;

          const savedId = localStorage.getItem(`pet_diary_active_${uid}`);
          if (
            !state.activeDiaryId ||
            !list.some((d) => d.id === state.activeDiaryId)
          ) {
            state.activeDiaryId =
              list.find((d) => d.id === savedId)?.id || list[0]?.id || null;
          }

          if (state.activeDiaryId) {
            subscribeActiveDiary(state.activeDiaryId);
          } else {
            unsubscribeDiaryDetails();
            state.activeDiary = null;
            state.pets = [];
            state.entries = [];
            state.reminders = [];
            state.weightLogs = [];
            state.isLoading = false;
            renderApp();
          }
        },
        (err) => {
          state.isLoading = false;
          state.networkError = err.message;
          updateSyncUI();
          renderApp();
        }
      );
  }

  function subscribeActiveDiary(diaryId) {
    unsubscribeDiaryDetails();
    if (!diaryId || !state.user) return;

    localStorage.setItem(`pet_diary_active_${state.user.uid}`, diaryId);
    state.pendingOps = loadPendingOps(diaryId);

    const diaryRef = fbDb.collection("diaries").doc(diaryId);

    const u0 = diaryRef.onSnapshot((doc) => {
      state.activeDiary = doc.exists ? { id: doc.id, ...doc.data() } : null;
      state.isLoading = false;
      renderApp();
    });

    const u1 = diaryRef.collection("pets").onSnapshot((snap) => {
      state.pets = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        _pending: d.metadata.hasPendingWrites,
      }));
      renderApp();
    });

    const u2 = diaryRef.collection("entries").onSnapshot((snap) => {
      state.hasPendingWrites = snap.metadata.hasPendingWrites;
      state.fromCache = snap.metadata.fromCache;
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...d.data(),
          _pending: d.metadata.hasPendingWrites,
        }))
        .filter((e) => !e.deleted_at);
      items.sort((a, b) => (b.entry_at || "").localeCompare(a.entry_at || ""));
      state.entries = applyPendingOpsToList(items, "entry");
      updateSyncUI();
      renderApp();
    });

    const u3 = diaryRef.collection("reminders").onSnapshot((snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...d.data(),
          _pending: d.metadata.hasPendingWrites,
        }))
        .filter((r) => !r.deleted_at);
      items.sort((a, b) => {
        if (Boolean(a.is_completed) !== Boolean(b.is_completed)) {
          return a.is_completed ? 1 : -1;
        }
        return (a.due_at || "").localeCompare(b.due_at || "");
      });
      state.reminders = applyPendingOpsToList(items, "reminder");
      renderApp();
    });

    const u4 = diaryRef.collection("weight_logs").onSnapshot((snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        _pending: d.metadata.hasPendingWrites,
      }));
      items.sort((a, b) => (a.measured_at || "").localeCompare(b.measured_at || ""));
      state.weightLogs = items;
      renderApp();
    });

    state.unsubDiaryDetail = [u0, u1, u2, u3, u4];
  }

  function applyPendingOpsToList(items, kindPrefix) {
    if (!state.pendingOps || state.pendingOps.length === 0) return items;
    let list = [...items];
    for (const op of state.pendingOps) {
      if (op.kind === `${kindPrefix}_update`) {
        list = list.map((it) =>
          it.id === op.targetId ? { ...it, ...op.payload, _pending: true } : it
        );
      } else if (op.kind === `${kindPrefix}_delete`) {
        list = list.filter((it) => it.id !== op.targetId);
      }
    }
    return list;
  }

  // ---------------- VERSIONED TRANSACTIONS & CONFLICT PROTECTION ----------------

  class ConflictError extends Error {
    constructor(message, serverRecord) {
      super(message);
      this.serverRecord = serverRecord;
    }
  }

  async function runVersionedUpdate(collectionName, docId, payload, baseVersion, forceOverwrite = false) {
    const diaryId = state.activeDiaryId;
    const ref = fbDb.collection("diaries").doc(diaryId).collection(collectionName).doc(docId);

    await fbDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().deleted_at) {
        throw new Error("Запись была удалена другим участником");
      }
      const current = { id: snap.id, ...snap.data() };
      if (!forceOverwrite && baseVersion != null && current.version !== baseVersion) {
        throw new ConflictError("Запись изменена другим участником", current);
      }
      tx.update(ref, {
        ...payload,
        version: (current.version || 1) + 1,
        updated_by: state.user.uid,
        updated_by_name: getUserDisplayName(state.user),
        updated_at: nowIso(),
      });
    });
  }

  async function runVersionedDelete(collectionName, docId, baseVersion, forceOverwrite = false) {
    const diaryId = state.activeDiaryId;
    const ref = fbDb.collection("diaries").doc(diaryId).collection(collectionName).doc(docId);

    await fbDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().deleted_at) return;
      const current = { id: snap.id, ...snap.data() };
      if (!forceOverwrite && baseVersion != null && current.version !== baseVersion) {
        throw new ConflictError("Запись изменена другим участником перед удалением", current);
      }
      tx.update(ref, {
        deleted_at: nowIso(),
        version: (current.version || 1) + 1,
        updated_by: state.user.uid,
        updated_by_name: getUserDisplayName(state.user),
        updated_at: nowIso(),
      });
    });
  }

  async function executeOrQueueVersionedOp(op) {
    const diaryId = state.activeDiaryId;
    if (!diaryId) return;

    if (isOffline()) {
      const next = [...state.pendingOps, op];
      savePendingOps(diaryId, next);
      // Re-render locally immediately
      if (op.kind.startsWith("entry_")) {
        state.entries = applyPendingOpsToList(state.entries, "entry");
      } else if (op.kind.startsWith("reminder_")) {
        state.reminders = applyPendingOpsToList(state.reminders, "reminder");
      } else if (op.kind === "pet_update") {
        state.pets = state.pets.map((p) => (p.id === op.targetId ? { ...p, ...op.payload, _pending: true } : p));
      }
      renderApp();
      showToast("Сохранено на устройстве (офлайн)", "warn");
      return;
    }

    try {
      await executeVersionedOp(op);
      showToast("Изменения синхронизированы", "ok");
    } catch (err) {
      if (err instanceof ConflictError) {
        openConflictModal(op, err.serverRecord);
      } else if (!navigator.onLine) {
        savePendingOps(diaryId, [...state.pendingOps, op]);
        showToast("Нет сети — сохранено в очередь", "warn");
      } else {
        showToast(err.message, "err");
      }
    }
  }

  async function executeVersionedOp(op) {
    const force = Boolean(op.force_overwrite);
    if (op.kind === "entry_update") {
      await runVersionedUpdate("entries", op.targetId, op.payload, op.base_version, force);
      if (op.payload.weight_kg != null) {
        await syncWeightFromEntry(op.targetId, op.payload);
      }
    } else if (op.kind === "entry_delete") {
      await runVersionedDelete("entries", op.targetId, op.base_version, force);
    } else if (op.kind === "reminder_update") {
      await runVersionedUpdate("reminders", op.targetId, op.payload, op.base_version, force);
    } else if (op.kind === "reminder_delete") {
      await runVersionedDelete("reminders", op.targetId, op.base_version, force);
    } else if (op.kind === "pet_update") {
      await runVersionedUpdate("pets", op.targetId, op.payload, op.base_version, force);
    }
  }

  async function flushPendingOps() {
    const diaryId = state.activeDiaryId;
    if (!diaryId || isOffline() || state.pendingOps.length === 0 || state.activeConflict) return;

    const queue = [...state.pendingOps];
    let doneCount = 0;

    while (queue.length > 0) {
      const op = queue[0];
      try {
        await executeVersionedOp(op);
        queue.shift();
        doneCount += 1;
        savePendingOps(diaryId, queue);
      } catch (err) {
        if (err instanceof ConflictError) {
          savePendingOps(diaryId, queue);
          openConflictModal(op, err.serverRecord);
          return;
        }
        queue.shift();
        savePendingOps(diaryId, queue);
        showToast(`Не удалось применить изменение: ${err.message}`, "err");
      }
    }
    if (doneCount > 0) {
      showToast(`Синхронизировано отложенных правок: ${doneCount}`, "ok");
    }
  }

  // ---------------- CONFLICT RESOLUTION MODAL ----------------

  function openConflictModal(op, serverRecord) {
    state.activeConflict = { op, serverRecord };
    const cmp = $("conflict-comparison");
    const actions = $("conflict-actions");
    const sr = serverRecord || {};
    const lp = op.payload || {};
    const canMergeText = op.kind === "entry_update";

    let serverHtml = "";
    let localHtml = "";

    if (op.kind === "entry_update" || op.kind === "entry_delete") {
      serverHtml = `
        <div class="conflict-box server">
          <h4>Версия в облаке (${esc(sr.updated_by_name || "Участник")} • ${formatDateTime(sr.updated_at)})</h4>
          <p><strong>${esc(sr.title || "Без заголовка")}</strong></p>
          <p>${esc(sr.content || "")}</p>
        </div>
      `;
      localHtml = `
        <div class="conflict-box local">
          <h4>Ваша локальная версия</h4>
          ${
            op.kind === "entry_delete"
              ? "<p><em>Вы удалили эту запись</em></p>"
              : `<p><strong>${esc(lp.title || "Без заголовка")}</strong></p><p>${esc(lp.content || "")}</p>`
          }
        </div>
      `;
    } else if (op.kind === "pet_update") {
      serverHtml = `
        <div class="conflict-box server">
          <h4>В облаке (${esc(sr.updated_by_name || "Участник")})</h4>
          <p><strong>${esc(sr.name)}</strong>, вес: ${sr.weight_kg ?? "—"} кг</p>
          <p>${esc(sr.features || "")}</p>
        </div>
      `;
      localHtml = `
        <div class="conflict-box local">
          <h4>Ваша версия</h4>
          <p><strong>${esc(lp.name)}</strong>, вес: ${lp.weight_kg ?? "—"} кг</p>
          <p>${esc(lp.features || "")}</p>
        </div>
      `;
    } else {
      serverHtml = `
        <div class="conflict-box server">
          <h4>В облаке (${esc(sr.updated_by_name || "Участник")})</h4>
          <p><strong>${esc(sr.title || "")}</strong></p>
          <p>${esc(sr.notes || "")}</p>
        </div>
      `;
      localHtml = `
        <div class="conflict-box local">
          <h4>Ваша версия</h4>
          <p><strong>${esc(lp.title || "")}</strong></p>
          <p>${esc(lp.notes || "")}</p>
        </div>
      `;
    }

    cmp.innerHTML = serverHtml + localHtml;
    actions.innerHTML = "";

    const keepLocalBtn = document.createElement("button");
    keepLocalBtn.className = "btn btn-primary";
    keepLocalBtn.textContent = "Оставить мою версию";
    keepLocalBtn.onclick = () => resolveConflict("keep_local");
    actions.appendChild(keepLocalBtn);

    if (canMergeText) {
      const mergeBtn = document.createElement("button");
      mergeBtn.className = "btn btn-sage";
      mergeBtn.textContent = "Объединить оба текста";
      mergeBtn.onclick = () => resolveConflict("merge");
      actions.appendChild(mergeBtn);
    }

    const keepServerBtn = document.createElement("button");
    keepServerBtn.className = "btn btn-outline";
    keepServerBtn.textContent = "Принять версию из облака";
    keepServerBtn.onclick = () => resolveConflict("keep_server");
    actions.appendChild(keepServerBtn);

    $("conflict-modal").classList.remove("hidden");
  }

  async function resolveConflict(choice) {
    const ctx = state.activeConflict;
    if (!ctx) return;
    const { op, serverRecord } = ctx;
    const diaryId = state.activeDiaryId;

    $("conflict-modal").classList.add("hidden");
    state.activeConflict = null;

    const removeOp = () => {
      const remaining = state.pendingOps.filter((o) => o !== op && o.opId !== op.opId);
      savePendingOps(diaryId, remaining);
    };

    if (choice === "keep_server") {
      removeOp();
      showToast("Принята актуальная версия", "ok");
      return;
    }

    const updatedOp = { ...op, payload: { ...(op.payload || {}) }, force_overwrite: true };
    if (choice === "merge" && serverRecord) {
      const sText = (serverRecord.content || "").trim();
      const lText = (updatedOp.payload.content || "").trim();
      if (sText && lText && sText !== lText) {
        updatedOp.payload.content = `${sText}\n\n— Дополнение (${getUserDisplayName(state.user)}):\n${lText}`;
      }
      const sPhotos = serverRecord.photos || [];
      const lPhotos = updatedOp.payload.photos || [];
      updatedOp.payload.photos = Array.from(new Set([...sPhotos, ...lPhotos])).slice(0, 4);
    }

    try {
      await executeVersionedOp(updatedOp);
      removeOp();
      showToast("Конфликт успешно решён", "ok");
      await flushPendingOps();
    } catch (err) {
      showToast(err.message, "err");
    }
  }

  // ---------------- SYNC STATUS UI ----------------

  function updateSyncUI() {
    const pill = $("sync-pill");
    const pillText = $("sync-pill-text");
    const banner = $("status-banner");
    const bannerTitle = $("status-banner-title");
    const bannerDesc = $("status-banner-desc");
    if (!pill) return;

    const pendingCount = state.pendingOps.length + (state.hasPendingWrites ? 1 : 0);
    pill.className = "sync-pill";

    if (isOffline()) {
      pill.classList.add("sync-offline");
      pillText.textContent = pendingCount ? `Офлайн • ${pendingCount}` : "Офлайн";
      banner.className = "status-banner";
      bannerTitle.textContent = state.simulatedOffline
        ? "Включён режим без интернета"
        : "Нет подключения к интернету";
      bannerDesc.textContent =
        "Записи сохраняются на телефоне и отправятся автоматически, когда появится связь.";
    } else if (state.networkError) {
      pill.classList.add("sync-error");
      pillText.textContent = "Ошибка доступа";
      banner.className = "status-banner error";
      bannerTitle.textContent = "Проблема синхронизации";
      bannerDesc.textContent = state.networkError;
    } else if (pendingCount > 0) {
      pill.classList.add("sync-busy");
      pillText.textContent = "Синхронизация…";
      banner.classList.add("hidden");
    } else {
      pill.classList.add("sync-ok");
      pillText.textContent = "Синхронизировано";
      banner.classList.add("hidden");
    }
  }

  // ---------------- INVITES & AUTH FLOW ----------------

  async function loadInvitePreview(token) {
    if (!token || !fbDb) return;
    try {
      const snap = await fbDb.collection("invites").doc(token).get();
      if (snap.exists) {
        state.invitePreview = snap.data();
      }
    } catch {
      // Preview may fail if rules aren't applied yet or offline
    }
  }

  async function acceptPendingInviteIfAny() {
    const token = state.pendingInviteToken;
    const user = state.user;
    if (!token || !user || !fbDb) return;

    try {
      const invRef = fbDb.collection("invites").doc(token);
      const invSnap = await invRef.get();
      if (!invSnap.exists) {
        showToast("Приглашение не найдено или устарело", "err");
        state.pendingInviteToken = null;
        return;
      }
      const inv = invSnap.data();
      const diaryId = inv.diary_id;
      const diaryRef = fbDb.collection("diaries").doc(diaryId);

      const memberInfo = {
        uid: user.uid,
        name: getUserDisplayName(user),
        email: user.email || "",
        role: "editor",
        color: "#5A8F7B",
        joinedAt: nowIso(),
      };

      await diaryRef.update({
        memberIds: firebase.firestore.FieldValue.arrayUnion(user.uid),
        [`members.${user.uid}`]: memberInfo,
        lastAcceptedInvite: token,
        updatedAt: nowIso(),
      });

      await invRef.update({
        status: "accepted",
        accepted_by: user.uid,
        accepted_at: nowIso(),
      });

      state.activeDiaryId = diaryId;
      localStorage.setItem(`pet_diary_active_${user.uid}`, diaryId);
      state.pendingInviteToken = null;
      state.invitePreview = null;
      sessionStorage.removeItem("pet_diary_pending_invite");
      window.history.replaceState({}, "", window.location.pathname);
      showToast(`Вы присоединились к дневнику «${inv.diary_title || ""}»!`, "ok");
    } catch (err) {
      showToast(`Не удалось принять приглашение: ${err.message}`, "err");
    }
  }

  function showAuthScreen() {
    $("auth-screen").classList.remove("hidden");
    $("app-shell").classList.add("hidden");

    const setupBox = $("firebase-setup-box");
    const authBox = $("auth-methods-box");
    setupBox.classList.toggle("hidden", state.firebaseReady);
    authBox.classList.toggle("hidden", !state.firebaseReady);

    const invBox = $("invite-welcome-box");
    if (state.invitePreview) {
      const inv = state.invitePreview;
      $("invite-welcome-text").textContent = `${inv.inviter_name || "Участник"} приглашает вас в «${inv.diary_title || "Дневник питомца"}»${inv.pet_name ? ` (питомец: ${inv.pet_name})` : ""}. Войдите, чтобы получить общий доступ.`;
      invBox.classList.remove("hidden");
      if (inv.invited_email && !$("auth-email-input").value) {
        $("auth-email-input").value = inv.invited_email;
      }
    } else {
      invBox.classList.add("hidden");
    }
  }

  async function bootstrap() {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get("invite") || sessionStorage.getItem("pet_diary_pending_invite");
    if (inviteToken) {
      state.pendingInviteToken = inviteToken;
      sessionStorage.setItem("pet_diary_pending_invite", inviteToken);
    }

    const ok = await initFirebase();
    if (!ok) {
      showAuthScreen();
      return;
    }

    if (state.pendingInviteToken) {
      await loadInvitePreview(state.pendingInviteToken);
    }

    // Handle redirect sign-in result on mobile Safari if used
    try {
      await fbAuth.getRedirectResult();
    } catch (err) {
      showToast(friendlyAuthError(err), "err");
    }

    fbAuth.onAuthStateChanged(async (user) => {
      if (!user) {
        state.user = null;
        unsubscribeAll();
        showAuthScreen();
        return;
      }
      state.user = user;
      $("auth-screen").classList.add("hidden");
      $("app-shell").classList.remove("hidden");

      if (state.pendingInviteToken) {
        await acceptPendingInviteIfAny();
      }
      subscribeUserDiaries(user.uid);
    });
  }

  // ---------------- RENDERING ----------------

  function renderLoadingState() {
    $("loading-view").classList.remove("hidden");
    $("main-views").classList.add("hidden");
  }

  function renderApp() {
    if (state.isLoading && !state.activeDiary && state.diaries.length > 0) {
      renderLoadingState();
      return;
    }
    $("loading-view").classList.add("hidden");
    $("main-views").classList.remove("hidden");

    updateHeader();
    updateNavBadges();
    updateSyncUI();

    for (const v of ["home", "feed", "feeding", "reminders", "health", "profile"]) {
      $(`view-${v}`).classList.toggle("hidden", state.activeTab !== v);
    }
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
    });

    if (state.activeTab === "home") renderHome();
    else if (state.activeTab === "feed") renderFeed();
    else if (state.activeTab === "feeding") renderFeeding();
    else if (state.activeTab === "reminders") renderReminders();
    else if (state.activeTab === "health") renderHealth();
    else if (state.activeTab === "profile") renderProfile();
  }

  function updateHeader() {
    const pet = getActivePet();
    const diaryTitle = state.activeDiary?.title || pet?.name || "Дневник питомца";
    $("header-diary-title").textContent = diaryTitle;
    $("header-user-label").textContent = `Вы: ${getUserDisplayName(state.user)}`;
    $("header-pet-avatar").src = pet?.avatar_url || "./assets/icon-192.png";
  }

  function updateNavBadges() {
    const rems = state.reminders.filter((r) => !r.is_completed);
    const now = Date.now();
    const urgent = rems.filter((r) => {
      const t = new Date(r.due_at).getTime();
      return !Number.isNaN(t) && t - now <= 24 * 3600 * 1000;
    });
    const badge = $("nav-rem-badge");
    if (urgent.length > 0) {
      badge.textContent = urgent.length;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  function renderNoDiaryEmptyState() {
    return `
      <div class="empty-state">
        <div class="empty-emoji">🐾</div>
        <h3>Создайте первый дневник питомца</h3>
        <p>Здесь вы с мамой сможете вместе вести заметки о здоровье, прогулках, кормлении и напоминаниях.</p>
        <button type="button" class="btn btn-primary btn-lg" onclick="window.__openDiaryModal()">＋ Создать дневник</button>
      </div>
    `;
  }

  function renderHome() {
    const container = $("view-home");
    if (!state.activeDiaryId || !state.activeDiary) {
      container.innerHTML = renderNoDiaryEmptyState();
      return;
    }

    const pet = getActivePet();
    const todayStr = dayKey(new Date());
    const todayFeedings = state.entries
      .filter((e) => e.category === "feeding" && dayKey(new Date(e.entry_at)) === todayStr)
      .sort((a, b) => (a.entry_at || "").localeCompare(b.entry_at || ""));
    const entries = state.entries.filter((e) => e.category !== "feeding");
    const reminders = state.reminders.filter((r) => !r.is_completed);
    const nearest = reminders.slice(0, 3);
    const memberCount = (state.activeDiary.memberIds || []).length;

    let petCardHtml = "";
    if (!pet) {
      petCardHtml = `
        <div class="empty-state">
          <div class="empty-emoji">🐶</div>
          <h3>Добавьте профиль питомца</h3>
          <p>Укажите имя, породу, вес и контакты ветеринара — всё сразу появится и у мамы.</p>
          <button type="button" class="btn btn-primary btn-lg" onclick="window.__openPetModal(true)">Создать карточку питомца</button>
        </div>
      `;
    } else {
      const age = formatAge(pet.birth_date);
      const cleanTel = (pet.vet_phone || "").replace(/[^\d+]/g, "");
      petCardHtml = `
        <article class="pet-hero">
          <div class="pet-hero-top">
            <img src="${esc(pet.avatar_url || "./assets/icon-192.png")}" alt="${esc(pet.name)}" class="pet-hero-avatar" />
            <div class="flex-1">
              <h1 class="pet-hero-name">${esc(pet.name)}</h1>
              <p class="pet-hero-breed">${esc(pet.species)}${pet.breed ? ` • ${esc(pet.breed)}` : ""}</p>
            </div>
          </div>
          <div class="pet-stats-row">
            ${age ? `<span class="stat-chip">🎂 ${esc(age)}</span>` : ""}
            ${pet.weight_kg ? `<span class="stat-chip">⚖️ ${esc(pet.weight_kg)} кг</span>` : ""}
            <span class="stat-chip">👩‍👧 Участников: ${memberCount}</span>
          </div>
          ${pet.features ? `<div class="pet-features-box"><strong>Важно:</strong> ${esc(pet.features)}</div>` : ""}
          <div class="pet-quick-actions">
            ${
              cleanTel
                ? `<a href="tel:${esc(cleanTel)}" class="btn btn-soft btn-sm">📞 Ветеринар: ${esc(pet.vet_name || pet.vet_phone)}</a>`
                : ""
            }
            <button type="button" class="btn btn-outline btn-sm" onclick="window.__switchTab('profile')">Профиль и доступ</button>
          </div>
        </article>
      `;
    }

    const addBtnHtml = pet
      ? `<button type="button" class="btn btn-primary btn-lg" onclick="window.__openEntryModal()">＋ Добавить запись</button>`
      : "";

    const lastMeal = todayFeedings[todayFeedings.length - 1];
    const feedingSummaryHtml = pet
      ? `<div class="today-feeding-summary">
          <div>
            <strong style="font-size:15px;">🥣 Сегодня: ${pluralizeFeedings(todayFeedings.length)}</strong>
            <div style="font-size:13px;color:var(--text-muted);">
              ${
                lastMeal
                  ? `Последнее в ${formatTime(lastMeal.entry_at)} — ${esc(lastMeal.title || lastMeal.content)}`
                  : "Нажмите, чтобы записать завтрак или обед"
              }
            </div>
          </div>
          <div class="row gap-xs">
            <button type="button" class="btn btn-soft btn-sm" onclick="window.__openFeedingModal()">＋</button>
            <button type="button" class="btn btn-outline btn-sm" onclick="window.__switchTab('feeding')">Открыть</button>
          </div>
        </div>`
      : "";

    let remHtml = `
      <section class="stack-sm">
        <div class="section-header">
          <h2 class="section-title">Ближайшие напоминания</h2>
          <button type="button" class="link-btn" onclick="window.__switchTab('reminders')">Все →</button>
        </div>
    `;
    if (nearest.length === 0) {
      remHtml += `
        <div class="card">
          <p style="margin:0;color:var(--text-muted);">На ближайшее время дел нет. Можно спокойно отдыхать!</p>
        </div>
      `;
    } else {
      remHtml += nearest.map((r) => renderReminderCardHtml(r, { compact: true })).join("");
    }
    remHtml += `</section>`;

    let recentHtml = `
      <section class="stack-sm">
        <div class="section-header">
          <h2 class="section-title">Последние записи</h2>
          <button type="button" class="link-btn" onclick="window.__switchTab('feed')">Весь дневник →</button>
        </div>
    `;
    if (entries.length === 0) {
      recentHtml += `
        <div class="empty-state">
          <div class="empty-emoji">📖</div>
          <h3>Дневник пока пустой</h3>
          <p>Добавьте первую запись о прогулке, кормлении или самочувствии — мама сразу её увидит.</p>
          ${pet ? `<button type="button" class="btn btn-outline" onclick="window.__openEntryModal()">Сделать первую запись</button>` : ""}
        </div>
      `;
    } else {
      recentHtml += entries.slice(0, 2).map((e) => renderEntryCardHtml(e)).join("");
    }
    recentHtml += `</section>`;

    container.innerHTML = `${petCardHtml}${addBtnHtml}${feedingSummaryHtml}${remHtml}${recentHtml}`;
  }

  function renderEntryCardHtml(entry) {
    const cat = getCategoryInfo(entry.category);
    const photos = entry.photos || [];
    const wasEdited = entry.updated_at && entry.created_at && entry.updated_at !== entry.created_at;
    const authorLine = wasEdited
      ? `Добавил(а) ${esc(entry.created_by_name)} • изм. ${esc(entry.updated_by_name)} ${formatDateTime(entry.updated_at)}`
      : `Добавил(а) ${esc(entry.created_by_name)} • ${formatDateTime(entry.created_at)}`;

    return `
      <article class="entry-card">
        <div class="entry-head">
          <span class="cat-pill ${cat.cls}">${cat.icon} ${esc(cat.label)}</span>
          <div class="row gap-xs">
            ${entry._pending ? `<span class="badge badge-pending">Локально</span>` : ""}
            <span class="entry-time">${formatTime(entry.entry_at)}</span>
          </div>
        </div>
        ${entry.title ? `<h3 class="entry-title">${esc(entry.title)}</h3>` : ""}
        <p class="entry-content">${esc(entry.content)}</p>
        ${
          entry.weight_kg || entry.health_tag
            ? `<div class="row gap-xs" style="flex-wrap:wrap;">
                ${entry.weight_kg ? `<span class="badge badge-sage">⚖️ ${esc(entry.weight_kg)} кг</span>` : ""}
                ${entry.health_tag ? `<span class="badge badge-warm">${esc(entry.health_tag)}</span>` : ""}
              </div>`
            : ""
        }
        ${
          photos.length > 0
            ? `<div class="entry-photos">
                ${photos
                  .map(
                    (url) =>
                      `<img src="${esc(url)}" alt="Фото к записи" class="entry-photo-thumb" onclick="window.__openLightbox('${esc(url)}')" />`
                  )
                  .join("")}
              </div>`
            : ""
        }
        <div class="entry-footer">
          <span>${authorLine}</span>
          <div class="entry-actions">
            <button type="button" class="btn btn-sm btn-ghost" onclick="window.__editEntry('${esc(entry.id)}')">Изм.</button>
            <button type="button" class="btn btn-sm btn-ghost" onclick="window.__deleteEntry('${esc(entry.id)}')">Удал.</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderFeed() {
    const container = $("view-feed");
    if (!state.activeDiaryId || !state.activeDiary) {
      container.innerHTML = renderNoDiaryEmptyState();
      return;
    }

    const entries = state.entries.filter((e) => e.category !== "feeding");
    const q = state.feedSearch.trim().toLowerCase();
    const now = new Date();

    const filtered = entries.filter((e) => {
      if (state.feedCategory !== "all" && e.category !== state.feedCategory) return false;
      if (q) {
        const hay = `${e.title} ${e.content} ${e.created_by_name} ${e.health_tag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const d = new Date(e.entry_at);
      if (state.feedDatePreset === "today") {
        if (dayKey(d) !== dayKey(now)) return false;
      } else if (state.feedDatePreset === "7d") {
        if (now.getTime() - d.getTime() > 7 * 86400000) return false;
      } else if (state.feedDatePreset === "30d") {
        if (now.getTime() - d.getTime() > 30 * 86400000) return false;
      } else if (state.feedDatePreset === "custom") {
        if (state.feedDateFrom && d < new Date(`${state.feedDateFrom}T00:00:00`)) return false;
        if (state.feedDateTo && d > new Date(`${state.feedDateTo}T23:59:59`)) return false;
      }
      return true;
    });

    const controlsHtml = `
      <div class="row-between">
        <h1 class="section-title">Лента дневника</h1>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.__openEntryModal()">＋ Запись</button>
      </div>

      <div class="search-box">
        <span class="search-icon">🔍</span>
        <input id="feed-search-input" type="search" placeholder="Поиск по тексту, врачу или автору..." value="${esc(state.feedSearch)}" />
      </div>

      <div class="chip-scroll">
        <button type="button" class="filter-chip ${state.feedCategory === "all" ? "active" : ""}" data-feed-cat="all">Все категории</button>
        ${CATEGORIES.filter((c) => c.id !== "feeding")
          .map(
            (c) =>
              `<button type="button" class="filter-chip ${state.feedCategory === c.id ? "active" : ""}" data-feed-cat="${c.id}">${c.icon} ${c.label}</button>`
          )
          .join("")}
      </div>

      <div class="chip-scroll">
        ${[
          ["all", "За всё время"],
          ["today", "Сегодня"],
          ["7d", "7 дней"],
          ["30d", "Месяц"],
          ["custom", "Выбрать даты"],
        ]
          .map(
            ([id, label]) =>
              `<button type="button" class="filter-chip ${state.feedDatePreset === id ? "active" : ""}" data-feed-date="${id}">${label}</button>`
          )
          .join("")}
      </div>

      ${
        state.feedDatePreset === "custom"
          ? `<div class="grid-2 card" style="padding:12px;">
              <label class="field"><span>С даты</span><input id="feed-from-input" type="date" value="${esc(state.feedDateFrom)}" /></label>
              <label class="field"><span>По дату</span><input id="feed-to-input" type="date" value="${esc(state.feedDateTo)}" /></label>
            </div>`
          : ""
      }
    `;

    let bodyHtml = "";
    if (entries.length === 0) {
      bodyHtml = `
        <div class="empty-state">
          <div class="empty-emoji">📝</div>
          <h3>Записей пока нет</h3>
          <p>Здесь будут появляться прогулки, уход, здоровье, визиты к врачу и совместные заметки.</p>
          <button type="button" class="btn btn-primary" onclick="window.__openEntryModal()">Добавить первую запись</button>
        </div>
      `;
    } else if (filtered.length === 0) {
      bodyHtml = `
        <div class="empty-state">
          <div class="empty-emoji">🔎</div>
          <h3>Ничего не найдено</h3>
          <p>Попробуйте изменить поисковый запрос или сбросить фильтры.</p>
          <button type="button" class="btn btn-outline" onclick="window.__resetFeedFilters()">Сбросить фильтры</button>
        </div>
      `;
    } else {
      const groups = new Map();
      for (const e of filtered) {
        const label = formatDayHeading(e.entry_at);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(e);
      }
      for (const [label, list] of groups.entries()) {
        bodyHtml += `<div class="date-group-label">${esc(label)}</div>`;
        bodyHtml += list.map((e) => renderEntryCardHtml(e)).join("");
      }
    }

    container.innerHTML = controlsHtml + bodyHtml;

    const searchInput = $("feed-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", (ev) => {
        state.feedSearch = ev.target.value;
        const pos = ev.target.selectionStart;
        renderFeed();
        const el = $("feed-search-input");
        if (el) {
          el.focus();
          el.setSelectionRange(pos, pos);
        }
      });
    }

    container.querySelectorAll("[data-feed-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.feedCategory = btn.dataset.feedCat;
        renderFeed();
      });
    });

    container.querySelectorAll("[data-feed-date]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.feedDatePreset = btn.dataset.feedDate;
        renderFeed();
      });
    });

    const fromEl = $("feed-from-input");
    const toEl = $("feed-to-input");
    if (fromEl) fromEl.addEventListener("change", (e) => { state.feedDateFrom = e.target.value; renderFeed(); });
    if (toEl) toEl.addEventListener("change", (e) => { state.feedDateTo = e.target.value; renderFeed(); });
  }

  function renderFeeding() {
    const container = $("view-feeding");
    if (!state.activeDiaryId || !state.activeDiary) {
      container.innerHTML = renderNoDiaryEmptyState();
      return;
    }

    const selectedDate = getSelectedFeedingDate();
    const allFeedings = state.entries.filter((e) => e.category === "feeding");

    // Count feedings per day
    const countsByDay = new Map();
    for (const f of allFeedings) {
      const k = dayKey(new Date(f.entry_at));
      countsByDay.set(k, (countsByDay.get(k) || 0) + 1);
    }

    const todayStr = dayKey(new Date());
    const yestStr = shiftDateStr(todayStr, -1);
    const chipDaysSet = new Set([todayStr, yestStr, selectedDate]);
    for (const k of Array.from(countsByDay.keys()).sort((a, b) => b.localeCompare(a))) {
      if (chipDaysSet.size >= 10) break;
      chipDaysSet.add(k);
    }
    const chipDays = Array.from(chipDaysSet).sort((a, b) => b.localeCompare(a));

    const dayFeedings = allFeedings
      .filter((e) => dayKey(new Date(e.entry_at)) === selectedDate)
      .sort((a, b) => (a.entry_at || "").localeCompare(b.entry_at || ""));

    const listHtml =
      dayFeedings.length === 0
        ? `
          <div class="empty-state">
            <div class="empty-emoji">🥣</div>
            <h3>За этот день кормлений нет</h3>
            <p>Запишите время и что ела — примечание можно не заполнять.</p>
            <button type="button" class="btn btn-primary" onclick="window.__openFeedingModal()">＋ Записать кормление</button>
          </div>
        `
        : dayFeedings
            .map((e) => {
              const foodText = e.title || e.content || "Кормление";
              const noteText = e.title && e.content ? e.content : "";
              const authorLine = `Добавил(а) ${esc(e.created_by_name)} • ${formatTime(e.created_at)}`;
              return `
                <article class="feeding-card">
                  <div class="feeding-row">
                    <span class="feeding-time-badge">${formatTime(e.entry_at)}</span>
                    <div class="flex-1">
                      <p class="feeding-food">${esc(foodText)}</p>
                      ${noteText ? `<p class="feeding-note">${esc(noteText)}</p>` : ""}
                    </div>
                    ${e._pending ? `<span class="badge badge-pending">Локально</span>` : ""}
                  </div>
                  <div class="entry-footer">
                    <span>${authorLine}</span>
                    <div class="entry-actions">
                      <button type="button" class="btn btn-sm btn-ghost" onclick="window.__editFeeding('${esc(e.id)}')">Изм.</button>
                      <button type="button" class="btn btn-sm btn-ghost" onclick="window.__deleteEntry('${esc(e.id)}')">Удал.</button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join("");

    container.innerHTML = `
      <div class="row-between">
        <h1 class="section-title">Кормление</h1>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.__openFeedingModal()">＋ Добавить</button>
      </div>

      <div class="day-switcher">
        <button type="button" class="day-nav-btn" aria-label="Предыдущий день" onclick="window.__shiftFeedingDate(-1)">‹</button>
        <div class="day-date-trigger">
          <span class="day-date-label">${esc(formatFeedingDayTitle(selectedDate))}</span>
          <input id="feeding-day-picker" type="date" class="day-date-input" value="${esc(selectedDate)}" />
        </div>
        <button type="button" class="day-nav-btn" aria-label="Следующий день" onclick="window.__shiftFeedingDate(1)">›</button>
      </div>

      <div class="chip-scroll">
        ${chipDays
          .map((dStr) => {
            const cnt = countsByDay.get(dStr) || 0;
            const activeCls = dStr === selectedDate ? "active" : "";
            const label = formatFeedingChipLabel(dStr);
            return `<button type="button" class="filter-chip ${activeCls}" onclick="window.__setFeedingDate('${dStr}')">${esc(label)}${cnt ? ` (${cnt})` : ""}</button>`;
          })
          .join("")}
      </div>

      <div class="row-between" style="padding:2px 4px;">
        <span style="font-size:14px;font-weight:700;color:var(--text-muted);">
          Итого за день: ${pluralizeFeedings(dayFeedings.length)}
        </span>
      </div>

      ${listHtml}
    `;

    const dayPicker = $("feeding-day-picker");
    if (dayPicker) {
      dayPicker.addEventListener("change", (e) => {
        if (e.target.value) {
          state.feedingDate = e.target.value;
          renderFeeding();
        }
      });
    }
  }

  function renderReminderCardHtml(r, { compact = false } = {}) {
    const t = getReminderTypeInfo(r.type);
    const dueMs = new Date(r.due_at).getTime();
    const isOverdue = !r.is_completed && !Number.isNaN(dueMs) && dueMs < Date.now();
    const recLabel = RECURRENCE_LABELS[r.recurrence] || "Разово";

    return `
      <div class="reminder-item ${isOverdue ? "overdue" : ""} ${r.is_completed ? "completed" : ""}">
        <div class="reminder-main">
          <div class="reminder-icon">${t.icon}</div>
          <div class="flex-1">
            <h3 class="reminder-title">${esc(r.title)}</h3>
            <div class="reminder-meta">
              <span class="badge ${isOverdue ? "badge-overdue" : "badge-warm"}">
                ${isOverdue ? "Просрочено: " : ""}${formatDateTime(r.due_at)}
              </span>
              ${r.recurrence !== "none" ? `<span class="badge badge-sage">↻ ${esc(recLabel)}</span>` : ""}
              ${r._pending ? `<span class="badge badge-pending">Локально</span>` : ""}
            </div>
            ${r.notes ? `<p style="margin:6px 0 0;font-size:14px;color:var(--text-muted);">${esc(r.notes)}</p>` : ""}
            ${
              !compact
                ? `<div class="row gap-xs" style="margin-top:8px;flex-wrap:wrap;">
                    <span style="font-size:12px;color:var(--text-soft);">
                      ${r.is_completed ? `Выполнил(а) ${esc(r.completed_by_name || "")} ${formatDateTime(r.completed_at)}` : `Создал(а) ${esc(r.created_by_name || "")}`}
                    </span>
                    <button type="button" class="btn btn-sm btn-ghost" onclick="window.__editReminder('${esc(r.id)}')">Изм.</button>
                    <button type="button" class="btn btn-sm btn-ghost" onclick="window.__deleteReminder('${esc(r.id)}')">Удал.</button>
                  </div>`
                : ""
            }
          </div>
        </div>
        <button type="button" class="check-circle-btn ${r.is_completed ? "checked" : ""}"
                title="${r.is_completed ? "Вернуть в дела" : "Отметить выполненным"}"
                onclick="window.__toggleReminder('${esc(r.id)}')">
          ${r.is_completed ? "✓" : ""}
        </button>
      </div>
    `;
  }

  function renderReminders() {
    const container = $("view-reminders");
    if (!state.activeDiaryId || !state.activeDiary) {
      container.innerHTML = renderNoDiaryEmptyState();
      return;
    }

    const upcoming = state.reminders.filter((r) => !r.is_completed);
    const completed = state.reminders.filter((r) => r.is_completed);
    const shown = state.remFilter === "completed" ? completed : upcoming;

    let html = `
      <div class="row-between">
        <h1 class="section-title">Напоминания</h1>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.__openReminderModal()">＋ Напоминание</button>
      </div>

      <div class="chip-scroll">
        <button type="button" class="filter-chip ${state.remFilter === "upcoming" ? "active" : ""}" data-rem-tab="upcoming">
          Предстоящие (${upcoming.length})
        </button>
        <button type="button" class="filter-chip ${state.remFilter === "completed" ? "active" : ""}" data-rem-tab="completed">
          Выполненные (${completed.length})
        </button>
      </div>
    `;

    if (shown.length === 0) {
      html += `
        <div class="empty-state">
          <div class="empty-emoji">${state.remFilter === "completed" ? "✅" : "🔔"}</div>
          <h3>${state.remFilter === "completed" ? "Пока нет выполненных дел" : "Нет активных напоминаний"}</h3>
          <p>Добавьте напоминание о прививке, лекарствах, обработке от клещей или визите к ветеринару.</p>
          ${
            state.remFilter === "upcoming"
              ? `<button type="button" class="btn btn-primary" onclick="window.__openReminderModal()">Создать напоминание</button>`
              : ""
          }
        </div>
      `;
    } else {
      html += shown.map((r) => renderReminderCardHtml(r, { compact: false })).join("");
    }

    container.innerHTML = html;
    container.querySelectorAll("[data-rem-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.remFilter = btn.dataset.remTab;
        renderReminders();
      });
    });
  }

  function renderWeightChartSVG(logs) {
    if (!logs || logs.length === 0) {
      return `
        <div class="empty-state" style="padding:20px;">
          <div class="empty-emoji">⚖️</div>
          <p>Замеров веса пока нет. Добавьте первый замер, чтобы видеть динамику.</p>
        </div>
      `;
    }

    const sorted = [...logs].sort((a, b) => new Date(a.measured_at) - new Date(b.measured_at));
    const W = 380;
    const H = 180;
    const padL = 42;
    const padR = 20;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const weights = sorted.map((l) => Number(l.weight_kg));
    let minW = Math.min(...weights);
    let maxW = Math.max(...weights);
    if (maxW - minW < 0.8) {
      minW = Math.max(0.1, minW - 0.5);
      maxW = maxW + 0.5;
    } else {
      const margin = (maxW - minW) * 0.18;
      minW = Math.max(0.1, minW - margin);
      maxW = maxW + margin;
    }

    const pts = sorted.map((l, idx) => {
      const x = sorted.length === 1 ? padL + plotW / 2 : padL + (idx / (sorted.length - 1)) * plotW;
      const ratio = (Number(l.weight_kg) - minW) / (maxW - minW);
      const y = padT + plotH - ratio * plotH;
      return { x, y, log: l };
    });

    const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath =
      pts.length > 1
        ? `M ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} ` +
          pts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") +
          ` L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : "";

    const yTicks = [minW, (minW + maxW) / 2, maxW];

    return `
      <div class="chart-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="weight-chart-svg" role="img" aria-label="График изменения веса">
          <defs>
            <linearGradient id="wgrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#5A8F7B" stop-opacity="0.32" />
              <stop offset="100%" stop-color="#5A8F7B" stop-opacity="0.02" />
            </linearGradient>
          </defs>
          ${yTicks
            .map((val) => {
              const r = (val - minW) / (maxW - minW);
              const y = padT + plotH - r * plotH;
              return `
                <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#E6DDD0" stroke-dasharray="3 3" />
                <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#8B7D70">${val.toFixed(1)}</text>
              `;
            })
            .join("")}
          ${areaPath ? `<path d="${areaPath}" fill="url(#wgrad)" />` : ""}
          ${pts.length > 1 ? `<polyline points="${polyline}" fill="none" stroke="#5A8F7B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />` : ""}
          ${pts
            .map(
              (p, i) => `
              <g class="weight-pt" data-w-idx="${i}" style="cursor:pointer;">
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="12" fill="transparent" />
                <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5.5" fill="#FFFFFF" stroke="#5A8F7B" stroke-width="3" />
                ${
                  i === 0 || i === pts.length - 1 || pts.length <= 5
                    ? `<text x="${p.x.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10.5" fill="#7D6F63">${esc(formatDateShort(p.log.measured_at))}</text>`
                    : ""
                }
              </g>
            `
            )
            .join("")}
        </svg>
        <div id="weight-tooltip" class="weight-tooltip">
          Последний замер: <strong>${esc(sorted[sorted.length - 1].weight_kg)} кг</strong> (${formatDateShort(sorted[sorted.length - 1].measured_at)}) — нажмите на точку для деталей
        </div>
      </div>
    `;
  }

  function renderHealth() {
    const container = $("view-health");
    if (!state.activeDiaryId || !state.activeDiary) {
      container.innerHTML = renderNoDiaryEmptyState();
      return;
    }

    const pet = getActivePet();
    const logs = state.weightLogs;
    const latestW = logs.length > 0 ? Number(logs[logs.length - 1].weight_kg) : pet?.weight_kg;
    const prevW = logs.length > 1 ? Number(logs[logs.length - 2].weight_kg) : null;
    const diff = latestW != null && prevW != null ? (latestW - prevW).toFixed(1) : null;

    const healthEntries = state.entries.filter((e) => e.category === "health" || e.weight_kg != null);
    const cleanTel = (pet?.vet_phone || "").replace(/[^\d+]/g, "");

    container.innerHTML = `
      <div class="row-between">
        <h1 class="section-title">Здоровье и вес</h1>
        ${pet ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.__openWeightModal()">＋ Записать вес</button>` : ""}
      </div>

      <article class="card stack-sm">
        <div class="row-between">
          <div>
            <span style="font-size:13px;color:var(--text-muted);font-weight:700;">Текущий вес</span>
            <div style="font-size:28px;font-weight:800;line-height:1.1;">
              ${latestW != null ? `${esc(latestW)} кг` : "Не указан"}
            </div>
          </div>
          ${
            diff !== null
              ? `<span class="badge ${Number(diff) > 0 ? "badge-warm" : "badge-sage"}" style="font-size:14px;padding:6px 12px;">
                  ${Number(diff) > 0 ? `+${diff}` : diff} кг с прошлого раза
                </span>`
              : ""
          }
        </div>
        ${renderWeightChartSVG(logs)}
      </article>

      ${
        pet && (pet.vet_name || pet.vet_clinic || pet.vet_phone || pet.features)
          ? `<article class="card stack-sm">
              <div class="row-between">
                <h2 class="section-title" style="font-size:17px;">🏥 Ветеринар и особенности</h2>
                <button type="button" class="link-btn" onclick="window.__openPetModal(false)">Изменить</button>
              </div>
              ${pet.vet_clinic ? `<p style="margin:0;font-weight:700;">${esc(pet.vet_clinic)}</p>` : ""}
              ${pet.vet_name ? `<p style="margin:0;color:var(--text-muted);">Врач: ${esc(pet.vet_name)}</p>` : ""}
              ${pet.vet_address ? `<p style="margin:0;color:var(--text-muted);">Адрес: ${esc(pet.vet_address)}</p>` : ""}
              ${pet.features ? `<div class="pet-features-box"><strong>Особенности:</strong> ${esc(pet.features)}</div>` : ""}
              ${cleanTel ? `<a href="tel:${esc(cleanTel)}" class="btn btn-soft">📞 Позвонить: ${esc(pet.vet_phone)}</a>` : ""}
            </article>`
          : ""
      }

      <section class="stack-sm">
        <div class="section-header">
          <h2 class="section-title">Медицинская история</h2>
          ${pet ? `<button type="button" class="link-btn" onclick="window.__openEntryModal('health')">+ Добавить</button>` : ""}
        </div>
        ${
          healthEntries.length === 0
            ? `<div class="empty-state">
                <div class="empty-emoji">🩺</div>
                <h3>Медицинских записей пока нет</h3>
                <p>Фиксируйте осмотры, анализы, прививки и самочувствие.</p>
              </div>`
            : healthEntries.map((e) => renderEntryCardHtml(e)).join("")
        }
      </section>
    `;

    container.querySelectorAll(".weight-pt").forEach((g) => {
      g.addEventListener("click", () => {
        const idx = Number(g.dataset.wIdx);
        const item = logs[idx];
        const tip = $("weight-tooltip");
        if (item && tip) {
          tip.innerHTML = `<strong>${esc(item.weight_kg)} кг</strong> • ${formatDateTime(item.measured_at)}${item.note ? ` — ${esc(item.note)}` : ""} (${esc(item.created_by_name || "")})`;
        }
      });
    });
  }

  function renderProfile() {
    const container = $("view-profile");
    const diary = state.activeDiary;
    const pet = getActivePet();
    const membersMap = diary?.members || {};
    const members = Object.values(membersMap);

    container.innerHTML = `
      <div class="row-between">
        <h1 class="section-title">Профиль и Семья</h1>
        <button type="button" class="btn btn-outline btn-sm" onclick="window.__switchTab('home')">← На главную</button>
      </div>

      <article class="card stack-sm">
        <div class="row-between">
          <h2 class="section-title" style="font-size:17px;">Ваши дневники</h2>
          <button type="button" class="btn btn-soft btn-sm" onclick="window.__openDiaryModal()">＋ Новый дневник</button>
        </div>
        ${
          state.diaries.length === 0
            ? `<p style="margin:0;color:var(--text-muted);">Нет доступных дневников.</p>`
            : state.diaries
                .map(
                  (d) => `
                  <button type="button" class="btn ${d.id === state.activeDiaryId ? "btn-primary" : "btn-outline"}"
                          style="justify-content:space-between;width:100%;"
                          onclick="window.__selectDiary('${esc(d.id)}')">
                    <span>🐾 ${esc(d.title)}</span>
                    <small>${d.id === state.activeDiaryId ? "Открыт" : "Открыть"}</small>
                  </button>
                `
                )
                .join("")
        }
      </article>

      ${
        diary
          ? `
        <article class="card stack-sm">
          <div class="row-between">
            <h2 class="section-title" style="font-size:17px;">Карточка питомца</h2>
            <button type="button" class="btn btn-soft btn-sm" onclick="window.__openPetModal(${!pet})">
              ${pet ? "Редактировать" : "Создать"}
            </button>
          </div>
          ${
            pet
              ? `<div class="row gap-sm">
                  <img src="${esc(pet.avatar_url || "./assets/icon-192.png")}" alt="" class="pet-avatar-lg" />
                  <div>
                    <strong>${esc(pet.name)}</strong>
                    <div style="font-size:14px;color:var(--text-muted);">${esc(pet.species)} ${pet.breed ? `• ${esc(pet.breed)}` : ""}</div>
                    <div style="font-size:13px;color:var(--text-soft);">Обновлено: ${esc(pet.updated_by_name || "")}</div>
                  </div>
                </div>`
              : `<p style="margin:0;color:var(--text-muted);">Профиль питомца ещё не заполнен.</p>`
          }
        </article>

        <article class="card stack-md">
          <div>
            <h2 class="section-title" style="font-size:17px;">👩‍👧 Совместный доступ</h2>
            <p style="margin:4px 0 0;font-size:14px;color:var(--text-muted);">
              Доступ к данным питомца защищён правилами Firebase: записи видят и редактируют только приглашённые участники.
            </p>
          </div>

          <div>
            ${members
              .map(
                (m) => `
                <div class="member-row">
                  <div class="row gap-sm">
                    <span class="avatar-dot" style="background:${esc(m.color || "#D47452")};width:34px;height:34px;font-size:14px;">
                      ${esc((m.name || "У")[0].toUpperCase())}
                    </span>
                    <div>
                      <strong style="font-size:15px;">${esc(m.name)} ${m.uid === state.user?.uid ? "(Вы)" : ""}</strong>
                      <div style="font-size:13px;color:var(--text-soft);">${esc(m.email || "")}</div>
                    </div>
                  </div>
                  <span class="badge badge-sage">${m.role === "owner" ? "Создатель" : "Редактор"}</span>
                </div>
              `
              )
              .join("")}
          </div>

          <div class="subcard stack-sm">
            <strong class="subcard-title">Пригласить маму по ссылке или почте</strong>
            <form id="invite-email-form" class="row gap-sm">
              <input id="invite-email-input" type="email" placeholder="Почта мамы (необязательно)" class="flex-1"
                     style="background:#fff;border:1.5px solid var(--border);border-radius:12px;padding:10px 12px;" />
              <button type="submit" class="btn btn-primary btn-sm">Пригласить</button>
            </form>
            <button type="button" id="create-link-btn" class="btn btn-outline btn-sm">🔗 Создать и скопировать ссылку для мамы</button>
            ${
              state.lastInviteUrl
                ? `<div class="stack-sm">
                    <div class="invite-link-box">${esc(state.lastInviteUrl)}</div>
                    <div class="row gap-sm" style="flex-wrap:wrap;">
                      <button type="button" id="copy-invite-btn" class="btn btn-soft btn-sm">📋 Скопировать ссылку</button>
                      <button type="button" id="share-invite-btn" class="btn btn-sage btn-sm">📤 Отправить маме</button>
                    </div>
                  </div>`
                : ""
            }
          </div>
        </article>

        <article class="card stack-sm">
          <h2 class="section-title" style="font-size:17px;">🔄 Синхронизация и сеть</h2>
          <div class="toggle-row">
            <div>
              <strong style="font-size:15px;">Режим без интернета (тест)</strong>
              <div style="font-size:13px;color:var(--text-muted);">Проверьте, как правки копятся офлайн и синхронизируются потом</div>
            </div>
            <label class="switch">
              <input id="sim-offline-toggle" type="checkbox" ${state.simulatedOffline ? "checked" : ""} />
              <span class="slider"></span>
            </label>
          </div>
          <div class="row-between" style="font-size:14px;">
            <span>Отложенных правок в очереди: <strong>${state.pendingOps.length}</strong></span>
            <button type="button" id="force-sync-btn" class="btn btn-soft btn-sm">Синхронизировать</button>
          </div>
        </article>
      `
          : ""
      }

      <button type="button" id="logout-btn" class="btn btn-danger-soft">Выйти (${esc(getUserDisplayName(state.user))})</button>
    `;

    const invForm = $("invite-email-form");
    if (invForm) {
      invForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = $("invite-email-input").value.trim();
        await generateInvite(email);
      });
    }

    const linkBtn = $("create-link-btn");
    if (linkBtn) linkBtn.addEventListener("click", () => generateInvite(null));

    const copyBtn = $("copy-invite-btn");
    if (copyBtn) copyBtn.addEventListener("click", () => copyText(state.lastInviteUrl, "Ссылка скопирована"));

    const shareBtn = $("share-invite-btn");
    if (shareBtn) {
      shareBtn.addEventListener("click", async () => {
        if (navigator.share) {
          try {
            await navigator.share({
              title: `Дневник питомца: ${diary?.title || ""}`,
              text: "Приглашаю тебя в наш общий дневник питомца",
              url: state.lastInviteUrl,
            });
            return;
          } catch {
            // Cancelled or unsupported
          }
        }
        copyText(state.lastInviteUrl, "Ссылка скопирована — отправьте её маме в мессенджер");
      });
    }

    const simToggle = $("sim-offline-toggle");
    if (simToggle) {
      simToggle.addEventListener("change", async (e) => {
        state.simulatedOffline = e.target.checked;
        updateSyncUI();
        if (state.simulatedOffline) {
          fbDb.disableNetwork().catch(() => {});
          showToast("Офлайн-режим включён", "warn");
        } else {
          await fbDb.enableNetwork().catch(() => {});
          await flushPendingOps();
        }
      });
    }

    const forceBtn = $("force-sync-btn");
    if (forceBtn) {
      forceBtn.addEventListener("click", async () => {
        await fbDb.enableNetwork().catch(() => {});
        await flushPendingOps();
        showToast("Синхронизация проверена", "ok");
      });
    }

    const logoutBtn = $("logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        unsubscribeAll();
        await fbAuth.signOut();
      });
    }
  }

  async function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        showToast(successMsg, "ok");
        return true;
      } catch {
        // Fallback
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(successMsg, "ok");
      return true;
    } catch {
      showToast("Скопируйте ссылку из поля ниже", "warn");
      return false;
    } finally {
      ta.remove();
    }
  }

  async function generateInvite(email) {
    if (!state.activeDiaryId || !state.user) return;
    if (isOffline()) {
      showToast("Для создания приглашения нужен интернет", "warn");
      return;
    }
    try {
      const token = genId("inv");
      const pet = getActivePet();
      await fbDb.collection("invites").doc(token).set({
        diary_id: state.activeDiaryId,
        diary_title: state.activeDiary?.title || "Дневник питомца",
        pet_name: pet?.name || "",
        inviter_uid: state.user.uid,
        inviter_name: getUserDisplayName(state.user),
        invited_email: (email || "").trim().toLowerCase(),
        status: "pending",
        created_at: nowIso(),
      });
      const url = `${getBaseAppUrl()}?invite=${token}`;
      state.lastInviteUrl = url;
      await copyText(
        url,
        email
          ? `Приглашение для ${email} создано и ссылка скопирована`
          : "Ссылка-приглашение скопирована"
      );
      renderProfile();
    } catch (err) {
      showToast(`Ошибка создания приглашения: ${err.message}`, "err");
    }
  }

  // ---------------- MODALS & CRUD ----------------

  function renderCategoryPicker(selectedId) {
    const el = $("entry-category-picker");
    const list =
      selectedId === "feeding"
        ? CATEGORIES
        : CATEGORIES.filter((c) => c.id !== "feeding");
    el.innerHTML = list
      .map(
        (c) => `
      <button type="button" class="cat-choice ${c.id === selectedId ? "selected" : ""}" data-cat="${c.id}">
        ${c.icon} ${c.label}
      </button>
    `
      )
      .join("");
    el.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el.querySelectorAll("[data-cat]").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        $("entry-health-tag-wrap").classList.toggle("hidden", btn.dataset.cat !== "health");
      });
    });
    $("entry-health-tag-wrap").classList.toggle("hidden", selectedId !== "health");
  }

  function openFeedingModal(entry = null) {
    $("feeding-modal-title").textContent = entry ? "Изменить кормление" : "Новое кормление";
    $("feeding-id-input").value = entry?.id || "";
    $("feeding-version-input").value = entry?.version || "";

    const localStr = entry?.entry_at
      ? toLocalInputValue(entry.entry_at)
      : `${getSelectedFeedingDate()}T${toLocalInputValue().slice(11, 16)}`;
    const [dPart, tPart] = localStr.split("T");
    $("feeding-date-input").value = dPart || getSelectedFeedingDate();
    $("feeding-time-input").value = tPart || "09:00";

    const foodVal = entry ? entry.title || entry.content || "" : "";
    const noteVal = entry && entry.title ? entry.content || "" : "";
    $("feeding-food-input").value = foodVal;
    $("feeding-note-input").value = noteVal;

    // Quick-pick suggestions from recent unique feeding foods
    const recentFoods = [];
    for (const f of state.entries) {
      if (f.category !== "feeding") continue;
      const name = (f.title || f.content || "").trim();
      if (name && !recentFoods.includes(name)) recentFoods.push(name);
      if (recentFoods.length >= 6) break;
    }
    const sugBox = $("feeding-suggestions");
    if (recentFoods.length > 0) {
      sugBox.innerHTML = recentFoods
        .map(
          (name) =>
            `<button type="button" class="filter-chip" data-suggest-food="${esc(name)}">${esc(name)}</button>`
        )
        .join("");
      sugBox.querySelectorAll("[data-suggest-food]").forEach((btn) => {
        btn.addEventListener("click", () => {
          $("feeding-food-input").value = btn.dataset.suggestFood;
        });
      });
      sugBox.classList.remove("hidden");
    } else {
      sugBox.innerHTML = "";
      sugBox.classList.add("hidden");
    }

    $("feeding-modal").classList.remove("hidden");
  }

  function renderEntryPhotoPreviews() {
    const row = $("entry-photo-previews");
    row.innerHTML = state.entryPhotos
      .map(
        (src, idx) => `
        <div class="photo-preview-item">
          <img src="${esc(src)}" alt="Фото" />
          <button type="button" class="photo-remove-btn" data-rm-photo="${idx}">✕</button>
        </div>
      `
      )
      .join("");
    row.querySelectorAll("[data-rm-photo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.entryPhotos.splice(Number(btn.dataset.rmPhoto), 1);
        renderEntryPhotoPreviews();
      });
    });
  }

  function openEntryModal(defaultCategory = "note", entry = null) {
    $("entry-modal-title").textContent = entry ? "Редактировать запись" : "Новая запись";
    $("entry-id-input").value = entry?.id || "";
    $("entry-version-input").value = entry?.version || "";
    const cat = entry?.category || defaultCategory;
    renderCategoryPicker(cat);
    $("entry-datetime-input").value = toLocalInputValue(entry?.entry_at);
    $("entry-weight-input").value = entry?.weight_kg ?? "";
    $("entry-title-input").value = entry?.title || "";
    $("entry-content-input").value = entry?.content || "";
    $("entry-health-tag-input").value = entry?.health_tag || "";
    state.entryPhotos = [...(entry?.photos || [])];
    renderEntryPhotoPreviews();
    $("entry-modal").classList.remove("hidden");
  }

  function renderReminderTypePicker(selectedType) {
    const el = $("rem-type-picker");
    el.innerHTML = REMINDER_TYPES.map(
      (t) => `
      <button type="button" class="cat-choice ${t.id === selectedType ? "selected" : ""}" data-rtype="${t.id}">
        ${t.icon} ${t.label}
      </button>
    `
    ).join("");
    el.querySelectorAll("[data-rtype]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el.querySelectorAll("[data-rtype]").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
      });
    });
  }

  function openReminderModal(rem = null) {
    $("reminder-modal-title").textContent = rem ? "Изменить напоминание" : "Новое напоминание";
    $("rem-id-input").value = rem?.id || "";
    $("rem-version-input").value = rem?.version || "";
    renderReminderTypePicker(rem?.type || "medicine");
    $("rem-title-input").value = rem?.title || "";
    const defaultDue = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    $("rem-due-input").value = toLocalInputValue(rem?.due_at || defaultDue);
    $("rem-recurrence-input").value = rem?.recurrence || "none";
    $("rem-notes-input").value = rem?.notes || "";
    $("reminder-modal").classList.remove("hidden");
  }

  function openPetModal(isCreate = false) {
    const pet = isCreate ? null : getActivePet();
    $("pet-modal-title").textContent = pet ? `Профиль: ${pet.name}` : "Новый питомец";
    $("pet-id-input").value = pet?.id || "";
    $("pet-version-input").value = pet?.version || "";
    state.petAvatarData = pet?.avatar_url || "./assets/icon-192.png";
    $("pet-avatar-preview").src = state.petAvatarData;
    $("pet-name-input").value = pet?.name || "";
    $("pet-species-input").value = pet?.species || "Собака";
    $("pet-breed-input").value = pet?.breed || "";
    $("pet-birth-input").value = pet?.birth_date || "";
    $("pet-weight-input").value = pet?.weight_kg ?? "";
    $("pet-features-input").value = pet?.features || "";
    $("pet-vet-name-input").value = pet?.vet_name || "";
    $("pet-vet-phone-input").value = pet?.vet_phone || "";
    $("pet-vet-clinic-input").value = pet?.vet_clinic || "";
    $("pet-vet-address-input").value = pet?.vet_address || "";
    $("pet-modal").classList.remove("hidden");
  }

  function openWeightModal() {
    const pet = getActivePet();
    $("weight-val-input").value = pet?.weight_kg ?? "";
    $("weight-date-input").value = toLocalInputValue();
    $("weight-note-input").value = "";
    $("weight-modal").classList.remove("hidden");
  }

  function openDiaryModal() {
    $("diary-title-input").value = "";
    $("diary-modal").classList.remove("hidden");
  }

  async function syncWeightFromEntry(entryId, payload) {
    const diaryRef = fbDb.collection("diaries").doc(state.activeDiaryId);
    const pet = getActivePet();
    if (!pet || payload.weight_kg == null) return;

    const wlId = `wl_${entryId}`;
    await diaryRef.collection("weight_logs").doc(wlId).set({
      pet_id: pet.id,
      weight_kg: Number(payload.weight_kg),
      measured_at: payload.entry_at || nowIso(),
      note: payload.title || "Запись в дневнике",
      entry_id: entryId,
      created_by: state.user.uid,
      created_by_name: getUserDisplayName(state.user),
      created_at: nowIso(),
    });
    await diaryRef.collection("pets").doc(pet.id).update({
      weight_kg: Number(payload.weight_kg),
      updated_by: state.user.uid,
      updated_by_name: getUserDisplayName(state.user),
      updated_at: nowIso(),
    });
  }

  function nextOccurrenceIso(dueIso, recurrence) {
    const now = new Date();
    const dt = dueIso ? new Date(dueIso) : now;
    const base = dt > now ? dt : now;
    const nxt = new Date(base.getTime());
    if (recurrence === "daily") nxt.setDate(nxt.getDate() + 1);
    else if (recurrence === "weekly") nxt.setDate(nxt.getDate() + 7);
    else if (recurrence === "monthly") nxt.setMonth(nxt.getMonth() + 1);
    else if (recurrence === "yearly") nxt.setFullYear(nxt.getFullYear() + 1);
    else return null;
    return nxt.toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  // ---------------- WINDOW ACTIONS ----------------

  window.__switchTab = (tab) => {
    state.activeTab = tab;
    renderApp();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  window.__openEntryModal = (cat = "note") => {
    if (!getActivePet()) {
      showToast("Сначала создайте профиль питомца", "warn");
      openPetModal(true);
      return;
    }
    openEntryModal(cat, null);
  };
  window.__openFeedingModal = () => {
    if (!getActivePet()) {
      showToast("Сначала создайте профиль питомца", "warn");
      openPetModal(true);
      return;
    }
    openFeedingModal(null);
  };
  window.__editFeeding = (id) => {
    const entry = state.entries.find((e) => e.id === id);
    if (entry) openFeedingModal(entry);
  };
  window.__setFeedingDate = (dateStr) => {
    state.feedingDate = dateStr;
    renderFeeding();
  };
  window.__shiftFeedingDate = (delta) => {
    state.feedingDate = shiftDateStr(getSelectedFeedingDate(), delta);
    renderFeeding();
  };
  window.__editEntry = (id) => {
    const entry = state.entries.find((e) => e.id === id);
    if (entry) openEntryModal(entry.category, entry);
  };
  window.__deleteEntry = async (id) => {
    const entry = state.entries.find((e) => e.id === id);
    if (!entry || !confirm("Удалить эту запись из дневника?")) return;
    await executeOrQueueVersionedOp({
      opId: genId("op"),
      kind: "entry_delete",
      targetId: id,
      base_version: entry.version,
    });
  };
  window.__openReminderModal = () => {
    if (!getActivePet()) {
      showToast("Сначала создайте профиль питомца", "warn");
      openPetModal(true);
      return;
    }
    openReminderModal(null);
  };
  window.__editReminder = (id) => {
    const rem = state.reminders.find((r) => r.id === id);
    if (rem) openReminderModal(rem);
  };
  window.__deleteReminder = async (id) => {
    const rem = state.reminders.find((r) => r.id === id);
    if (!rem || !confirm("Удалить это напоминание?")) return;
    await executeOrQueueVersionedOp({
      opId: genId("op"),
      kind: "reminder_delete",
      targetId: id,
      base_version: rem.version,
    });
  };
  window.__toggleReminder = async (id) => {
    const rem = state.reminders.find((r) => r.id === id);
    if (!rem || !state.activeDiaryId) return;
    const diaryRef = fbDb.collection("diaries").doc(state.activeDiaryId);
    const now = nowIso();
    const userName = getUserDisplayName(state.user);

    if (!rem.is_completed) {
      await diaryRef.collection("reminders").doc(id).update({
        is_completed: true,
        completed_at: now,
        completed_by: state.user.uid,
        completed_by_name: userName,
        version: (rem.version || 1) + 1,
        updated_by: state.user.uid,
        updated_by_name: userName,
        updated_at: now,
      });
      if (rem.recurrence && rem.recurrence !== "none") {
        const nextDue = nextOccurrenceIso(rem.due_at, rem.recurrence);
        if (nextDue) {
          await diaryRef.collection("reminders").doc(genId("rem")).set({
            pet_id: rem.pet_id,
            type: rem.type,
            title: rem.title,
            notes: rem.notes || "",
            due_at: nextDue,
            recurrence: rem.recurrence,
            is_completed: false,
            version: 1,
            created_by: state.user.uid,
            created_by_name: userName,
            created_at: now,
            updated_by: state.user.uid,
            updated_by_name: userName,
            updated_at: now,
            deleted_at: null,
          });
        }
      }
      const catMap = { medicine: "health", vaccine: "health", treatment: "health", vet: "health", other: "care" };
      await diaryRef.collection("entries").doc(genId("ent")).set({
        pet_id: rem.pet_id,
        category: catMap[rem.type] || "care",
        title: `Выполнено: ${rem.title}`,
        content: rem.notes || `Напоминание отмечено выполненным (${userName}).`,
        entry_at: now,
        weight_kg: null,
        health_tag: catMap[rem.type] === "health" ? "Напоминание" : "",
        photos: [],
        version: 1,
        created_by: state.user.uid,
        created_by_name: userName,
        created_at: now,
        updated_by: state.user.uid,
        updated_by_name: userName,
        updated_at: now,
        deleted_at: null,
      });
      showToast("Отмечено выполненным!", "ok");
    } else {
      await diaryRef.collection("reminders").doc(id).update({
        is_completed: false,
        completed_at: null,
        completed_by: null,
        completed_by_name: null,
        version: (rem.version || 1) + 1,
        updated_by: state.user.uid,
        updated_by_name: userName,
        updated_at: now,
      });
    }
  };
  window.__openPetModal = (isCreate) => openPetModal(isCreate);
  window.__openWeightModal = () => openWeightModal();
  window.__openDiaryModal = () => openDiaryModal();
  window.__selectDiary = (diaryId) => {
    state.activeDiaryId = diaryId;
    state.lastInviteUrl = "";
    state.activeTab = "home";
    subscribeActiveDiary(diaryId);
  };
  window.__resetFeedFilters = () => {
    state.feedSearch = "";
    state.feedCategory = "all";
    state.feedDatePreset = "all";
    renderFeed();
  };
  window.__openLightbox = (url) => {
    $("lightbox-img").src = url;
    $("lightbox-modal").classList.remove("hidden");
  };

  // ---------------- EVENT LISTENERS ----------------

  function bindGlobalListeners() {
    // Quick Firebase config paste (when firebase-config.js isn't edited yet)
    $("save-quick-fb-btn").addEventListener("click", () => {
      try {
        const cfg = parseFirebaseConfigInput($("quick-fb-config-input").value);
        if (!cfg.apiKey || !cfg.projectId) {
          throw new Error("Не хватает apiKey или projectId");
        }
        localStorage.setItem("pet_diary_fb_override", JSON.stringify(cfg));
        window.location.reload();
      } catch (err) {
        showToast(err.message, "err");
      }
    });

    // Google Sign-In
    $("google-signin-btn").addEventListener("click", async () => {
      if (!fbAuth) return;
      const provider = new firebase.auth.GoogleAuthProvider();
      try {
        await fbAuth.signInWithPopup(provider);
      } catch (err) {
        if (
          err.code === "auth/popup-blocked" ||
          err.code === "auth/operation-not-supported-in-this-environment"
        ) {
          await fbAuth.signInWithRedirect(provider);
        } else {
          showToast(friendlyAuthError(err), "err");
        }
      }
    });

    // Email Auth mode switch
    document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.authMode = btn.dataset.authMode;
        document.querySelectorAll("[data-auth-mode]").forEach((b) =>
          b.classList.toggle("active", b.dataset.authMode === state.authMode)
        );
        $("auth-name-wrap").classList.toggle("hidden", state.authMode !== "register");
        $("auth-submit-btn").textContent =
          state.authMode === "register" ? "Создать аккаунт и войти" : "Войти в дневник";
      });
    });

    $("auth-email-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!fbAuth) return;
      const email = $("auth-email-input").value.trim();
      const pass = $("auth-pass-input").value;
      const name = $("auth-name-input").value.trim();
      try {
        if (state.authMode === "register") {
          const cred = await fbAuth.createUserWithEmailAndPassword(email, pass);
          if (name) {
            await cred.user.updateProfile({ displayName: name });
            state.user = cred.user;
          }
        } else {
          await fbAuth.signInWithEmailAndPassword(email, pass);
        }
      } catch (err) {
        showToast(friendlyAuthError(err), "err");
      }
    });

    // Nav & header
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => window.__switchTab(btn.dataset.tab));
    });
    $("header-family-btn").addEventListener("click", () => window.__switchTab("profile"));
    $("open-profile-btn").addEventListener("click", () => window.__switchTab("profile"));
    $("sync-pill").addEventListener("click", () => flushPendingOps());
    $("banner-retry-btn").addEventListener("click", async () => {
      if (state.simulatedOffline) state.simulatedOffline = false;
      await fbDb?.enableNetwork().catch(() => {});
      await flushPendingOps();
      updateSyncUI();
    });

    // Modals close
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.closeModal).classList.add("hidden"));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop && backdrop.id !== "conflict-modal") {
          backdrop.classList.add("hidden");
        }
      });
    });
    $("lightbox-close").addEventListener("click", () => $("lightbox-modal").classList.add("hidden"));
    $("lightbox-modal").addEventListener("click", (e) => {
      if (e.target === $("lightbox-modal")) $("lightbox-modal").classList.add("hidden");
    });

    // Entry photos
    $("entry-photo-input").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        if (state.entryPhotos.length >= 4) {
          showToast("Максимум 4 фото в одной записи", "warn");
          break;
        }
        try {
          const dataUrl = await compressImageFile(f);
          state.entryPhotos.push(dataUrl);
        } catch (err) {
          showToast(err.message, "err");
        }
      }
      e.target.value = "";
      renderEntryPhotoPreviews();
    });

    // Entry submit
    $("entry-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("entry-id-input").value;
      const baseVersion = $("entry-version-input").value;
      const selectedCatBtn = $("entry-category-picker").querySelector(".cat-choice.selected");
      const category = selectedCatBtn ? selectedCatBtn.dataset.cat : "note";
      const weightVal = $("entry-weight-input").value;
      const now = nowIso();
      const userName = getUserDisplayName(state.user);

      const payload = {
        pet_id: getActivePet()?.id || "",
        category,
        entry_at: localInputToIso($("entry-datetime-input").value),
        title: $("entry-title-input").value.trim(),
        content: $("entry-content-input").value.trim(),
        weight_kg: weightVal ? Number(weightVal) : null,
        health_tag: category === "health" ? $("entry-health-tag-input").value.trim() : "",
        photos: [...state.entryPhotos],
      };

      $("entry-modal").classList.add("hidden");

      if (id) {
        await executeOrQueueVersionedOp({
          opId: genId("op"),
          kind: "entry_update",
          targetId: id,
          base_version: baseVersion ? Number(baseVersion) : undefined,
          payload,
        });
      } else {
        const newId = genId("ent");
        const ref = fbDb.collection("diaries").doc(state.activeDiaryId).collection("entries").doc(newId);
        await ref.set({
          ...payload,
          version: 1,
          created_by: state.user.uid,
          created_by_name: userName,
          created_at: now,
          updated_by: state.user.uid,
          updated_by_name: userName,
          updated_at: now,
          deleted_at: null,
        });
        if (payload.weight_kg != null) {
          await syncWeightFromEntry(newId, payload);
        }
        showToast(isOffline() ? "Сохранено на устройстве (офлайн)" : "Запись добавлена", isOffline() ? "warn" : "ok");
      }
    });

    // Feeding submit
    $("feeding-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("feeding-id-input").value;
      const baseVersion = $("feeding-version-input").value;
      const dateStr = $("feeding-date-input").value || getSelectedFeedingDate();
      const timeStr = $("feeding-time-input").value || "09:00";
      const food = $("feeding-food-input").value.trim();
      const note = $("feeding-note-input").value.trim();
      if (!food) return;

      const now = nowIso();
      const userName = getUserDisplayName(state.user);
      const payload = {
        pet_id: getActivePet()?.id || "",
        category: "feeding",
        entry_at: localInputToIso(`${dateStr}T${timeStr}`),
        title: food,
        content: note,
        weight_kg: null,
        health_tag: "",
        photos: [],
      };

      state.feedingDate = dateStr;
      $("feeding-modal").classList.add("hidden");

      if (id) {
        await executeOrQueueVersionedOp({
          opId: genId("op"),
          kind: "entry_update",
          targetId: id,
          base_version: baseVersion ? Number(baseVersion) : undefined,
          payload,
        });
      } else {
        const newId = genId("ent");
        await fbDb.collection("diaries").doc(state.activeDiaryId).collection("entries").doc(newId).set({
          ...payload,
          version: 1,
          created_by: state.user.uid,
          created_by_name: userName,
          created_at: now,
          updated_by: state.user.uid,
          updated_by_name: userName,
          updated_at: now,
          deleted_at: null,
        });
        showToast(isOffline() ? "Кормление сохранено офлайн" : "Кормление записано", isOffline() ? "warn" : "ok");
      }
    });

    // Reminder submit
    $("reminder-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = $("rem-id-input").value;
      const baseVersion = $("rem-version-input").value;
      const selectedBtn = $("rem-type-picker").querySelector(".cat-choice.selected");
      const now = nowIso();
      const userName = getUserDisplayName(state.user);

      const payload = {
        pet_id: getActivePet()?.id || "",
        type: selectedBtn ? selectedBtn.dataset.rtype : "other",
        title: $("rem-title-input").value.trim(),
        due_at: localInputToIso($("rem-due-input").value),
        recurrence: $("rem-recurrence-input").value,
        notes: $("rem-notes-input").value.trim(),
      };
      $("reminder-modal").classList.add("hidden");

      if (id) {
        await executeOrQueueVersionedOp({
          opId: genId("op"),
          kind: "reminder_update",
          targetId: id,
          base_version: baseVersion ? Number(baseVersion) : undefined,
          payload,
        });
      } else {
        const newId = genId("rem");
        await fbDb.collection("diaries").doc(state.activeDiaryId).collection("reminders").doc(newId).set({
          ...payload,
          is_completed: false,
          completed_at: null,
          completed_by: null,
          completed_by_name: null,
          version: 1,
          created_by: state.user.uid,
          created_by_name: userName,
          created_at: now,
          updated_by: state.user.uid,
          updated_by_name: userName,
          updated_at: now,
          deleted_at: null,
        });
        showToast(isOffline() ? "Напоминание сохранено офлайн" : "Напоминание создано", isOffline() ? "warn" : "ok");
      }
    });

    // Pet avatar
    $("pet-avatar-file").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        state.petAvatarData = await compressImageFile(file, 420, 0.78);
        $("pet-avatar-preview").src = state.petAvatarData;
      } catch (err) {
        showToast(err.message, "err");
      }
      e.target.value = "";
    });

    // Pet submit
    $("pet-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const petId = $("pet-id-input").value;
      const baseVersion = $("pet-version-input").value;
      const weightVal = $("pet-weight-input").value;
      const now = nowIso();
      const userName = getUserDisplayName(state.user);

      const payload = {
        name: $("pet-name-input").value.trim(),
        species: $("pet-species-input").value,
        breed: $("pet-breed-input").value.trim(),
        birth_date: $("pet-birth-input").value,
        weight_kg: weightVal ? Number(weightVal) : null,
        avatar_url: state.petAvatarData || "./assets/icon-192.png",
        features: $("pet-features-input").value.trim(),
        vet_name: $("pet-vet-name-input").value.trim(),
        vet_phone: $("pet-vet-phone-input").value.trim(),
        vet_clinic: $("pet-vet-clinic-input").value.trim(),
        vet_address: $("pet-vet-address-input").value.trim(),
      };
      $("pet-modal").classList.add("hidden");

      if (petId) {
        await executeOrQueueVersionedOp({
          opId: genId("op"),
          kind: "pet_update",
          targetId: petId,
          base_version: baseVersion ? Number(baseVersion) : undefined,
          payload,
        });
      } else {
        const newPetId = genId("pet");
        const diaryRef = fbDb.collection("diaries").doc(state.activeDiaryId);
        await diaryRef.collection("pets").doc(newPetId).set({
          ...payload,
          version: 1,
          updated_by: state.user.uid,
          updated_by_name: userName,
          updated_at: now,
        });
        if (payload.weight_kg != null) {
          await diaryRef.collection("weight_logs").doc(genId("wl")).set({
            pet_id: newPetId,
            weight_kg: Number(payload.weight_kg),
            measured_at: now,
            note: "Начальный вес в профиле",
            created_by: state.user.uid,
            created_by_name: userName,
            created_at: now,
          });
        }
        showToast("Профиль питомца создан!", "ok");
      }
    });

    // Weight submit
    $("weight-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pet = getActivePet();
      if (!pet) return;
      const val = Number($("weight-val-input").value);
      const now = nowIso();
      const userName = getUserDisplayName(state.user);
      const diaryRef = fbDb.collection("diaries").doc(state.activeDiaryId);

      $("weight-modal").classList.add("hidden");
      await diaryRef.collection("weight_logs").doc(genId("wl")).set({
        pet_id: pet.id,
        weight_kg: val,
        measured_at: localInputToIso($("weight-date-input").value),
        note: $("weight-note-input").value.trim(),
        created_by: state.user.uid,
        created_by_name: userName,
        created_at: now,
      });
      await diaryRef.collection("pets").doc(pet.id).update({
        weight_kg: val,
        updated_by: state.user.uid,
        updated_by_name: userName,
        updated_at: now,
      });
      showToast("Вес записан", "ok");
    });

    // Diary submit
    $("diary-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = $("diary-title-input").value.trim();
      if (!title || !state.user) return;
      const now = nowIso();
      const diaryId = genId("diary");
      const userName = getUserDisplayName(state.user);

      $("diary-modal").classList.add("hidden");
      await fbDb.collection("diaries").doc(diaryId).set({
        title,
        createdBy: state.user.uid,
        createdByName: userName,
        memberIds: [state.user.uid],
        members: {
          [state.user.uid]: {
            uid: state.user.uid,
            name: userName,
            email: state.user.email || "",
            role: "owner",
            color: "#D47452",
            joinedAt: now,
          },
        },
        createdAt: now,
        updatedAt: now,
      });
      window.__selectDiary(diaryId);
      showToast(`Дневник «${title}» создан`, "ok");
    });

    // Browser network status
    window.addEventListener("offline", () => {
      state.browserOffline = true;
      updateSyncUI();
      showToast("Связь потеряна — работаем офлайн", "warn");
    });
    window.addEventListener("online", async () => {
      state.browserOffline = false;
      updateSyncUI();
      if (!state.simulatedOffline) {
        await flushPendingOps();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindGlobalListeners();
    bootstrap();
  });
})();
