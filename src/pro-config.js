// Public Supabase project URL and publishable/anon key only.
// These values identify the project; never place service-role or payment secrets here.
module.exports = Object.freeze({
  supabaseUrl: process.env.CHURCHFLOW_SUPABASE_URL || 'https://owbmfwnkkcrkeaxetktc.supabase.co',
  supabaseAnonKey: process.env.CHURCHFLOW_SUPABASE_ANON_KEY || 'sb_publishable_h-FKsq92CjHGvswaZwbKsg_idNrSFs2'
});
