// Public Supabase project URL and publishable/anon key only.
// These values identify the project; never place service-role or payment secrets here.
module.exports = Object.freeze({
  supabaseUrl: process.env.CHURCHFLOW_SUPABASE_URL || '',
  supabaseAnonKey: process.env.CHURCHFLOW_SUPABASE_ANON_KEY || ''
});
