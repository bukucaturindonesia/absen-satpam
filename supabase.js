import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const SUPABASE_URL = "https://txyluujmnhfqpzsghfme.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_4xI2Fk6UBYCQFfkccbbGsw_rnw8sS-2";
export const STORAGE_BUCKET = "attendance-selfies";

export const isDemoMode = new URLSearchParams(window.location.search).get("demo") === "1";
export const isConfigured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("YOUR_") &&
  !SUPABASE_ANON_KEY.includes("YOUR_");

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    })
  : null;

const DEMO_GUARDS_KEY = "siagakantor_demo_guards";
const DEMO_ATTENDANCE_KEY = "siagakantor_demo_attendance";
const DEMO_ADMIN_KEY = "siagakantor_demo_admin";

function uuid() {
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function localDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Makassar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function demoRead(key, fallback = []) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

function demoWrite(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function seedDemoData() {
  if (!isDemoMode || localStorage.getItem(DEMO_GUARDS_KEY)) return;

  const guards = [
    { id: "11111111-1111-4111-8111-111111111111", name: "Budi Santoso", pin: "1234", shift: "Pagi", phone: "081234567801", is_active: true, created_at: new Date().toISOString() },
    { id: "22222222-2222-4222-8222-222222222222", name: "Andi Pratama", pin: "2345", shift: "Pagi", phone: "081234567802", is_active: true, created_at: new Date().toISOString() },
    { id: "33333333-3333-4333-8333-333333333333", name: "Rizal Maulana", pin: "3456", shift: "Malam", phone: "081234567803", is_active: true, created_at: new Date().toISOString() },
    { id: "44444444-4444-4444-8444-444444444444", name: "Dedi Irawan", pin: "4567", shift: "Siang", phone: "081234567804", is_active: false, created_at: new Date().toISOString() }
  ];

  const today = localDateKey();
  const start = new Date(`${today}T07:18:00+08:00`);
  const late = new Date(`${today}T07:43:00+08:00`);
  const end = new Date(`${today}T16:12:00+08:00`);
  const attendance = [
    {
      id: uuid(),
      guard_id: guards[1].id,
      guard_name: guards[1].name,
      date: today,
      check_in_time: start.toISOString(),
      check_out_time: end.toISOString(),
      work_duration: "8 jam 54 menit",
      status: "Hadir",
      latitude: -2.68028,
      longitude: 118.88666,
      selfie_url: "",
      created_at: start.toISOString()
    },
    {
      id: uuid(),
      guard_id: guards[2].id,
      guard_name: guards[2].name,
      date: today,
      check_in_time: late.toISOString(),
      check_out_time: null,
      work_duration: null,
      status: "Terlambat",
      latitude: -2.6767,
      longitude: 118.8885,
      selfie_url: "",
      created_at: late.toISOString()
    }
  ];

  demoWrite(DEMO_GUARDS_KEY, guards);
  demoWrite(DEMO_ATTENDANCE_KEY, attendance);
}

seedDemoData();

function requireBackend() {
  if (!isDemoMode && !isConfigured) {
    throw new Error("Supabase belum dikonfigurasi. Isi URL dan anon key di supabase.js.");
  }
}

function throwIfError(error) {
  if (error) throw new Error(error.message || "Terjadi kesalahan pada Supabase.");
}

function publicGuard(guard) {
  const { pin: _pin, ...safeGuard } = guard;
  return safeGuard;
}

async function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Foto gagal dibaca."));
    reader.readAsDataURL(file);
  });
}

export const api = {
  async loginGuard(name, pin) {
    requireBackend();
    if (isDemoMode) {
      const guard = demoRead(DEMO_GUARDS_KEY).find(
        (item) => item.is_active && item.name.toLowerCase() === name.trim().toLowerCase() && item.pin === pin
      );
      if (!guard) throw new Error("Nama atau PIN tidak sesuai.");
      return publicGuard(guard);
    }

    const { data, error } = await supabase.rpc("login_guard", {
      p_name: name.trim(),
      p_pin: pin
    });
    throwIfError(error);
    if (!data?.length) throw new Error("Nama atau PIN tidak sesuai.");
    return data[0];
  },

  async adminLogin(email, password) {
    requireBackend();
    if (isDemoMode) {
      if (email !== "admin@demo.id" || password !== "admin123") {
        throw new Error("Email atau password admin tidak sesuai.");
      }
      const session = { user: { email } };
      sessionStorage.setItem(DEMO_ADMIN_KEY, JSON.stringify(session));
      return session;
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    throwIfError(error);
    return data.session;
  },

  async adminSession() {
    requireBackend();
    if (isDemoMode) {
      try {
        return JSON.parse(sessionStorage.getItem(DEMO_ADMIN_KEY));
      } catch {
        return null;
      }
    }
    const { data, error } = await supabase.auth.getSession();
    throwIfError(error);
    return data.session;
  },

  async adminLogout() {
    if (isDemoMode) {
      sessionStorage.removeItem(DEMO_ADMIN_KEY);
      return;
    }
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      throwIfError(error);
    }
  },

  async listGuards() {
    requireBackend();
    if (isDemoMode) {
      return demoRead(DEMO_GUARDS_KEY).map(publicGuard).sort((a, b) => a.name.localeCompare(b.name));
    }

    const { data, error } = await supabase
      .from("guards")
      .select("id,name,shift,phone,is_active,created_at")
      .order("name");
    throwIfError(error);
    return data || [];
  },

  async createGuard(payload) {
    requireBackend();
    if (isDemoMode) {
      const guards = demoRead(DEMO_GUARDS_KEY);
      const duplicate = guards.some((guard) => guard.name.toLowerCase() === payload.name.toLowerCase());
      if (duplicate) throw new Error("Nama satpam sudah terdaftar.");
      guards.push({ id: uuid(), ...payload, created_at: new Date().toISOString() });
      demoWrite(DEMO_GUARDS_KEY, guards);
      return;
    }

    const { error } = await supabase.from("guards").insert(payload);
    throwIfError(error);
  },

  async updateGuard(id, payload) {
    requireBackend();
    if (isDemoMode) {
      const guards = demoRead(DEMO_GUARDS_KEY);
      const index = guards.findIndex((guard) => guard.id === id);
      if (index < 0) throw new Error("Data satpam tidak ditemukan.");
      guards[index] = { ...guards[index], ...payload };
      demoWrite(DEMO_GUARDS_KEY, guards);
      return;
    }

    const { error } = await supabase.from("guards").update(payload).eq("id", id);
    throwIfError(error);
  },

  async listAttendance(startDate, endDate) {
    requireBackend();
    if (isDemoMode) {
      return demoRead(DEMO_ATTENDANCE_KEY)
        .filter((item) => item.date >= startDate && item.date <= endDate)
        .sort((a, b) => b.date.localeCompare(a.date) || String(a.check_in_time).localeCompare(String(b.check_in_time)));
    }

    const { data, error } = await supabase
      .from("attendance")
      .select("*")
      .gte("date", startDate)
      .lte("date", endDate)
      .order("date", { ascending: false })
      .order("check_in_time", { ascending: true });
    throwIfError(error);
    return data || [];
  },

  async getDailyAttendance(guardId, pin, date) {
    requireBackend();
    if (isDemoMode) {
      return demoRead(DEMO_ATTENDANCE_KEY).find((item) => item.guard_id === guardId && item.date === date) || null;
    }

    const { data, error } = await supabase.rpc("get_guard_daily_attendance", {
      p_guard_id: guardId,
      p_pin: pin,
      p_date: date
    });
    throwIfError(error);
    return data?.[0] || null;
  },

  async uploadSelfie(file, guardId, date) {
    requireBackend();
    if (isDemoMode) return fileToDataUrl(file);

    const extension = file.type === "image/png" ? "png" : "jpg";
    const path = `${guardId}/${date}/${Date.now()}-${uuid()}.${extension}`;
    const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, {
      cacheControl: "3600",
      contentType: file.type || "image/jpeg",
      upsert: false
    });
    throwIfError(error);
    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
    return data.publicUrl;
  },

  async checkIn(payload) {
    requireBackend();
    if (isDemoMode) {
      const guards = demoRead(DEMO_GUARDS_KEY);
      const guard = guards.find((item) => item.id === payload.guardId && item.pin === payload.pin && item.is_active);
      if (!guard) throw new Error("Akun satpam tidak valid.");
      const attendance = demoRead(DEMO_ATTENDANCE_KEY);
      if (attendance.some((item) => item.guard_id === guard.id && item.date === payload.date)) {
        throw new Error("Anda sudah absen masuk hari ini.");
      }
      const localTime = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Makassar",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(payload.checkInTime));
      const record = {
        id: uuid(),
        guard_id: guard.id,
        guard_name: guard.name,
        date: payload.date,
        check_in_time: payload.checkInTime,
        check_out_time: null,
        work_duration: null,
        status: localTime > "07:35" ? "Terlambat" : "Hadir",
        latitude: payload.latitude,
        longitude: payload.longitude,
        selfie_url: payload.selfieUrl,
        created_at: new Date().toISOString()
      };
      attendance.push(record);
      demoWrite(DEMO_ATTENDANCE_KEY, attendance);
      return record;
    }

    const { data, error } = await supabase.rpc("guard_check_in", {
      p_guard_id: payload.guardId,
      p_pin: payload.pin,
      p_date: payload.date,
      p_check_in_time: payload.checkInTime,
      p_latitude: payload.latitude,
      p_longitude: payload.longitude,
      p_selfie_url: payload.selfieUrl
    });
    throwIfError(error);
    return Array.isArray(data) ? data[0] : data;
  },

  async checkOut(payload) {
    requireBackend();
    if (isDemoMode) {
      const guards = demoRead(DEMO_GUARDS_KEY);
      const guard = guards.find((item) => item.id === payload.guardId && item.pin === payload.pin && item.is_active);
      if (!guard) throw new Error("Akun satpam tidak valid.");
      const attendance = demoRead(DEMO_ATTENDANCE_KEY);
      const index = attendance.findIndex((item) => item.guard_id === guard.id && item.date === payload.date);
      if (index < 0) throw new Error("Anda belum absen masuk hari ini.");
      if (attendance[index].check_out_time) throw new Error("Anda sudah absen pulang hari ini.");
      const start = new Date(attendance[index].check_in_time);
      const end = new Date(payload.checkOutTime);
      const minutes = Math.max(0, Math.floor((end - start) / 60000));
      attendance[index].check_out_time = payload.checkOutTime;
      attendance[index].work_duration = `${Math.floor(minutes / 60)} jam ${minutes % 60} menit`;
      demoWrite(DEMO_ATTENDANCE_KEY, attendance);
      return attendance[index];
    }

    const { data, error } = await supabase.rpc("guard_check_out", {
      p_guard_id: payload.guardId,
      p_pin: payload.pin,
      p_date: payload.date,
      p_check_out_time: payload.checkOutTime
    });
    throwIfError(error);
    return Array.isArray(data) ? data[0] : data;
  }
};
