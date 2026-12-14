import type { ItNotesApi } from '../source';
import { ensure, supabase, unwrap } from './client';

const PAGE = 1000;

export const itNotes: ItNotesApi = {
  async list() {
    const notes: Record<string, string> = {};
    for (let from = 0; ; from += PAGE) {
      const rows = unwrap(await supabase.from('item_it_notes').select('item_id, notes').order('item_id').range(from, from + PAGE - 1).returns<Array<{ item_id: string; notes: string }>>());
      for (const row of rows) notes[row.item_id] = row.notes;
      if (rows.length < PAGE) return notes;
    }
  },
  async set(itemId, notes) {
    const text = notes.trim();
    if (!text) {
      ensure(await supabase.from('item_it_notes').delete().eq('item_id', itemId));
      return;
    }
    ensure(await supabase.from('item_it_notes').upsert({ item_id: itemId, notes: text }, { onConflict: 'item_id' }));
  },
};
