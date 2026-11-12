import { createClient } from '@supabase/supabase-js'
import { PAUSED_EVENT, createGuardedFetch } from './requestGuard'

const supabaseUrl  = import.meta.env.VITE_SUPABASE_URL
const supabaseAnon = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || supabaseUrl === 'YOUR_PROJECT_URL') {
  throw new Error(
    '[JARVIS] VITE_SUPABASE_URL is not set. ' +
    'Open .env.local and replace YOUR_PROJECT_URL with your Supabase project URL.'
  )
}

if (!supabaseAnon || supabaseAnon === 'YOUR_PUBLISHABLE_OR_ANON_KEY') {
  throw new Error(
    '[JARVIS] VITE_SUPABASE_ANON_KEY is not set. ' +
    'Open .env.local and replace YOUR_PUBLISHABLE_OR_ANON_KEY with your anon/public key.'
  )
}

// Every request goes through the circuit breaker (see requestGuard.js), so a
// future render loop can't run up the Supabase quota again.
const guardedFetch = createGuardedFetch((...args) => fetch(...args), {
  onTrip: ({ until, count }) => {
    console.warn(`[JARVIS] ${count} Supabase requests in a minute: paused ${until === Infinity ? 'until restart' : 'for 10 minutes'}.`)
    window.dispatchEvent(new CustomEvent(PAUSED_EVENT, { detail: { until } }))
  },
})

export const supabase = createClient(supabaseUrl, supabaseAnon, {
  global: { fetch: guardedFetch },
})
