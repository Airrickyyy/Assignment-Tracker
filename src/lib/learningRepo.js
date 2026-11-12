import { supabase } from './supabaseClient'

// learning_items (migration 014). RLS scopes every call to the signed-in
// user. Request volume: one select on sign-in, one write per user action.

function toFrontend(row) {
  return {
    id:        row.id,
    weekStart: row.week_start,
    text:      row.text,
    kind:      row.kind,
    course:    row.course ?? '',
    done:      row.done,
    doneAt:    row.done_at,
    createdAt: row.created_at,
  }
}

/**
 * Every unfinished item (any week) plus finished ones from `sinceWeek` on,
 * so old completed weeks aren't downloaded forever.
 */
export async function fetchLearningItems(sinceWeek) {
  const { data, error } = await supabase
    .from('learning_items')
    .select('*')
    .or(`done.eq.false,week_start.gte.${sinceWeek}`)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data.map(toFrontend)
}

export async function insertLearningItem(userId, item) {
  const { data, error } = await supabase
    .from('learning_items')
    .insert({
      user_id:    userId,
      week_start: item.weekStart,
      text:       item.text.trim(),
      kind:       item.kind,
      course:     (item.course ?? '').trim(),
    })
    .select()
    .single()
  if (error) throw error
  return toFrontend(data)
}

export async function setLearningItemDone(id, done) {
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('learning_items')
    .update({ done, done_at: done ? now : null, updated_at: now })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return toFrontend(data)
}

export async function deleteLearningItem(id) {
  const { error } = await supabase
    .from('learning_items')
    .delete()
    .eq('id', id)
  if (error) throw error
}
