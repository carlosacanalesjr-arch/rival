"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { readViewAsMember, setViewAsMember, subscribeViewAsMember } from "@/app/lib/viewAsMember";
import { supabase } from "@/app/lib/supabase";
import { isTrainerEmail } from "@/app/lib/trainerAccess";
import { clearSessionCookie, writeSessionCookie } from "@/app/lib/sessionCookie";

const AuthContext = createContext(null);

function computeIsTrainer(email) {
  return isTrainerEmail(email);
}

function buildUser(session, profile) {
  if (!session?.user) return null;
  const email = session.user.email;
  const accountType = session.user.user_metadata?.accountType || "athlete";
  return {
    id: session.user.id,
    email,
    accountType,
    provider: session.user.app_metadata?.provider || "password",
    firstName:
      profile?.full_name ||
      session.user.user_metadata?.firstName ||
      email?.split("@")[0],
    createdAt: session.user.created_at,
    isTrainer: computeIsTrainer(email),
    isBusiness: accountType === "business",
    businessName: session.user.user_metadata?.businessName || "",
    // Seen the one-time "what Kairos means" screen (app/lib/kairosIntro.js).
    kairosIntroSeen: Boolean(session.user.user_metadata?.kairosIntroSeen),
    // Onboarding (AgreementGate): the main sport picked, and the free month started (/start).
    primarySport: session.user.user_metadata?.primarySport || "",
    welcomeDone: Boolean(session.user.user_metadata?.welcomeDone),
    // Used by the Cardio Converter to pick male/female ratios (see
    // supabase/migrations/20261222000000_cardio_converter.sql) — null until the athlete sets it in Settings, or for
    // anyone who signed up before this field existed. user_metadata is the fallback for the
    // brief window right after signup, before the profiles row has been created/replicated.
    sex: profile?.sex || session.user.user_metadata?.sex || null,
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // Distinguishes "checked, logged out" from "haven't checked yet" — both look like
  // user === null otherwise, which is exactly what let AdminLayout's old setTimeout(0)
  // guess race with the real supabase.auth.getSession() round trip on a hard page load.
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function loadSession() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!mounted) return;
      writeSessionCookie(session);
      if (session?.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", session.user.id)
          .single();
        if (!mounted) return;
        setUser(buildUser(session, profile));
      } else {
        setUser(null);
      }
      setInitializing(false);
    }

    loadSession();

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        // Before anything async, so the cookie is in place before the app navigates on.
        writeSessionCookie(session);
        if (session?.user) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", session.user.id)
            .single();
          setUser(buildUser(session, profile));
        } else {
          setUser(null);
        }
      }
    );

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  const signUpAthlete = async (data) => {
    const { email, password, ...rest } = data;
    const { data: signUpData, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { accountType: "athlete", ...rest } },
    });
    if (error) throw error;
    return signUpData;
  };

  const signUpBusiness = async (data) => {
    const { email, password, ...rest } = data;
    const { data: signUpData, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { accountType: "business", ...rest } },
    });
    if (error) throw error;
    return signUpData;
  };

  const logIn = async ({ email, password }) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    writeSessionCookie(data?.session);
    return data;
  };

  // Returns to whichever site the user started on (production or a preview deploy), not the
  // project's Site URL. The origin must be in Supabase's Redirect URLs allow list. It comes back
  // to "/", which proxy.js (no session cookie yet) sends on to the welcome screen with the
  // sign-in still in the URL; the welcome screen then goes on to `next`. `next` is kept on this
  // device for that, since the redirect URL must stay a plain allow-listed one.
  const logInWithProvider = async (provider, next = "/") => {
    try {
      if (next && next !== "/") window.sessionStorage.setItem("kairos_oauth_next_v1", next);
      else window.sessionStorage.removeItem("kairos_oauth_next_v1");
    } catch {
      // Without storage they land on Home.
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/` },
    });
    if (error) throw error;
  };

  // The emailed link comes back to /reset-password on whichever site sent it (production or a
  // preview deploy). The origin must be in Supabase's Redirect URLs allow list, or Supabase falls
  // back to the project's Site URL.
  const sendPasswordReset = async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  };

  // Needs a session: the one a recovery link creates, or a normal sign-in.
  const updatePassword = async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  };

  const logOut = async () => {
    await supabase.auth.signOut();
    clearSessionCookie();
  };

  // "View as member" (app/lib/viewAsMember.js): a trainer/admin account with it on gets
  // `isTrainer: false` everywhere, so every screen shows what members see. `isRealTrainer` stays
  // true (the /admin pages and the switch itself use it).
  const viewAsMember = useSyncExternalStore(subscribeViewAsMember, readViewAsMember, () => false);
  const shownUser = useMemo(() => {
    if (!user?.isTrainer) return user ? { ...user, isRealTrainer: false, viewingAsMember: false } : user;
    return { ...user, isRealTrainer: true, isTrainer: !viewAsMember, viewingAsMember: viewAsMember };
  }, [user, viewAsMember]);

  return (
    <AuthContext.Provider
      value={{
        user: shownUser,
        setViewAsMember,
        initializing,
        signUpAthlete,
        signUpBusiness,
        logIn,
        logInWithProvider,
        sendPasswordReset,
        updatePassword,
        logOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
