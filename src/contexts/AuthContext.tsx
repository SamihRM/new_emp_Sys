/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '../types/database';
import { useNavigate } from 'react-router-dom';

interface AuthContextType {
  user: Profile | null;        // bleibt für dich "user" = Profile
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, firstName: string, lastName: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<Profile | null>(null); // dein Profil
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  // 1) Session initialisieren + Listener
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
      if (!sess) setUser(null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // 2) Profil laden, wenn Session vorhanden
  const uid = session?.user?.id; // stabile Abhängigkeit
  useEffect(() => {
    const loadProfile = async () => {
      if (!uid) return;
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, role, hourly_wage, created_at')
        .eq('id', uid)
        .maybeSingle(); // vermeidet 406 bei "0 rows"

      if (error) {
        console.error('Error in fetchProfile:', error);
        setUser(null);
        return;
      }
      setUser(profile ?? null);
    };
    loadProfile();
  }, [uid]);

  const signUp = async (email: string, password: string, firstName: string, lastName: string) => {
    setLoading(true);
    try {
      const emailClean = email
        .normalize('NFKC')
        .trim()
        .toLowerCase()
        .replace(/\u200E|\u200F|\u202A|\u202B|\u202C|\u202D|\u202E/g, ''); // versteckte RTL-Zeichen entfernen

      const { error } = await supabase.auth.signUp({
        email: emailClean,
        password: password, // ggf. .trim()
        options: {
          data: { first_name: firstName.trim(), last_name: lastName.trim() },
          // emailRedirectTo: 'http://localhost:5173/anmelden' // optional
        },
      });

      if (error) {
        if (error.message?.toLowerCase().includes('user already registered')) {
          // getypte Error-Instanz mit Code (ohne ts-ignore/any)
          const err = Object.assign(new Error('user_already_exists'), {
            code: 'user_already_exists' as const,
          });
          throw err;
        }
        throw error;
      }

      // Kein Insert/Upsert in public.profiles! Trigger legt Profil an.
      return;
    } finally {
      setLoading(false);
    }
  };

  const signIn = async (email: string, password: string) => {
  setLoading(true);
  try {
    // 1) anmelden
    const { data: signInData, error: signInErr } =
      await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) {
      console.error('auth.signInError:', signInErr);
      // hier könntest du eine UI-Fehlermeldung setzen
      return;
    }

    // 2) user-id
    const { data: s } = await supabase.auth.getSession();
    const id = s.session?.user.id ?? signInData.user.id;

    // 3) Profil laden
    const { data: profile, error: profErr } = await supabase
      .from('profiles')
      .select('id, role, first_name, last_name')
      .eq('id', id)
      .maybeSingle();

    if (profErr) {
      console.error('fetch profile error:', profErr);
      // optional: UI-Fehlermeldung
    }

    if (!profile) {
      // Fallback: Wenn (noch) kein Profil gefunden wird,
      // route wenigstens zum Mitarbeiter-Dashboard
      console.warn('No profile row found; routing to /mitarbeiter');
      navigate('/mitarbeiter');
      return;
    }

    // 4) Route nach Rolle
    const targetPath = profile.role === 'admin' ? '/admin' : '/mitarbeiter';
    navigate(targetPath);
  } finally {
    setLoading(false);
  }
};

  const signOut = async () => {
    setLoading(true);
    try {
      await supabase.auth.signOut();
      setUser(null);
      navigate('/anmelden');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signUp, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}