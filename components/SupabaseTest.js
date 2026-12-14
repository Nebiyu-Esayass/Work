'use client';

import { supabase } from '../lib/supabaseClient';

export default function SupabaseTest() {
  async function testConnection() {
    if (!supabase) {
      console.error('Supabase is not configured.');
      return;
    }

    const { error } = await supabase.auth.getSession();

    if (error) {
      console.error('Connection error:', error.message);
    } else {
      console.log('Supabase connection successful!');
    }
  }

  return (
    <button onClick={testConnection}>
      Test Supabase Connection
    </button>
  );
}
