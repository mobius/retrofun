import { useEffect, useState } from "react";

import { supabase } from "@/lib/supabase";

export function useAnonAuth() {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const toFriendlyMessage = (raw: string) => {
      if (/anonymous sign-ins are disabled/i.test(raw)) {
        return "Supabase 已关闭匿名登录。请到 Supabase Dashboard → Authentication → Providers → Anonymous，开启 Anonymous sign-ins 后重试。";
      }
      return raw;
    };

    async function run() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        const existingUserId = sessionData.session?.user.id ?? null;
        if (existingUserId) {
          if (!cancelled) {
            setUserId(existingUserId);
            setReady(true);
          }
          return;
        }

        const { data: signInData, error: signInError } = await supabase.auth.signInAnonymously();
        if (signInError) throw signInError;
        const nextUserId = signInData.user?.id ?? null;

        if (!cancelled) {
          setUserId(nextUserId);
          setReady(true);
        }
      } catch (e) {
        const message = e instanceof Error ? toFriendlyMessage(e.message) : "Auth failed";
        if (!cancelled) {
          setError(message);
          setReady(true);
        }
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, []);

  return { userId, ready, error };
}
