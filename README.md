# SiagaKantor

Aplikasi web absensi satpam berbasis HTML, CSS, JavaScript, dan Supabase. Aplikasi dapat dipasang sebagai situs statis di Vercel atau GitHub Pages.

## Fitur

- Login satpam dengan nama dan PIN.
- Jam WITA realtime, shift, GPS, selfie kamera HP, absen masuk, dan absen pulang.
- Batas satu kali absen masuk dan pulang per satpam per hari.
- Status otomatis `Hadir` atau `Terlambat` dengan batas pukul 07:35 WITA.
- Durasi kerja otomatis.
- Login admin melalui Supabase Auth.
- Rekap harian, rekap bulanan, filter, Google Maps, foto selfie, CSV, dan Excel.
- Tambah, edit, aktifkan, dan nonaktifkan satpam.
- Tampilan responsif untuk HP dan desktop.

## 1. Membuat Project Supabase

1. Buat project di [Supabase](https://supabase.com/dashboard).
2. Buka **SQL Editor**.
3. Jalankan seluruh SQL berikut.

```sql
create extension if not exists pgcrypto;

create table public.guards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin text not null,
  shift text not null,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index guards_name_lower_unique on public.guards(lower(name));

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  guard_id uuid not null references public.guards(id),
  guard_name text not null,
  date date not null,
  check_in_time timestamptz,
  check_out_time timestamptz,
  work_duration text,
  status text,
  latitude numeric,
  longitude numeric,
  selfie_url text,
  created_at timestamptz not null default now(),
  constraint attendance_guard_date_unique unique (guard_id, date),
  constraint attendance_status_check check (status in ('Hadir', 'Terlambat'))
);

create index attendance_date_idx on public.attendance(date);
create index attendance_guard_id_idx on public.attendance(guard_id);

alter table public.guards enable row level security;
alter table public.attendance enable row level security;

create policy "admin can read guards"
on public.guards for select
to authenticated
using (true);

create policy "admin can insert guards"
on public.guards for insert
to authenticated
with check (true);

create policy "admin can update guards"
on public.guards for update
to authenticated
using (true)
with check (true);

create policy "admin can read attendance"
on public.attendance for select
to authenticated
using (true);

create policy "admin can update attendance"
on public.attendance for update
to authenticated
using (true)
with check (true);

create or replace function public.login_guard(p_name text, p_pin text)
returns table (
  id uuid,
  name text,
  shift text,
  phone text,
  is_active boolean,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select g.id, g.name, g.shift, g.phone, g.is_active, g.created_at
  from public.guards g
  where lower(g.name) = lower(trim(p_name))
    and g.pin = p_pin
    and g.is_active = true
  limit 1;
$$;

create or replace function public.get_guard_daily_attendance(
  p_guard_id uuid,
  p_pin text,
  p_date date
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.guards
    where id = p_guard_id and pin = p_pin and is_active = true
  ) then
    raise exception 'Akun satpam tidak valid.';
  end if;

  return query
  select a.*
  from public.attendance a
  where a.guard_id = p_guard_id and a.date = p_date
  limit 1;
end;
$$;

create or replace function public.guard_check_in(
  p_guard_id uuid,
  p_pin text,
  p_date date,
  p_check_in_time timestamptz,
  p_latitude numeric,
  p_longitude numeric,
  p_selfie_url text
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_guard public.guards%rowtype;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Makassar')::date;
  v_status text;
  v_id uuid;
begin
  select * into v_guard
  from public.guards
  where id = p_guard_id and pin = p_pin and is_active = true;

  if not found then
    raise exception 'Akun satpam tidak valid.';
  end if;

  if p_date <> v_today then
    raise exception 'Tanggal absensi tidak sesuai tanggal server.';
  end if;

  if exists (
    select 1 from public.attendance
    where guard_id = p_guard_id and date = v_today
  ) then
    raise exception 'Anda sudah absen masuk hari ini.';
  end if;

  if (v_now at time zone 'Asia/Makassar')::time > time '07:35' then
    v_status := 'Terlambat';
  else
    v_status := 'Hadir';
  end if;

  insert into public.attendance (
    guard_id, guard_name, date, check_in_time, status,
    latitude, longitude, selfie_url
  )
  values (
    v_guard.id, v_guard.name, v_today, v_now, v_status,
    p_latitude, p_longitude, p_selfie_url
  )
  returning attendance.id into v_id;

  return query select a.* from public.attendance a where a.id = v_id;
end;
$$;

create or replace function public.guard_check_out(
  p_guard_id uuid,
  p_pin text,
  p_date date,
  p_check_out_time timestamptz
)
returns setof public.attendance
language plpgsql
security definer
set search_path = public
as $$
declare
  v_guard public.guards%rowtype;
  v_record public.attendance%rowtype;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Makassar')::date;
  v_minutes integer;
begin
  select * into v_guard
  from public.guards
  where id = p_guard_id and pin = p_pin and is_active = true;

  if not found then
    raise exception 'Akun satpam tidak valid.';
  end if;

  if p_date <> v_today then
    raise exception 'Tanggal absensi tidak sesuai tanggal server.';
  end if;

  select * into v_record
  from public.attendance
  where guard_id = p_guard_id and date = v_today
  for update;

  if not found then
    raise exception 'Anda belum absen masuk hari ini.';
  end if;

  if v_record.check_out_time is not null then
    raise exception 'Anda sudah absen pulang hari ini.';
  end if;

  v_minutes := greatest(
    0,
    floor(extract(epoch from (v_now - v_record.check_in_time)) / 60)::integer
  );

  update public.attendance
  set
    check_out_time = v_now,
    work_duration = format(
      '%s jam %s menit',
      v_minutes / 60,
      mod(v_minutes, 60)
    )
  where id = v_record.id;

  return query select a.* from public.attendance a where a.id = v_record.id;
end;
$$;

revoke all on function public.login_guard(text, text) from public;
revoke all on function public.get_guard_daily_attendance(uuid, text, date) from public;
revoke all on function public.guard_check_in(uuid, text, date, timestamptz, numeric, numeric, text) from public;
revoke all on function public.guard_check_out(uuid, text, date, timestamptz) from public;

grant execute on function public.login_guard(text, text) to anon, authenticated;
grant execute on function public.get_guard_daily_attendance(uuid, text, date) to anon, authenticated;
grant execute on function public.guard_check_in(uuid, text, date, timestamptz, numeric, numeric, text) to anon, authenticated;
grant execute on function public.guard_check_out(uuid, text, date, timestamptz) to anon, authenticated;
```

Parameter waktu dari browser tetap dikirim untuk kompatibilitas API, tetapi fungsi database memakai waktu server Supabase sebagai sumber waktu resmi.

## 2. Membuat Storage Selfie

Jalankan SQL berikut di **SQL Editor**:

```sql
insert into storage.buckets (id, name, public)
values ('attendance-selfies', 'attendance-selfies', true)
on conflict (id) do update set public = true;

create policy "public can view attendance selfies"
on storage.objects for select
to public
using (bucket_id = 'attendance-selfies');

create policy "guards can upload attendance selfies"
on storage.objects for insert
to anon, authenticated
with check (bucket_id = 'attendance-selfies');
```

Bucket dibuat public agar dashboard dapat menampilkan selfie melalui URL. Untuk lingkungan perusahaan dengan persyaratan privasi ketat, gunakan bucket private dan signed URL melalui Edge Function.

## 3. Membuat Admin

1. Buka **Authentication > Users** di Supabase.
2. Klik **Add user**.
3. Masukkan email dan password admin.
4. Aktifkan opsi agar user langsung terkonfirmasi.

Kebijakan RLS di atas menganggap seluruh akun Supabase Auth adalah admin. Jangan membuat akun Auth untuk satpam. Satpam menggunakan tabel `guards` dan fungsi login khusus.

## 4. Menambahkan Satpam Awal

Admin dapat menambah satpam dari dashboard. Alternatifnya, jalankan:

```sql
insert into public.guards (name, pin, shift, phone)
values
  ('Budi Santoso', '1234', 'Pagi', '081234567890'),
  ('Andi Pratama', '2345', 'Malam', '081234567891');
```

Struktur yang diminta menyimpan PIN sebagai teks. Untuk penggunaan produksi berskala besar, ubah implementasi ke hash PIN menggunakan `crypt()` dari `pgcrypto`.

## 5. Menghubungkan Aplikasi

Buka `supabase.js`, lalu ganti:

```js
export const SUPABASE_URL = "YOUR_SUPABASE_URL";
export const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
```

Nilainya tersedia di **Project Settings > API**:

- Project URL untuk `SUPABASE_URL`.
- Publishable/anon key untuk `SUPABASE_ANON_KEY`.

Jangan pernah memasukkan `service_role` key ke aplikasi web.

## 6. Menjalankan dan Menguji

Kamera dan GPS memerlukan HTTPS atau `localhost`. Jalankan melalui server lokal, bukan dengan membuka file HTML langsung.

Mode demo tersedia tanpa Supabase:

```text
http://localhost:PORT/index.html?demo=1
```

Akun demo:

- Satpam: `Budi Santoso` / PIN `1234`
- Admin: `admin@demo.id` / password `admin123`

Data mode demo disimpan di browser dan tidak dikirim ke Supabase.

## 7. Deploy ke Vercel

1. Upload folder ini ke repository GitHub.
2. Di Vercel, pilih **Add New Project** dan hubungkan repository.
3. Framework preset: **Other**.
4. Build command dan output directory dapat dikosongkan.
5. Deploy.

## 8. Deploy ke GitHub Pages

1. Push semua file ke branch utama repository.
2. Buka **Settings > Pages**.
3. Pilih **Deploy from a branch**.
4. Pilih branch utama dan folder `/ (root)`.
5. Simpan dan tunggu URL Pages aktif.

## Struktur File

```text
index.html     Pemilih akses satpam atau admin
login.html     Login satpam
absen.html     Absensi masuk dan pulang
admin.html     Login dan dashboard admin
style.css      Desain responsif
script.js      Logika aplikasi
supabase.js    Konfigurasi dan layanan data Supabase
README.md      Panduan setup dan deployment
```

## Catatan Browser HP

- Berikan izin kamera dan lokasi saat diminta.
- Gunakan Chrome, Safari, atau browser modern.
- GPS biasanya lebih akurat saat perangkat berada di area terbuka.
- Batas keterlambatan menggunakan zona waktu `Asia/Makassar` (WITA).
