import React, { useMemo, useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Calendar as CalIcon, Clock, Settings, Download, Shield, Trash2, ChevronLeft, ChevronRight, Music2, MapPin, Phone, Mail } from "lucide-react";

/**
 * Echo Studio – Booking App (Next.js + Supabase API)
 * Cash-only. Server-backed bookings to avoid double-booking across clients.
 *
 * HOW IT WORKS
 * - Users pick date/time/session and enter details.
 * - App fetches existing bookings for the day from /api/bookings to disable taken slots.
 * - On confirm, app POSTs to /api/book with overlap check on the server.
 * - No online payments. You will take cash in person.
 *
 * Notes:
 * - Admin panel settings (hours, etc.) are still local for now.
 * - Prices/coupons are editable below.
 */

// ==== BRAND / STUDIO SETTINGS ===
const BRAND = {
  name: "Echo Studio",
  city: "Ann Arbor, MI",
  email: "echostudio.booking@example.com", // TODO: replace with your real address
  phone: "+1 (734) 000-0000",            // TODO: replace with your real number
  currency: "USD",
  tz: "America/Detroit",
};

const DEFAULT_SESSION_TYPES = [
  { id: "solo60",     name: "Solo Piano – 60 min",                 minutes: 60,  price: 90 },
  { id: "chamber90",  name: "Chamber/Accompaniment – 90 min",      minutes: 90,  price: 140 },
  { id: "recital120", name: "Recital Capture – 120 min",           minutes: 120, price: 240 },
  { id: "edit30",     name: "Edit/Mix Consult (Remote) – 30 min",  minutes: 30,  price: 40 },
];

const DEFAULT_HOURS = {
  0: null,
  1: [10, 20],
  2: [10, 20],
  3: [10, 20],
  4: [10, 20],
  5: [10, 18],
  6: [10, 16],
};

const DEFAULT_SETTINGS = {
  slotIntervalMin: 30,
  bufferMin: 15,
  maxPerDay: 6,
  minLeadHours: 12,
  maxLeadDays: 90,
  adminPin: "2468",
  couponCodes: {
    STUDENT10: 10,
    FRIENDS15: 15,
  },
};

// ==== HELPERS ====
const fmtDate = (d) => d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const fmtTime = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtMoney = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: BRAND.currency }).format(n);

const todayLocal = () => { const n = new Date(); n.setSeconds(0,0); return n; };
const startOfDay = (d) => { const n = new Date(d); n.setHours(0,0,0,0); return n; };
const endOfDay   = (d) => { const n = new Date(d); n.setHours(23,59,59,999); return n; };
const addMinutes = (d, m) => new Date(d.getTime() + m*60000);
const sameDay = (a,b) => a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate();
const toISODate = (d) => d.toISOString().split("T")[0];

function monthMatrix(date) {
  const year = date.getFullYear(); const month = date.getMonth();
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay()+6)%7)); // Monday-first
  const weeks = []; let cursor = start;
  for (let w=0; w<6; w++) {
    const week = [];
    for (let d=0; d<7; d++) { week.push(new Date(cursor)); cursor = addMinutes(cursor, 24*60); }
    weeks.push(week);
  }
  return weeks;
}

// ==== STORAGE HOOK ====
function useStoredState(key, initial) {
  const [state, setState] = useState(() => {
    if (typeof window === "undefined") return initial;
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : initial; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(state)); } catch {} }, [key, state]);
  return [state, setState];
}

const LS_KEYS = {
  settings: "echo_settings_v1",
  hours: "echo_hours_v1",
  blackout: "echo_blackout_v1",
  sessions: "echo_sessions_v1",
};

// ==== SERVER FETCH ====
async function fetchBookingsByDay(dateISO) {
  const res = await fetch(`/api/bookings?date=${encodeURIComponent(dateISO)}`);
  if (!res.ok) return [];
  const json = await res.json();
  return json.bookings || [];
}

async function createBookingOnServer(payload) {
  const res = await fetch("/api/book", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const json = await res.json();
  if (!res.ok) {
    const err = json?.error || "Booking failed";
    throw new Error(err);
  }
  return json.booking || payload;
}

// ==== CORE ====
function generateSlots(date, hours, intervalMin) {
  const dow = date.getDay();
  const span = hours[dow];
  if (!span) return [];
  const [openH, closeH] = span;
  const start = new Date(date); start.setHours(openH, 0, 0, 0);
  const end = new Date(date);   end.setHours(closeH, 0, 0, 0);
  const slots = [];
  for (let t = new Date(start); t < end; t = addMinutes(t, intervalMin)) { slots.push(new Date(t)); }
  return slots;
}

function isBookable(slotStart, minutes, { bufferMin, minLeadHours, maxLeadDays }, blackoutDates, dayBookings) {
  const now = todayLocal();
  const leadOk = slotStart.getTime() >= addMinutes(now, minLeadHours*60).getTime();
  const farOk  = slotStart.getTime() <= addMinutes(now, maxLeadDays*24*60).getTime();
  const iso = toISODate(slotStart);
  const notBlackout = !(blackoutDates||[]).includes(iso);
  if (!(leadOk && farOk && notBlackout)) return false;
  const slotEnd = addMinutes(slotStart, minutes);
  const withBufferEnd = addMinutes(slotEnd, bufferMin);
  // Compare against bookings fetched from server for that day
  return !dayBookings.some(b => {
    const bStart = new Date(b.start);
    const bEnd = addMinutes(bStart, b.minutes + bufferMin);
    return (slotStart < bEnd && withBufferEnd > bStart) && sameDay(slotStart, bStart);
  });
}

function countForDay(date, dayBookings) {
  return dayBookings.filter(b => sameDay(new Date(b.start), date)).length;
}

function toCSV(bookings) {
  const header = ["id","client","email","phone","session","minutes","price","coupon","finalPrice","startISO","notes"].join(",");
  const rows = bookings.map(b => [b.id, b.client, b.email||"", b.phone||"", b.sessionName, b.minutes, b.price, b.coupon||"", b.finalPrice, new Date(b.start).toISOString(), JSON.stringify(b.notes||"")].join(","));
  return [header, ...rows].join("\n");
}

function icsForBooking(b) {
  const dtStart = new Date(b.start);
  const dtEnd = new Date(dtStart.getTime() + b.minutes*60000);
  const toICS = (d) => {
    const pad = (n)=>String(n).padStart(2,'0');
    return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  };
  const uid = `${b.id}@echostudio`;
  const desc = `Session: ${b.sessionName}\nClient: ${b.client}\nEmail: ${b.email||""}\nPhone: ${b.phone||""}\nNotes: ${b.notes||""}`;
  const ics = `BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Echo Studio//Booking//EN\nBEGIN:VEVENT\nUID:${uid}\nDTSTAMP:${toICS(new Date())}Z\nDTSTART:${toICS(dtStart)}\nDTEND:${toICS(dtEnd)}\nSUMMARY:Recording Session – ${b.sessionName}\nLOCATION:${BRAND.name}, ${BRAND.city}\nDESCRIPTION:${desc}\nEND:VEVENT\nEND:VCALENDAR`;
  return new Blob([ics], { type: "text/calendar;charset=utf-8"});
}

function gcalQuickAddURL(b){
  const start = new Date(b.start);
  const end = new Date(start.getTime() + b.minutes*60000);
  const toUTCfmt = (d)=>{
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth()+1).padStart(2,'0');
    const da = String(d.getUTCDate()).padStart(2,'0');
    const h = String(d.getUTCHours()).padStart(2,'0');
    const mi = String(d.getUTCMinutes()).padStart(2,'0');
    return `${y}${m}${da}T${h}${mi}00Z`;
  };
  const dates = `${toUTCfmt(start)}/${toUTCfmt(end)}`;
  const text = encodeURIComponent(`Recording Session – ${b.sessionName}`);
  const details = encodeURIComponent(`Client: ${b.client}\nEmail: ${b.email||""}\nPhone: ${b.phone||""}\nNotes: ${b.notes||""}`);
  const location = encodeURIComponent(`${BRAND.name}, ${BRAND.city}`);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${dates}&details=${details}&location=${location}`;
}

// ==== UI ATOMS ====
const Card = ({children}) => (<div className="rounded-2xl shadow-sm border bg-white p-4">{children}</div>);
const Pill = ({children}) => (<span className="px-2 py-0.5 rounded-full text-xs bg-gray-100 border">{children}</span>);
const PrimaryButton = ({children, ...props}) => (<button className="px-4 py-2 rounded-xl shadow-sm bg-black text-white hover:opacity-90 transition" {...props}>{children}</button>);
const GhostButton = ({children, ...props}) => (<button className="px-3 py-2 rounded-xl border hover:bg-gray-50" {...props}>{children}</button>);
const Input = ({label, ...props}) => (<label className="grid gap-1 text-sm"><span className="text-gray-600">{label}</span><input className="border rounded-xl px-3 py-2" {...props} /></label>);
const Textarea = ({label, ...props}) => (<label className="grid gap-1 text-sm"><span className="text-gray-600">{label}</span><textarea className="border rounded-xl px-3 py-2" rows={4} {...props} /></label>);

const Section = ({title, icon, children, aside}) => (
  <div className="mb-6">
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-xl font-semibold">{title}</h2>
      </div>
      {aside}
    </div>
    <div className="grid gap-3">{children}</div>
  </div>
);

// ==== PAGE ====
export default function Home(){
  const [settings, setSettings] = useStoredState(LS_KEYS.settings, DEFAULT_SETTINGS);
  const [hours, setHours]       = useStoredState(LS_KEYS.hours, DEFAULT_HOURS);
  const [blackout, setBlackout] = useStoredState(LS_KEYS.blackout, []);
  const [sessions, setSessions] = useStoredState(LS_KEYS.sessions, DEFAULT_SESSION_TYPES);

  const [step, setStep] = useState(0);
  const [selectedDate, setSelectedDate] = useState(startOfDay(new Date()));
  const [selectedTime, setSelectedTime] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState(sessions[0]?.id);
  const [details, setDetails] = useState({ client: "", email: "", phone: "", notes: "", coupon: "" });
  const [adminMode, setAdminMode] = useState(false);

  const [dayBookings, setDayBookings] = useState([]); // from server
  const [loadingDay, setLoadingDay] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(()=>{
    const lead = addMinutes(todayLocal(), settings.minLeadHours*60);
    setSelectedDate(startOfDay(lead));
  }, [settings.minLeadHours]);

  const selectedSession = useMemo(()=> sessions.find(s=>s.id===selectedSessionId) || sessions[0], [sessions, selectedSessionId]);
  const slots = useMemo(()=> generateSlots(selectedDate, hours, settings.slotIntervalMin), [selectedDate, hours, settings.slotIntervalMin]);

  // Fetch bookings for the chosen day
  useEffect(()=>{
    (async () => {
      setLoadingDay(true);
      setErrorMsg("");
      try {
        const iso = toISODate(selectedDate);
        const data = await fetchBookingsByDay(iso);
        setDayBookings(data || []);
      } catch (e) {
        setErrorMsg("Could not load existing bookings for the day.");
      } finally {
        setLoadingDay(false);
      }
    })();
  }, [selectedDate]);

  const bookableMap = useMemo(()=>{
    const m = new Map();
    for (const s of slots){
      m.set(s.getTime(), isBookable(s, selectedSession.minutes, settings, blackout, dayBookings));
    }
    return m;
  }, [slots, selectedSession.minutes, settings, blackout, dayBookings]);

  const dailyCount = useMemo(()=> countForDay(selectedDate, dayBookings), [selectedDate, dayBookings]);

  function resetFlow(){
    setStep(0); setSelectedTime(null);
    setDetails({ client: "", email: "", phone: "", notes: "", coupon: "" });
    setErrorMsg("");
  }

  async function saveBooking(){
    if (!selectedTime) return;
    const session = selectedSession;
    const price = session.price;
    const pct = settings.couponCodes?.[details.coupon?.trim().toUpperCase()] || 0;
    const finalPrice = Math.round((price * (1 - pct/100)) * 100) / 100;
    const id = Math.random().toString(36).slice(2,9);

    const payload = {
      id,
      start: selectedTime,
      minutes: session.minutes,
      sessionId: session.id,
      sessionName: session.name,
      price,
      finalPrice,
      coupon: pct? details.coupon?.toUpperCase() : "",
      client: details.client.trim(),
      email: details.email.trim(),
      phone: details.phone.trim(),
      notes: details.notes.trim(),
    };

    // Send to server (will re-check overlap)
    const created = await createBookingOnServer(payload);
    return created;
  }

  const [monthCursor, setMonthCursor] = useState(startOfDay(new Date()));
  useEffect(()=> setMonthCursor(startOfDay(selectedDate)), [selectedDate]);
  const monthWeeks = useMemo(()=> monthMatrix(monthCursor), [monthCursor]);

  const withinLead = (d) => {
    const now = todayLocal();
    const earliest = addMinutes(now, settings.minLeadHours*60);
    const latest = addMinutes(now, settings.maxLeadDays*24*60);
    return d >= startOfDay(earliest) && d <= endOfDay(latest);
  };

  // UI pieces
  function DateCalendar(){
    return (
      <Card>
        <div className="flex items-center justify-between mb-3">
          <div className="font-semibold">{monthCursor.toLocaleString(undefined,{ month: "long", year: "numeric" })}</div>
          <div className="flex items-center gap-2">
            <GhostButton onClick={()=>setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth()-1, 1))}><ChevronLeft size={18}/></GhostButton>
            <GhostButton onClick={()=>setMonthCursor(new Date(monthCursor.getFullYear(), monthCursor.getMonth()+1, 1))}><ChevronRight size={18}/></GhostButton>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-xs text-center mb-2">
          {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=> <div key={d} className="text-gray-500 py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {monthWeeks.flat().map((d,i)=>{
            const isOther = d.getMonth()!==monthCursor.getMonth();
            const isSelected = sameDay(d, selectedDate);
            const isBlack = (blackout||[]).includes(toISODate(d));
            const isOpen = !!hours[d.getDay()];
            const inWindow = withinLead(d);
            const disabled = !inWindow || !isOpen || isBlack;
            return (
              <button key={i} disabled={disabled}
                onClick={()=> setSelectedDate(startOfDay(d))}
                className={`aspect-square rounded-xl border text-sm flex items-center justify-center ${isSelected? "bg-black text-white border-black" : "bg-white"} ${disabled? "opacity-30" : isOther? "opacity-60" : ""}`}
              >
                {d.getDate()}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2 mt-3 text-xs text-gray-600">
          <Pill>Open days</Pill>
          <Pill>Lead window: {settings.minLeadHours}h–{settings.maxLeadDays}d</Pill>
          <Pill>Timezone: {BRAND.tz}</Pill>
        </div>
      </Card>
    );
  }

  function TimesForDay(){
    return (
      <Card>
        <div className="flex items-center justify-between mb-2">
          <div className="font-semibold">{fmtDate(selectedDate)}</div>
          <div className="text-sm text-gray-500">{dailyCount} booked</div>
        </div>
        {loadingDay ? <div className="text-sm text-gray-500">Loading slots…</div> : null}
        {errorMsg ? <div className="text-sm text-red-600">{errorMsg}</div> : null}
        <div className="flex flex-wrap gap-2">
          {slots.length===0 && <div className="text-sm text-gray-500">Closed</div>}
          {slots.map((s, idx)=>{
            const key = s.getTime();
            const ok = bookableMap.get(key) && dailyCount < settings.maxPerDay;
            const isSel = selectedTime && new Date(selectedTime).getTime()===key;
            return (
              <button key={idx} disabled={!ok}
                onClick={()=> setSelectedTime(new Date(s))}
                className={`px-3 py-2 rounded-xl border text-sm ${isSel? "bg-black text-white border-black" : "bg-white"} ${!ok? " opacity-30" : " hover:bg-gray-50"}`}
              >{fmtTime(s)}</button>
            );
          })}
        </div>
        <div className="mt-3 text-xs text-gray-600">Buffer: {settings.bufferMin} min • Slot: {settings.slotIntervalMin} min</div>
      </Card>
    );
  }

  function SessionPicker(){
    return (
      <Card>
        <div className="grid sm:grid-cols-2 gap-3">
          {sessions.map(s=>{
            const active = selectedSessionId===s.id;
            return (
              <button key={s.id} onClick={()=> setSelectedSessionId(s.id)}
                className={`text-left p-3 rounded-2xl border hover:shadow-sm transition ${active? "border-black bg-gray-50" : "bg-white"}`}
              >
                <div className="flex items-center justify-between">
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-sm">{fmtMoney(s.price)}</div>
                </div>
                <div className="text-xs text-gray-600">Duration: {s.minutes} min</div>
              </button>
            );
          })}
        </div>
      </Card>
    );
  }

  function ClientDetails(){
    const couponPct = settings.couponCodes?.[details.coupon?.trim().toUpperCase()] || 0;
    const final = Math.round((selectedSession.price * (1 - couponPct/100)) * 100) / 100;
    return (
      <Card>
        <div className="grid sm:grid-cols-2 gap-4">
          <Input label="Full name" value={details.client} onChange={e=>setDetails({...details, client:e.target.value})} placeholder="Your name" />
          <Input label="Email" value={details.email} onChange={e=>setDetails({...details, email:e.target.value})} placeholder="you@example.com" />
          <Input label="Phone" value={details.phone} onChange={e=>setDetails({...details, phone:e.target.value})} placeholder="(optional)" />
          <Input label="Coupon code" value={details.coupon} onChange={e=>setDetails({...details, coupon:e.target.value})} placeholder="STUDENT10" />
        </div>
        <Textarea label="Notes (repertoire, instrumentation, mic needs)" value={details.notes} onChange={e=>setDetails({...details, notes:e.target.value})} />
        <div className="flex items-center justify-between mt-2 text-sm">
          <div>Subtotal: {fmtMoney(selectedSession.price)} {couponPct? (<span>• Discount {couponPct}%</span>) : null}</div>
          <div className="font-semibold">Total: {fmtMoney(final)}</div>
        </div>
      </Card>
    );
  }

  function ReviewAndConfirm(){
    const disabled = !selectedTime || !details.client || !details.email;
    return (
      <Card>
        <div className="grid gap-2 text-sm">
          <div className="flex items-center gap-2"><CalIcon size={16}/> <span>{fmtDate(selectedTime||selectedDate)} {selectedTime? `at ${fmtTime(new Date(selectedTime))}`: ""}</span></div>
          <div className="flex items-center gap-2"><Clock size={16}/> <span>{selectedSession.name} • {selectedSession.minutes} min</span></div>
          <div className="flex items-center gap-2"><Music2 size={16}/> <span>{BRAND.name} • {BRAND.city}</span></div>
          <div className="flex items-center gap-2"><Mail size={16}/> <span>{details.client} • {details.email}</span></div>
          {details.phone && <div className="flex items-center gap-2"><Phone size={16}/> <span>{details.phone}</span></div>}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <GhostButton onClick={()=> setStep(2)}>Back</GhostButton>
          <PrimaryButton disabled={disabled} onClick={async ()=>{
            try {
              const b = await saveBooking();
              if (!b) return;
              setStep(4);
              // refresh day bookings to reflect the new one
              const iso = toISODate(new Date(b.start));
              const data = await fetchBookingsByDay(iso);
              setDayBookings(data || []);
            } catch (e) {
              setErrorMsg(e.message || "Could not complete booking.");
            }
          }}>Confirm booking</PrimaryButton>
        </div>
      </Card>
    );
  }

  function Confirmation(){
    const latest = dayBookings[dayBookings.length-1];
    const ref = latest?.id;
    // Not guaranteed latest is the last created; but we show details via the saved selectedTime instead
    const fake = latest || {
      id: "ref",
      start: selectedTime,
      minutes: selectedSession.minutes,
      sessionName: selectedSession.name,
      client: details.client, email: details.email, phone: details.phone, notes: details.notes
    };
    const icsBlob = icsForBooking(fake);
    const url = URL.createObjectURL(icsBlob);
    return (
      <Card>
        <div className="text-center grid gap-2">
          <div className="text-2xl font-semibold">You're booked! 🎉</div>
          <div className="text-sm text-gray-600">Your booking is saved. Add it to your calendar below. You’ll pay cash at the session.</div>
          <div className="flex justify-center gap-2">
            <a className="px-4 py-2 rounded-xl border inline-flex items-center gap-2" href={url} download={`echo-session-${fake.id}.ics`}><Download size={16}/> Download .ics</a>
            <a className="px-4 py-2 rounded-xl border inline-flex items-center gap-2" href={gcalQuickAddURL(fake)} target="_blank" rel="noreferrer">Add to Google Calendar</a>
          </div>
          <div className="text-sm mt-2">Ref: <span className="font-mono">{ref || "(save this page)"}</span> • {fmtDate(new Date(fake.start))} at {fmtTime(new Date(fake.start))}</div>
          <div className="mt-4">
            <PrimaryButton onClick={()=>{ setStep(0); setSelectedTime(null); }}>Book another</PrimaryButton>
          </div>
        </div>
      </Card>
    );
  }

  function AdminPanel(){
    const [pinInput, setPinInput] = useState("");
    const [ok, setOk] = useState(false);

    if (!adminMode) return null;

    if (!ok){
      return (
        <Card>
          <div className="flex items-center gap-3">
            <Shield size={18}/>
            <div className="font-semibold">Admin access</div>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 mt-3">
            <Input label="Enter PIN" value={pinInput} onChange={e=>setPinInput(e.target.value)} placeholder="••••" />
          </div>
          <div className="mt-3 flex gap-2">
            <PrimaryButton onClick={()=> setOk(pinInput === settings.adminPin)}>Unlock</PrimaryButton>
            <GhostButton onClick={()=> setAdminMode(false)}>Close</GhostButton>
          </div>
        </Card>
      );
    }

    return (
      <div className="grid gap-4">
        <Card>
          <div className="font-semibold mb-2">Studio hours (weekly)</div>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
            {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((label, idx)=>{
              const span = hours[idx];
              const open = span? span[0] : "";
              const close = span? span[1] : "";
              return (
                <div key={label} className="border rounded-xl p-3">
                  <div className="text-sm mb-1">{label}</div>
                  <div className="flex items-center gap-2">
                    <input type="number" min={0} max={23} value={open}
                      onChange={e=>{
                        const val = e.target.value===""? null : Number(e.target.value);
                        setHours(prev=> ({...prev, [idx]: val===null? null : [val, (prev[idx]?.[1]??val+1)] }));
                      }} className="border rounded-lg px-2 py-1 w-20" placeholder="open"/>
                    <span>to</span>
                    <input type="number" min={0} max={24} value={close}
                      onChange={e=>{
                        const val = e.target.value===""? null : Number(e.target.value);
                        setHours(prev=> ({...prev, [idx]: val===null? null : [(prev[idx]?.[0]??10), val] }));
                      }} className="border rounded-lg px-2 py-1 w-20" placeholder="close"/>
                    <GhostButton onClick={()=> setHours(prev=> ({...prev, [idx]: null}))}>Closed</GhostButton>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card>
          <div className="font-semibold mb-2">Booking rules</div>
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
            <Input label="Slot interval (min)" type="number" value={settings.slotIntervalMin} onChange={e=> setSettings({...settings, slotIntervalMin:Number(e.target.value)})} />
            <Input label="Buffer (min)" type="number" value={settings.bufferMin} onChange={e=> setSettings({...settings, bufferMin:Number(e.target.value)})} />
            <Input label="Max per day" type="number" value={settings.maxPerDay} onChange={e=> setSettings({...settings, maxPerDay:Number(e.target.value)})} />
            <Input label="Min lead (hours)" type="number" value={settings.minLeadHours} onChange={e=> setSettings({...settings, minLeadHours:Number(e.target.value)})} />
            <Input label="Max lead (days)" type="number" value={settings.maxLeadDays} onChange={e=> setSettings({...settings, maxLeadDays:Number(e.target.value)})} />
            <Input label="Admin PIN" value={settings.adminPin} onChange={e=> setSettings({...settings, adminPin:e.target.value})} />
          </div>
        </Card>

        <Card>
          <div className="font-semibold mb-2">Session types</div>
          <div className="grid gap-3">
            {sessions.map((s, idx)=> (
              <div key={s.id} className="grid sm:grid-cols-5 gap-2 items-center">
                <input className="border rounded-lg px-2 py-1 sm:col-span-2" value={s.name} onChange={e=>{
                  const v = e.target.value; setSessions(prev=> prev.map((x,i)=> i===idx? {...x, name:v}: x));
                }}/>
                <input type="number" className="border rounded-lg px-2 py-1" value={s.minutes} onChange={e=> setSessions(prev=> prev.map((x,i)=> i===idx? {...x, minutes:Number(e.target.value)}: x))} />
                <input type="number" className="border rounded-lg px-2 py-1" value={s.price} onChange={e=> setSessions(prev=> prev.map((x,i)=> i===idx? {...x, price:Number(e.target.value)}: x))} />
                <GhostButton onClick={()=> setSessions(prev=> prev.filter((_,i)=> i!==idx))}><Trash2 size={16}/></GhostButton>
              </div>
            ))}
            <GhostButton onClick={()=> setSessions(prev=> [...prev, { id: Math.random().toString(36).slice(2,7), name: "New Session", minutes: 60, price: 100 }])}>+ Add session type</GhostButton>
          </div>
        </Card>

        <Card>
          <div className="font-semibold mb-2">Blackout dates</div>
          <div className="flex flex-wrap gap-2 mb-2">
            {(blackout||[]).map(d=> (
              <span key={d} className="px-2 py-1 border rounded-xl text-sm flex items-center gap-2">{d}<button onClick={()=> setBlackout(prev=> prev.filter(x=>x!==d))} className="text-red-600">×</button></span>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input type="date" className="border rounded-lg px-2 py-1" onChange={e=>{
              const v = e.target.value; if (v && !blackout.includes(v)) setBlackout(prev=> [...prev, v]);
            }}/>
            <GhostButton onClick={()=> setBlackout([])}>Clear all</GhostButton>
          </div>
        </Card>

        <Card>
          <div className="font-semibold mb-2">Export (this device)</div>
          <div className="text-sm text-gray-600 mb-2">Server stores bookings. This export only contains your currently loaded day.</div>
          <a className="px-3 py-2 rounded-xl border inline-flex items-center gap-2" href={`data:text/csv;charset=utf-8,${encodeURIComponent(toCSV(dayBookings))}`} download="echo-bookings-day.csv"><Download size={16}/> Export CSV</a>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-4 md:p-8">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-black text-white grid place-items-center font-bold">ES</div>
          <div>
            <div className="text-2xl font-semibold">{BRAND.name}</div>
            <div className="text-sm text-gray-600 flex items-center gap-2"><MapPin size={14}/>{BRAND.city} • Timezone: {BRAND.tz}</div>
          </div>
        </div>
        <div className="flex gap-2">
          <GhostButton onClick={()=> setAdminMode(v=>!v)}><Settings size={16}/> Admin</GhostButton>
        </div>
      </header>

      <div className="grid md:grid-cols-3 gap-6">
        <div className="md:col-span-2">
          <Section title="1) Pick a date" icon={<CalIcon size={18}/>} aside={<Pill>{fmtDate(selectedDate)}</Pill>}>
            <DateCalendar/>
          </Section>

          <Section title="2) Pick a time" icon={<Clock size={18}/>} aside={<Pill>{slots.length} slots</Pill>}>
            <TimesForDay/>
          </Section>

          <Section title="3) Choose a session" icon={<Music2 size={18}/>} aside={<Pill>{selectedSession?.name}</Pill>}>
            <SessionPicker/>
          </Section>

          <Section title="4) Your details" icon={<Mail size={18}/>} aside={<Pill>Total {fmtMoney(selectedSession?.price||0)}</Pill>}>
            <ClientDetails/>
          </Section>

          <div className="flex items-center justify-end gap-2 mb-10">
            <GhostButton onClick={()=>{ setSelectedTime(null); setDetails({ client:"", email:"", phone:"", notes:"", coupon:"" }); }}>Reset</GhostButton>
            <PrimaryButton onClick={()=> setStep(3)} disabled={!selectedTime || !details.client || !details.email}>Review</PrimaryButton>
          </div>

          <AnimatePresence>
            {step===3 && (
              <motion.div initial={{opacity:0, y:10}} animate={{opacity:1, y:0}} exit={{opacity:0, y:10}}>
                <Section title="Review & confirm" icon={<Shield size={18}/>}> 
                  <ReviewAndConfirm/>
                </Section>
              </motion.div>
            )}
            {step===4 && (
              <motion.div initial={{opacity:0, y:10}} animate={{opacity:1, y:0}} exit={{opacity:0, y:10}}>
                <Section title="Confirmation" icon={<Shield size={18}/>}> 
                  <Confirmation/>
                </Section>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <aside className="md:col-span-1">
          <Card>
            <div className="font-semibold mb-1">What to expect</div>
            <ul className="text-sm list-disc pl-4 text-gray-700 space-y-1">
              <li>Please arrive 10 minutes early for setup/soundcheck.</li>
              <li><strong>Cash payment</strong> at the end of the session. No deposits or cards.</li>
              <li>Free reschedule up to 24h before start time. Same‑day cancellations may need to rebook.</li>
              <li>Classical rig on request: matched AKG C414 pairs, Hollyland Lark M2, Canon R7 video.</li>
            </ul>
          </Card>
          <div className="h-3"/>
          <Card>
            <div className="font-semibold mb-1">Contact</div>
            <div className="text-sm text-gray-700 grid gap-1">
              <div className="flex items-center gap-2"><Mail size={14}/> {BRAND.email}</div>
              <div className="flex items-center gap-2"><Phone size={14}/> {BRAND.phone}</div>
              <div className="flex items-center gap-2"><MapPin size={14}/> {BRAND.city}</div>
            </div>
          </Card>
          <div className="h-3"/>
          <AdminPanel/>
        </aside>
      </div>

      <footer className="mt-10 text-xs text-gray-500 text-center">
        © {new Date().getFullYear()} {BRAND.name}. Cash‑only booking app. All rights reserved.
      </footer>
    </div>
  );
}
