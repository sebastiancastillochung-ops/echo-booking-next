import { createClient } from '@supabase/supabase-js';

/**
 * GET /api/bookings?date=YYYY-MM-DD
 * Returns all bookings for that day.
 */

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { date } = req.query;
  if (!date) {
    return res.status(400).json({ error: 'date=YYYY-MM-DD required' });
  }

  try {
    const [y, m, d] = date.split('-').map((x) => parseInt(x, 10));
    const dayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
    const dayEnd = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));

    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .gte('start', dayStart.toISOString())
      .lte('start', dayEnd.toISOString())
      .order('start', { ascending: true });

    if (error) {
      console.error(error);
      return res.status(500).json({ error: 'Database query failed' });
    }

    return res.status(200).json({ bookings: data || [] });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Unexpected error' });
  }
}
