'use client';

import { supabase } from '../lib/supabaseClient';

export default function Home() {
  async function testConnection() {
    if (!supabase) {
      console.error('Supabase is not configured.');
      return;
    }

    const { data, error } = await supabase
      .from('applications')
      .select('id')
      .limit(1);

    if (error) {
      console.error('Supabase error:', error.message);
      return;
    }

    console.log('Supabase connection successful:', data);
  }

  return (
    <button onClick={testConnection}>
      Test Supabase
    </button>
  );
}
