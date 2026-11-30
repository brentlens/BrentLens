/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: Request) {
  try {
    const { email, otp, otp_id } = await req.json();

    if (!email || !otp) {
      return NextResponse.json({ success: false, message: "Email and OTP are required" }, { status: 400 });
    }

    // 1. Fetch OTP record (either by otp_id if provided or matching email)
    let query = supabaseAdmin.from("user_otp").select("*").eq("email", email).eq("is_used", false);
    
    if (otp_id) {
      query = query.eq("id", otp_id);
    }

    const { data: otpRecords, error } = await query.order("created_at", { ascending: false }).limit(1);
    const otpData = otpRecords?.[0];

    if (!otpData || error) {
      return NextResponse.json({ success: false, message: "OTP not found or already used." }, { status: 400 });
    }

    // 2. Check Expiry
    const now = new Date().toISOString();
    if (now > otpData.otp_expiry) {
      await supabaseAdmin.from("user_otp").update({ is_used: true }).eq("id", otpData.id);
      return NextResponse.json({ success: false, message: "OTP expired." }, { status: 400 });
    }

    // 3. Match code
    if (String(otpData.otp) !== String(otp)) {
      return NextResponse.json({ success: false, message: "Invalid OTP code." }, { status: 400 });
    }

    // 4. Mark OTP used
    await supabaseAdmin
      .from("user_otp")
      .update({ is_used: true })
      .eq("id", otpData.id);

    return NextResponse.json({ 
      success: true, 
      message: "OTP verified successfully",
      otp_id: otpData.id 
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
}