import { supabase } from './supabaseClient'

// class_meetings (migration 009). One row per weekly meeting; a course that
// meets Mon + Wed is two rows. RLS scopes every call to the signed-in user.

/** DB row → frontend class meeting ('HH:MM:SS' times trimmed to 'HH:MM'). */
function toFrontend(row) {
  return {
    id:        row.id,
    course:    row.course,
    kind:      row.kind,
    weekday:   row.weekday,
    startTime: row.start_time.slice(0, 5),
    endTime:   row.end_time.slice(0, 5),
    location:  row.location ?? '',
    // Every other week when set (migration 011): a date it meets on.
    weekAnchor: row.week_anchor ?? null,
    // Term (migration 013): first / last date it happens; null = open-ended.
    startsOn:  row.starts_on ?? null,
    endsOn:    row.ends_on ?? null,
  }
}

function toDbFields(m) {
  return {
    course:     m.course.trim(),
    kind:       m.kind,
    weekday:    m.weekday,
    start_time: m.startTime,
    end_time:   m.endTime,
    location:   (m.location ?? '').trim(),
    week_anchor: m.weekAnchor || null,
    starts_on:  m.startsOn || null,
    ends_on:    m.endsOn || null,
  }
}

/**
 * Set the same term dates on every class (Schedule → Term → Apply). One
 * request; RLS limits it to the user's own rows (the filter only satisfies
 * the client's "update needs a filter" rule).
 */
export async function setTermForAllClasses(startsOn, endsOn) {
  const { data, error } = await supabase
    .from('class_meetings')
    .update({ starts_on: startsOn || null, ends_on: endsOn || null, updated_at: new Date().toISOString() })
    .not('id', 'is', null)
    .select()
  if (error) throw error
  return data.map(toFrontend)
}

export async function fetchClassMeetings() {
  const { data, error } = await supabase
    .from('class_meetings')
    .select('*')
    .order('weekday', { ascending: true })
    .order('start_time', { ascending: true })
  if (error) throw error
  return data.map(toFrontend)
}

/** Insert several meetings at once (one per selected day). */
export async function insertClassMeetings(userId, meetings) {
  const { data, error } = await supabase
    .from('class_meetings')
    .insert(meetings.map(m => ({ user_id: userId, ...toDbFields(m) })))
    .select()
  if (error) throw error
  return data.map(toFrontend)
}

export async function updateClassMeeting(id, meeting) {
  const { data, error } = await supabase
    .from('class_meetings')
    .update({ ...toDbFields(meeting), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single()
  if (error) throw error
  return toFrontend(data)
}

export async function deleteClassMeeting(id) {
  const { error } = await supabase
    .from('class_meetings')
    .delete()
    .eq('id', id)
  if (error) throw error
}
