/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  X,
  CheckCircle2,
  ArrowLeft,
} from "lucide-react";
import { createClient } from "@/lib/client";
import toast from "react-hot-toast";
import { useAuth } from "@/helpers/authContext";

type ViewState = "LOGIN" | "FORGOT_EMAIL" | "OTP_VERIFY" | "NEW_PASSWORD";

interface FormErrors {
  email?: string;
  password?: string;
  newPassword?: string;
  confirmPassword?: string;
}

export default function BrentLensLogin() {
  const router = useRouter();
  const [view, setView] = useState<ViewState>("LOGIN");
  const { checkLoginStatus } = useAuth();

  // Shared Form Fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);

  // OTP 4-digit state boxes
  const [otpDigits, setOtpDigits] = useState(["", "", "", ""]);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Countdown timer for OTP (300 seconds = 5 minutes)
  const [timeLeft, setTimeLeft] = useState(300);
  const [canResend, setCanResend] = useState(false);

  // UI state
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [touchedNewPassword, setTouchedNewPassword] = useState(false);

  // Strict Password Validation Check
  const isNewPasswordValid = Boolean(
    newPassword &&
    newPassword.length >= 8 &&
    newPassword.length <= 10 &&
    !/\s/.test(newPassword) &&
    /[A-Z]/.test(newPassword) &&
    /[0-9]/.test(newPassword) &&
    /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(newPassword)
  );

  // Load saved email if 'Remember Me' was set
  useEffect(() => {
    const savedEmail = localStorage.getItem("brentlens_remember_email");
    if (savedEmail) {
      setEmail(savedEmail);
      setRememberMe(true);
    }
  }, []);

  // Timer effect for OTP expiry
  useEffect(() => {
    if (view !== "OTP_VERIFY") return;
    if (timeLeft <= 0) {
      setCanResend(true);
      return;
    }
    const timer = setInterval(() => {
      setTimeLeft((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [view, timeLeft]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  // Handle OTP digit box change & auto-focus
  const handleOtpChange = (index: number, value: string) => {
    if (isNaN(Number(value))) return;
    const newOtp = [...otpDigits];
    newOtp[index] = value.substring(value.length - 1);
    setOtpDigits(newOtp);

    if (value && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  // Step 1: Request OTP API call
  const [otpId, setOtpId] = useState<string | null>(null);

  // Step 1: Request OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setErrorMessage("Please enter a valid email address.");
      return;
    }

    setIsLoading(true);
	setOtpDigits(["", "", "", ""]);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.message || "Failed to send OTP");

      // Save the returned otp_id from database table
      if (data.otp_id) setOtpId(data.otp_id);

      setSuccessMessage("OTP sent successfully to your email.");
      setTimeLeft(300);
      setCanResend(false);
      setView("OTP_VERIFY");
	  setTimeout(() => {// Switch to password update view
        setSuccessMessage(null);
      }, 1000);
    } catch (err: any) {
      setErrorMessage(err.message || "Something went wrong.");
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2: Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
	setSuccessMessage(null);
    const enteredOtp = otpDigits.join("");

    if (enteredOtp.length < 4) {
      setErrorMessage("Please enter the complete 4-digit OTP.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp: enteredOtp, otp_id: otpId }),
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.message || "Invalid OTP");

      setSuccessMessage("OTP verified successfully!");
      setTimeout(() => {
        setView("NEW_PASSWORD"); // Switch to password update view
        setSuccessMessage(null);
      }, 3000);
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to verify OTP.");
	  setTimeout(() => {// Switch to password update view
        setErrorMessage(null);
      }, 3000);
    } finally {
      setIsLoading(false);
    }
  };

  // Step 3: Update Password
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setTouchedNewPassword(true);

    // Apply strict validation
    if (!isNewPasswordValid) {
      setErrorMessage("Must be 8–10 chars with 1 capital, 1 number, and 1 special symbol (no spaces).");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    if (!otpId) {
      setErrorMessage("Verification session missing. Please restart the process.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp_id: otpId, newPassword }),
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.message || "Failed to reset password");

      setSuccessMessage("Password updated successfully! Please sign in.");
      setTimeout(() => {
        setView("LOGIN");
        setPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setOtpDigits(["", "", "", ""]);
        setOtpId(null);
        setTouchedNewPassword(false);
        setSuccessMessage(null);
      }, 2000);
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to update password.");
    } finally {
      setIsLoading(false);
    }
  };

const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    if (!email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      newErrors.email = "Please enter a valid email address";
    }

    if (!password) {
      newErrors.password = "Password is required";
    } else if (password.length < 6) {
      newErrors.password = "Password must be at least 6 characters";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    // Run client validation
    if (!validateForm()) return;

    setIsLoading(true);

    try {
      // Handle 'Remember Me' storage
      if (rememberMe) {
        localStorage.setItem("brentlens_remember_email", email);
      } else {
        localStorage.removeItem("brentlens_remember_email");
      }

      // Replace this API simulation with your real authentication API (e.g., Supabase / NextAuth):
      const res = await fetch(
        "/api/auth/loginWithPass",
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            email,
            password,
          }),
        }
      );

      const data = await res.json();

      console.log(
        "Login Response:",
        data
      );

      localStorage.setItem('userData',JSON.stringify(data?.data?.user))

      if (!res.ok) {
        throw new Error(
          data.error ||
          "Something went wrong"
        );
      }

      // Signup Flow
    //   if (
    //     data?.data?.isNewUser === true
    //   ) {
    //     toast.success(
    //       "Signup successful. Kindly login."
    //     );
    //     return;
    //   }

      await checkLoginStatus();
        if (
          data?.data?.user?.role ===
          "admin"
        ) {
          router.push(
            "/dashboard"
          );
        } else {
          router.push("/dashboard");
        }
      

      
    // onLoginSuccess?.();

      toast.success(
        "Login successful"
      );

      setSuccessMessage("Logged in successfully! Redirecting...");
      // router.push("/dashboard");
    } catch (err: any) {
      setErrorMessage(
        err?.message || "Invalid email or password. Please try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    setErrorMessage(null);

    try {
      // Replace with your Google OAuth handler:
        const supabase = createClient();
		await supabase.auth.signInWithOAuth({
			provider: "google",
			options: {
				redirectTo: `${window.location.origin}/auth/callback?pageRoute=/dashboard`,
				queryParams: {
				prompt: "select_account",
				access_type: "offline",
				},
			},
		});
    } catch (err: any) {
      setErrorMessage(
        err?.message || "Failed to sign in with Google. Please try again."
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F1F4F9] text-[#0F172A] font-sans flex flex-col items-center justify-center p-4 sm:p-6 md:p-8">
      {/* Brand Header */}
      <div className="flex items-center gap-2.5 mb-7 select-none">
        <div className="nav-logo">
          <img
            src="/assets/landingPage/landing_logo.png"
            alt="BrentLens"
            style={{ height: "68px", width: "auto", display: "block" }}
          />
        </div>
      </div>

      {/* Main Card Container */}
      <div className="w-full max-w-[400px] bg-white border border-[#0F172A]/10 rounded-2xl p-7 sm:p-9 shadow-[0_1px_3px_rgba(0,0,0,0.06),0_4px_16px_rgba(0,0,0,0.06)]">
        
        {/* Global Error & Success Banners */}
        {errorMessage && (
          <div className="mb-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg flex items-start gap-2.5 text-red-600 text-xs sm:text-sm">
            <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
            <span className="flex-1 leading-snug">{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="mb-4 p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg flex items-start gap-2.5 text-emerald-600 text-xs sm:text-sm">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
            <span className="flex-1 leading-snug">{successMessage}</span>
          </div>
        )}

        {/* ---------------------------------------------------------------- */}
        {/* VIEW 1: STANDARD LOGIN */}
        {/* ---------------------------------------------------------------- */}
        {view === "LOGIN" && (
          <>
            <h1 className="font-sora text-2xl font-extrabold text-[#0F172A] tracking-tight mb-1">
              Welcome back
            </h1>
            <p className="text-sm text-[#64748B] mb-6 leading-normal">
              New to BrentLens?{" "}
              <Link href="/signup" className="text-[#7C3AED] font-semibold hover:underline">
                Start your free trial
              </Link>
            </p>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isLoading || isGoogleLoading}
              className="w-full h-11 flex items-center justify-center gap-2.5 bg-white border-[1.5px] border-[#0F172A]/15 rounded-xl font-semibold text-sm text-[#334155] hover:border-[#7C3AED] transition-all mb-4"
            >
              {isGoogleLoading ? <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED]" /> : <span>Continue with Google</span>}
            </button>

            <div className="flex items-center gap-2.5 text-xs text-[#94A3B8] mb-4">
              <div className="flex-1 h-[1px] bg-[#0F172A]/10" />
              <span>or continue with email</span>
              <div className="flex-1 h-[1px] bg-[#0F172A]/10" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">Email address</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                  <input
                    type="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-[#F1F4F9] border border-[#0F172A]/10 rounded-lg py-2.5 pl-9 pr-9 text-sm outline-none focus:bg-white focus:border-[#7C3AED]"
                  />
                  {email && (
                    <button type="button" onClick={() => setEmail("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-[#F1F4F9] border border-[#0F172A]/10 rounded-lg py-2.5 pl-9 pr-9 text-sm outline-none focus:bg-white focus:border-[#7C3AED]"
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]">
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-0.5 pb-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 text-[#7C3AED] accent-[#7C3AED] rounded"
                  />
                  <span className="text-xs text-[#64748B]">Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={() => { setView("FORGOT_EMAIL"); setErrorMessage(null); setSuccessMessage(null); }}
                  className="text-xs font-semibold text-[#7C3AED] hover:underline"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white font-bold text-sm rounded-xl shadow-md hover:opacity-95 flex items-center justify-center"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Sign in"}
              </button>
            </form>
          </>
        )}

        {/* ---------------------------------------------------------------- */}
        {/* VIEW 2: FORGOT PASSWORD - EMAIL INPUT */}
        {/* ---------------------------------------------------------------- */}
        {view === "FORGOT_EMAIL" && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <button
              type="button"
              onClick={() => { setView("LOGIN"); setErrorMessage(null); setSuccessMessage(null); }}
              className="flex items-center gap-1.5 text-xs text-[#64748B] hover:text-[#0F172A] mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
            </button>
            
            <h1 className="font-sora text-2xl font-extrabold text-[#0F172A] tracking-tight mb-1">
              Reset password
            </h1>
            <p className="text-sm text-[#64748B] mb-4">
              Enter your account email and we will send you a verification code.
            </p>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <input
                  type="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#F1F4F9] border border-[#0F172A]/10 rounded-lg py-2.5 pl-9 pr-3 text-sm outline-none focus:bg-white focus:border-[#7C3AED]"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white font-bold text-sm rounded-xl shadow-md hover:opacity-95 flex items-center justify-center"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send Reset Code"}
            </button>
          </form>
        )}

        {/* ---------------------------------------------------------------- */}
        {/* VIEW 3: OTP VERIFICATION (Matches your screenshot layout) */}
        {/* ---------------------------------------------------------------- */}
        {view === "OTP_VERIFY" && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Email Address</label>
              <div className="w-full bg-[#D1D5DB]/50 border border-[#0F172A]/10 rounded-lg py-2.5 px-3 text-sm text-[#4B5563] font-medium select-none">
                {email}
              </div>
              <div className="text-right mt-1">
                <button
                  type="button"
                  onClick={() => { setView("FORGOT_EMAIL"); setErrorMessage(null); }}
                  className="text-xs text-[#7C3AED] font-semibold hover:underline"
                >
                  Change Email
                </button>
              </div>
            </div>

            <p className="text-xs text-[#4B5563] mt-3">
              Please enter the OTP sent to your email address.
            </p>

            {/* 4-Box OTP Input */}
            <div className="flex justify-center gap-3 my-4">
				{otpDigits.map((digit, index) => (
					<input
					key={index}
					ref={(el) => {
						inputRefs.current[index] = el;
					}}
					type="text"
					inputMode="numeric"
					maxLength={1}
					value={digit}
					onChange={(e) => handleOtpChange(index, e.target.value)}
					onKeyDown={(e) => handleOtpKeyDown(index, e)}
					className="w-14 h-14 text-center text-xl font-bold bg-white border border-[#0F172A]/20 rounded-xl outline-none focus:border-[#7C3AED] focus:ring-2 focus:ring-[#7C3AED]/20 shadow-sm"
					/>
				))}
			</div>

            <div className="flex items-center justify-between text-xs text-[#64748B]">
              <span>OTP expires in {formatTime(timeLeft)}</span>
              <button
                type="button"
                disabled={!canResend}
                onClick={handleRequestOtp}
                className={`font-semibold ${canResend ? "text-[#7C3AED] hover:underline cursor-pointer" : "text-[#94A3B8] cursor-not-allowed"}`}
              >
                Resend OTP
              </button>
            </div>

            <button
              type="submit"
              className="w-full h-11 bg-[#D8B4E2] hover:opacity-95 text-white font-bold text-sm rounded-xl shadow-md transition-all flex items-center justify-center mt-2"
              style={{ background: "linear-gradient(90deg, #7C3AED 0%, #4F46E5 100%)" }}
            >
              Verify OTP
            </button>
          </form>
        )}

        {/* ---------------------------------------------------------------- */}
        {/* VIEW 4: NEW PASSWORD SETUP */}
        {/* ---------------------------------------------------------------- */}
        {view === "NEW_PASSWORD" && (
          <form onSubmit={handleUpdatePassword} className="space-y-4">
            <h1 className="font-sora text-xl font-extrabold text-[#0F172A] tracking-tight mb-1">
              Set new password
            </h1>
            <p className="text-xs text-[#64748B] mb-3">
              Your identity has been verified. Create a secure new password for your BrentLens account.
            </p>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">New Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <input
                  type={showNewPassword ? "text" : "password"}
                  placeholder="8-10 chars, 1 capital, 1 number, 1 special"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setTouchedNewPassword(true);
                  }}
                  className={`w-full bg-[#F1F4F9] border rounded-lg py-2.5 pl-9 pr-9 text-sm outline-none focus:bg-white focus:border-[#7C3AED] ${
                    touchedNewPassword && !isNewPasswordValid ? "border-red-500" : "border-[#0F172A]/10"
                  }`}
                  required
                />
                <button type="button" onClick={() => setShowNewPassword(!showNewPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]">
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Strict Validation Error Message UI */}
              {touchedNewPassword && !isNewPasswordValid && (
                <div id="waitlist-password-error" className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-red-500 sm:text-[12px]">
                  <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                  </svg>
                  <span>Must be 8–10 chars with 1 capital, 1 number, and 1 special symbol (no spaces).</span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Confirm New Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <input
                  type="password"
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full bg-[#F1F4F9] border border-[#0F172A]/10 rounded-lg py-2.5 pl-9 pr-3 text-sm outline-none focus:bg-white focus:border-[#7C3AED]"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white font-bold text-sm rounded-xl shadow-md hover:opacity-95 flex items-center justify-center mt-2"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Update Password"}
            </button>
          </form>
        )}

        {/* Card Footer for standard sign-up switch */}
        {view === "LOGIN" && (
          <div className="mt-5 pt-4 border-t border-[#0F172A]/10 text-center text-xs text-[#94A3B8]">
            Don&apos;t have an account?{" "}
            <Link href="/onboarding" className="text-[#7C3AED] font-semibold hover:underline">
              Create one
            </Link>
          </div>
        )}
      </div>

      {/* Footer Note */}
      <div className="mt-5 text-center text-xs text-[#94A3B8]">
        <p className="text-xs text-[#64748B]">
          By signing in you agree to our{" "}
          <Link href="/signup" className="text-[#7C3AED] font-semibold hover:underline">
            Terms & Privacy Policy
          </Link>
        </p>
      </div>
    </div>
  );
}