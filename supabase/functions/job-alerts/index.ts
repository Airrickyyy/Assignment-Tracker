// job-alerts — receives co-op matches from the local job-hunt script
// (C:\Users\005th\GitHub\job-hunt\run.py) and turns them into JARVIS tasks.
//
// POST { date: 'YYYY-MM-DD', jobs: [{ key, company, title, url, grade, reason,
//        watch_out, posted, location, urgent }] }
//   - every job becomes an assignment "Apply: <company> – <title>" in the
//     "Co-op applications" course, due `date` at 20:00
//   - urgent jobs get a push notification right away
//   - non-urgent jobs are pre-marked in push_reminders_sent so send-reminders
//     doesn't push "Due soon" for them (they still show as overdue tomorrow
//     if not done)
//
// Called a few times a day at most (expected < 10 invocations/day).
// Deploy with --no-verify-jwt: the caller authenticates with x-job-alert-secret.

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const SUPABASE_URL      = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const VAPID_PUBLIC_KEY  = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const VAPID_SUBJECT     = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:jarvis@example.com'
const JOB_ALERT_SECRET  = Deno.env.get('JOB_ALERT_SECRET') ?? ''
const JOB_ALERT_USER_ID = Deno.env.get('JOB_ALERT_USER_ID') ?? ''

const COURSE = 'Co-op applications'
const MAX_JOBS = 25

type Job = {
  key: string; company: string; title: string; url: string; grade: string
  reason?: string; watch_out?: string; posted?: string; location?: string; urgent?: boolean
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function secretMatches(given: string | null): boolean {
  if (!JOB_ALERT_SECRET || !given || given.length !== JOB_ALERT_SECRET.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ JOB_ALERT_SECRET.charCodeAt(i)
  return diff === 0
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n)

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!secretMatches(req.headers.get('x-job-alert-secret'))) return json({ error: 'unauthorized' }, 401)

  let body: { date?: string; jobs?: Job[] }
  try { body = await req.json() } catch { return json({ error: 'bad json' }, 400) }
  const date = body.date ?? ''
  const jobs = (body.jobs ?? []).slice(0, MAX_JOBS)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'bad date' }, 400)
  if (!jobs.length) return json({ added: 0, pushed: 0 })

  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  // Whose JARVIS gets the tasks: JOB_ALERT_USER_ID, or the only account.
  let userId = JOB_ALERT_USER_ID
  if (!userId) {
    const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 2 })
    if (error) return json({ error: `users: ${error.message}` }, 500)
    if (data.users.length !== 1) return json({ error: 'set JOB_ALERT_USER_ID (more than one account)' }, 500)
    userId = data.users[0].id
  }

  // Skip jobs already added (same title in this course within 30 days).
  const titles = jobs.map(j => clip(`Apply: ${j.company} – ${j.title}`, 200))
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)
  const { data: existing, error: exErr } = await db.from('assignments')
    .select('title').eq('user_id', userId).eq('course', COURSE).gte('due_date', since)
    .in('title', titles)
  if (exErr) return json({ error: `existing: ${exErr.message}` }, 500)
  const have = new Set((existing ?? []).map(r => r.title))

  const rows = []
  const urgentByTitle = new Map<string, Job>()
  jobs.forEach((j, i) => {
    const title = titles[i]
    if (have.has(title)) return
    have.add(title)
    if (j.urgent) urgentByTitle.set(title, j)
    rows.push({
      user_id: userId, title, course: COURSE, due_date: date, due_time: '20:00',
      priority: j.urgent || j.grade === 'A' ? 'high' : 'medium', status: 'pending',
      description: clip([
        `Grade ${j.grade}${j.urgent ? ' · URGENT (fresh posting)' : ''}`,
        j.location && `Location: ${j.location}`,
        j.posted && `Posted: ${j.posted}`,
        j.reason && `Why: ${j.reason}`,
        j.watch_out && `Watch out: ${j.watch_out}`,
        `Apply: ${j.url}`,
      ].filter(Boolean).join('\n'), 2000),
    })
  })
  if (!rows.length) return json({ added: 0, pushed: 0 })

  const { data: inserted, error: insErr } = await db.from('assignments').insert(rows).select('id, title, due_date')
  if (insErr) return json({ error: `insert: ${insErr.message}` }, 500)

  // Every new task: stop send-reminders from also pushing "Due soon" for it.
  const { error: sentErr } = await db.from('push_reminders_sent').upsert(
    (inserted ?? []).map(a => ({ assignment_id: a.id, reminder_type: 'upcoming', due_date: a.due_date })),
    { onConflict: 'assignment_id,reminder_type,due_date', ignoreDuplicates: true },
  )
  if (sentErr) console.warn(`sent log write failed: ${sentErr.message}`)

  // Urgent ones: push now.
  let pushed = 0
  const urgent = (inserted ?? []).filter(a => urgentByTitle.has(a.title))
  if (urgent.length && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
    const { data: subs } = await db.from('push_subscriptions')
      .select('endpoint, p256dh, auth').eq('user_id', userId)
    const payloads = urgent.length > 3
      ? [{ title: `JARVIS: ${urgent.length} fresh co-op postings`, body: 'Apply tonight. Tasks added for 8 PM.', tag: 'jarvis-jobs', view: 'assignments' }]
      : urgent.map(a => {
          const j = urgentByTitle.get(a.title)!
          return {
            title: `New ${j.grade} co-op: ${j.company}`,
            body: clip(`${j.title} · ${j.location ?? ''} · posted ${j.posted ?? 'recently'}. Task added for 8 PM.`, 200),
            tag: `jarvis-job-${a.id}`, view: 'assignments',
          }
        })
    for (const s of subs ?? []) {
      for (const p of payloads) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(p), { TTL: 12 * 3600 })
          pushed++
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode
          if (status === 404 || status === 410) {
            await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
            break
          }
          console.warn(`push failed (status ${status ?? 'unknown'})`)
        }
      }
    }
  }

  return json({ added: inserted?.length ?? 0, pushed })
})
