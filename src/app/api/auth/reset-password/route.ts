/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: Request) {
  try {
    const { email, otp_id, newPassword } = await req.json();

    if (!email || !otp_id || !newPassword) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    // 1. Fetch the specific OTP record by ID and email
    const { data: otpData, error: otpError } = await supabaseAdmin
      .from("user_otp")
      .select("*")
      .eq("id", otp_id)
      .eq("email", email)
      .single();

    if (otpError || !otpData) {
      return NextResponse.json({ success: false, message: "Invalid session. Please restart the reset process." }, { status: 400 });
    }

    // 2. Check if the token is older than 10 minutes
    const createdAt = new Date(otpData.created_at).getTime();
    const now = new Date().getTime();
    const tenMinutesInMs = 10 * 60 * 1000;

    if (now - createdAt > tenMinutesInMs) {
      return NextResponse.json({ 
        success: false, 
        message: "Session expired (exceeded 10 minutes). Password update failed. Please refresh and try again." 
      }, { status: 400 });
    }

    // 3. Update user password in users_profile table
    const { error: updateError } = await supabaseAdmin
      .from('users_profile')
      .update({ pass: newPassword }) // Hash this if using bcrypt/argon2
      .eq('email', email);

    if (updateError) {
      throw updateError;
    }

    // 4. Invalidate this OTP record so it cannot be reused
    await supabaseAdmin
      .from('user_otp')
      .update({ is_used: true })
      .eq('id', otp_id);

    return NextResponse.json({ success: true, message: "Password updated successfully!" });
  } catch (error: any) {
    console.error("Reset password error:", error);
    return NextResponse.json({ success: false, message: error.message || "Internal server error" }, { status: 500 });
  }
}