import { createClient } from '@supabase/supabase-js';

/**
 * Serverless API to create a booking with basic overlap protection.
 * Expects JSON body with:
 * { id, start, minutes, sessionId, sessionName, price, finalPrice, coupon, client, email, phone, notes }
 *
 * Env vars required (Vercel -> Project Settings -> Environment Variables):
 * - SUPABASE_URL
 * - SUPABASE_SERVICE_ROLE_KEY
 *
 * Overlap rule: newStart < oldEndWithBuffer && newEndWithBuffer > oldStart
 * where bufferMin = 15 (same as frontend default).
 */

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const BUFFER_MIN = 15;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const b = req.body;
    if (!b || !b.start || !b.minutes || !b.client || !b.email) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const start = new Date(b.start);
    const end = new Date(start.getTime() + b.minutes * 60000);
    const endWithBuffer = new Date(end.getTime() + BUFFER_MIN * 60000);

    // Query existing bookings for the same day
    const dayStart = new Date(start);
    dayStart.setHours(0,0,0,0);
    const dayEnd = new Date(start);
    dayEnd.setHours(23,59,59,999);

    const { data: existing, error: qErr } = await supabase
      .from('bookings')
      .select('*')
      .gte('start', dayStart.toISOString())
      .lte('start', dayEnd.toISOString());

    if (qErr) {
      console.error(qErr);
      return res.status(500).json({ error: 'Database query failed' });
    }

    // Overlap check
    const overlap = existing?.some((x) => {
      const s = new Date(x.start);
      const e = new Date(s.getTime() + x.minutes * 60000);
      const eWithBuffer = new Date(e.getTime() + BUFFER_MIN * 60000);
      return start < eWithBuffer && endWithBuffer > s;
    });

    if (overlap) {
      return res.status(409).json({ error: 'Time slot just got booked. Pick another slot.' });
    }

    // Insert
    const payload = {
      id: b.id,
      start: start.toISOString(),
      minutes: b.minutes,
      sessionId: b.sessionId,
      sessionName: b.sessionName,
      price: b.price,
      finalPrice: b.finalPrice,
      coupon: b.coupon || '',
      client: b.client,
      email: b.email,
      phone: b.phone || '',
      notes: b.notes || ''
    };

    const { data: inserted, error: insErr } = await supabase
      .from('bookings')
      .insert(payload)
      .select();

    if (insErr) {
      console.error(insErr);
      return res.status(500).json({ error: 'Insert failed' });
    }

    return res.status(200).json({ ok: true, booking: inserted?.[0] || payload });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Unexpected error' });
  }
}
