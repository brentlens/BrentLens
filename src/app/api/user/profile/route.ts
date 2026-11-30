/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId') || searchParams.get('id');

    if (!userId) {
      return NextResponse.json({ error: 'userId is required' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('users_profile')
      .select('id, email, name, preference, role, is_verified, created_at')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    return NextResponse.json({ profile: data });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch profile' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const userId = body?.userId || body?.id;

    if (!userId) {
      return NextResponse.json({ error: 'userId is required' }, { status: 400 });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('users_profile')
      .select('id, email, name, preference')
      .eq('id', userId)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    const currentPref =
      typeof existing.preference === 'string'
        ? JSON.parse(existing.preference || '{}')
        : existing.preference || {};

    const nextPreference = {
      ...currentPref,
      ...(body.preference ?? {}),
    };

    const nextName =
      body.name !== undefined ? String(body.name).trim() : existing.name;
    const nextEmail =
      body.email !== undefined ? String(body.email).trim() : existing.email;

    const { data: updated, error: updateErr } = await supabase
      .from('users_profile')
      .update({
        name: nextName,
        email: nextEmail,
        preference: nextPreference,
      })
      .eq('id', userId)
      .select('id, email, name, preference, role, is_verified, created_at')
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, profile: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to update profile' },
      { status: 500 }
    );
  }
}