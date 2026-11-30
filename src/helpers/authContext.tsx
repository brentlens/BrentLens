/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/set-state-in-effect */
"use client";
import { supabase } from '@/lib/supabaseClient';
import React, { createContext, useContext, useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { useRouter } from "next/navigation";

interface AuthContextType {
  isLoggedIn: boolean;
  userEmail: string;
  userName: string;
  checkLoginStatus: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  isLoggedIn: false,
  userEmail: "test@gmail.com",
  userName: "user",
  checkLoginStatus: async () => {},
  logout: () => {}
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const router = useRouter();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");

  const checkLoginStatus = async () => {
    try {
      const res = await fetch("/api/auth/loggedStatus");
      const data = await res.json();
      setIsLoggedIn(data.loggedInStatus);
      setUserEmail(data.user?.email || "");
      setUserName(data.user?.name || "");
    } catch {
      setIsLoggedIn(false);
    }
  };

  // Run once on initial layout mount
  useEffect(() => {
    checkLoginStatus();
  }, []);



const logout = async () => {
  try {
    // logout Supabase session
    await supabase.auth.signOut();

    // invalidate server session
    const res = await fetch(
      "/api/auth/logout",
      {
        method: "POST",
      }
    );

    const data = await res.json();

    if (!res.ok) {
      throw new Error(
        data.error ||
          "Failed to logout"
      );
    }

    setIsLoggedIn(false);
    setUserEmail("");
    setUserName("");

    toast.success(
      data.message ||
        "Logged out successfully"
    );

    router.replace("/login");
    router.refresh();
  } catch (error: any) {
    console.error(error);

    toast.error(
      error.message ||
        "Logout failed"
    );
  }
};

  return (
    <AuthContext.Provider value={{ isLoggedIn, userEmail, userName, checkLoginStatus, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);