(function (root) {
  'use strict';
  const prefix = 'tempo-practice-v1:';
  const dateKey = timestamp => {
    const d = new Date(timestamp);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };
  function splitDays(start, milliseconds) {
    const days = {};
    let cursor = start, remaining = milliseconds;
    while (remaining > 0) {
      const d = new Date(cursor);
      const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()+1).getTime();
      const duration = Math.min(remaining, midnight-cursor);
      if (!(duration > 0)) break;
      const key = dateKey(cursor);
      days[key] = (days[key] || 0) + duration;
      cursor += duration; remaining -= duration;
    }
    return days;
  }
  function createRecorder(storage, id) {
    // Separate keys per page visit prevent two tabs from overwriting each other.
    const key = prefix + id, days = {};
    let cursor = null, failed = false;
    const read = () => {
      const totals = {};
      try {
        for (let i=0; i<storage.length; i++) {
          const itemKey = storage.key(i);
          if (!itemKey?.startsWith(prefix) || itemKey === key) continue;
          let record;
          try { record = JSON.parse(storage.getItem(itemKey)); } catch { continue; }
          for (const [day, ms] of Object.entries(record?.days || {})) {
            if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(ms) && ms > 0 && ms <= 86400000) totals[day] = (totals[day] || 0) + ms;
          }
        }
      } catch { failed = true; }
      for (const [day, ms] of Object.entries(days)) totals[day] = (totals[day] || 0) + ms;
      return totals;
    };
    function checkpoint(position, wall = Date.now()) {
      if (!cursor || !Number.isFinite(position) || !Number.isFinite(wall)) return;
      const delta = Math.max(0, position-cursor.position);
      if (delta > 0) {
        // Use the playback delta, not the wall-clock gap: paused/stalled time is excluded.
        // A delayed ended event attributes playback to its original time, not unlock time.
        for (const [day, ms] of Object.entries(splitDays(cursor.wall, delta))) days[day] = (days[day] || 0) + ms;
        try { storage.setItem(key, JSON.stringify({days})); failed = false; } catch { failed = true; }
      }
      cursor = { position, wall };
    }
    return {
      start(position, wall = Date.now()) { cursor = { position, wall }; },
      checkpoint,
      stop(position, wall = Date.now()) { checkpoint(position, wall); cursor = null; },
      totals: read,
      get failed() { return failed; }
    };
  }
  const api = { createRecorder, dateKey, splitDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TempoHistory = api;
})(typeof window !== 'undefined' ? window : globalThis);
