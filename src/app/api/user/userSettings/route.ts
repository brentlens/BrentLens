import { createClient } from "@/lib/server";
import { IUserSetting } from "@/types/onboarding";
import { NextRequest, NextResponse } from "next/server";
import { z } from 'zod';
import { cookies } from 'next/headers';
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    const id = searchParams.get("id");
    //  console.log("iddddddddddddd === ", id)
    if (!id) {
      return NextResponse.json(
        { message: "Unable to find user id" },
        { status: 400 }
      );
    }
    const supabase = await createClient();

    // const { data: { user }, error: authError } = await supabase.auth.getUser();

    // if (authError || !user) {
    //   return NextResponse.json(
    //     { message: "Authentication required. Missing active session metadata container." }, 
    //     { status: 401 }
    //   );
    // }

    const { data, error: dbError } = await supabase
      .from("users_profile")
      .select('preference').eq('id', id)
      .single();

    const { data: dataBrent, error: dbErrorBrent } = await supabase
      .from("brentLens_brent_crude")
      .select("changes,price,formatted")
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

      console.log(dataBrent)

    if (dbErrorBrent) {
      return NextResponse.json(
        { message: `Database crash: ${dbErrorBrent.message}` },
        { status: 500 }
      );
    }
    
    // console.log("brent changes ------",dataBrent)

    if (dbError) {
      return NextResponse.json(
        { message: `Database crash: ${dbError.message}` },
        { status: 500 }
      );
    }
      // console.log("brent changes33333 ------",dataBrent)

    const modData = {
      country: data.preference.country.value,
      sector: data.preference.industry.value,
      spendBucket: data.preference.fuelSpend.value,
      brent30Days: dataBrent.changes,
      currentPrice: dataBrent.price,
      formattedPrice: dataBrent.formatted
    }

    //   console.log("brent changes ------",modData)


    return NextResponse.json(
      {
        success: true,
        message: "Fetched data",
        record: modData
      },
      { status: 200 }
    );

  } catch (error: any) {
    return NextResponse.json(
      { message: error.message || "Internal server processing failure exceptions." },
      { status: 500 }
    );
  }
}




const BrentObjectSchema = z.object({
  userId: z.string().uuid().optional(),
  invalidateCache: z.boolean().optional().default(true),
  brentObject: z
    .object({
      country: z.string().min(1).optional(),
      sectorName: z.string().min(1),
      currency: z.string().min(3).max(3),
      currency_symbol: z.string().min(1),
      spend_bracket: z.number().nonnegative(),
      pass_through_rate: z.number().min(0).max(2),
      sensitivity_score: z.number().min(0).max(5),
      impactLag: z.number().int().nonnegative(),
      alert_threshold: z.number().positive().optional(),
    })
    .passthrough(),
});

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = BrentObjectSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid brentObject payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { brentObject, invalidateCache } = parsed.data;

    // 1. Authenticate user via Supabase SSR session cookie
    const cookieStore = await cookies();
    const supabaseAuth = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll: () => cookieStore.getAll(),
          setAll: () => {},
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabaseAuth.auth.getUser();

    const targetUserId = user?.id ?? parsed.data.userId;

    if (!targetUserId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (user && parsed.data.userId && user.id !== parsed.data.userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // 2. Update `brentObject` in `users_profile`
    // (Use 'brentobject' in all lowercase if you created the column without quotes in Supabase)
    const { data: updatedProfile, error: updateError } = await supabaseAdmin
      .from('users_profile')
      .update({ brentObject })
      .eq('id', targetUserId)
      .select('id, brentObject')
      .single();

    if (updateError) {
      throw new Error(`Failed to update brentObject: ${updateError.message}`);
    }

    // 3. Invalidate today's cached signals so next GET regenerates with new inputs
    if (invalidateCache) {
      const todayISO = new Date().toISOString().split('T')[0];
      await supabaseAdmin
        .from('user_signals')
        .delete()
        .eq('user_id', targetUserId)
        .eq('date', todayISO);
    }

    return NextResponse.json({
      success: true,
      user_id: updatedProfile.id,
      brentObject: updatedProfile.brentObject,
      cache_invalidated: invalidateCache,
    });
  } catch (error) {
    console.error('[PATCH /api/user/brent-object] Error:', error);
    return NextResponse.json(
      {
        error: 'Failed to update brentObject',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}