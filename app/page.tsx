"use client";

import { useCallback, useEffect, useState } from "react";
import { Auth } from "@/components/auth";
import { Genie } from "@/components/genie";
import type { ProfileView } from "@/components/profile-fields";

export default function Page() {
  const [profile, setProfile] = useState<ProfileView | null>();
  const load = useCallback(async () => {
    const res = await fetch("/api/profile");
    setProfile(res.ok ? await res.json() : null);
  }, []);
  useEffect(() => void load(), [load]);

  if (profile === undefined) return <p className="loading">Loading…</p>;
  return profile ? <Genie profile={profile} reload={load} /> : <Auth onDone={load} />;
}
