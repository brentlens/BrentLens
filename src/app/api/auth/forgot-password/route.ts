/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { EmailService } from '@/lib/email/email.service';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: Request) {
  try {
    const { email } = await req.json();

    if (!email) {
      return NextResponse.json({ success: false, message: "Email is required" }, { status: 400 });
    }

    // 1. Check if user exists in users_profile
    const { data: user, error: userError } = await supabaseAdmin
      .from('users_profile')
      .select('id, email, name')
      .eq('email', email)
      .single();

    if (userError || !user) {
      // Use a generic message so users can't guess valid emails
      return NextResponse.json({ success: false, message: "If an account exists with this email, an OTP has been sent." }, { status: 200 });
    }

    // 2. Generate random 4-digit OTP
    const otpCode = Math.floor(1000 + Math.random() * 9000).toString();
    const expiryDate = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5 minutes expiry

    // 3. Invalidate/mark older unused OTPs for this email as used
    await supabaseAdmin
      .from('user_otp')
      .update({ is_used: true })
      .eq('email', email)
      .eq('is_used', false);

    // 4. Insert new record (Omitting user_id or setting it to null to bypass the foreign key mismatch with 'users' table)
    const { data: insertedOtp, error: insertError } = await supabaseAdmin
      .from('user_otp')
      .insert([
        {
          user_id: null, // Set to null to prevent foreign key violations since profiles are in users_profile
          email: email,
          otp: otpCode,
          otp_expiry: expiryDate,
          is_used: false,
        }
      ])
      .select('id')
      .single();

    if (insertError) {
      throw insertError;
    }

    // TODO: Send email via your project SMTP service with `otpCode`
    console.log(`[DEV Password Reset OTP] for ${email}: ${otpCode}`);
	// 5. Send actual email using your engine template method
    await EmailService.sendPasswordResetOtpEmail(
      { 
        id: user.id, 
        email: user.email, 
        firstName: user.name?.split(' ')[0] 
      }, 
      otpCode
    );


    return NextResponse.json({ 
      success: true, 
      message: "OTP sent successfully",
      otp_id: insertedOtp.id 
    });
  } catch (error: any) {
    // Log the actual technical error to the server console for debugging
    console.error("Forgot password internal error:", error);

    // Return a sanitized, user-friendly message to the UI (Never leak DB error strings)
    return NextResponse.json({ 
      success: false, 
      message: "An unexpected error occurred. Please try again later." 
    }, { status: 500 });
  }
}