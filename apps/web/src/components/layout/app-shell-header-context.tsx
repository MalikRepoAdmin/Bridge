import { useEffect, type ReactNode } from "react";
import { create } from "zustand";

export interface AppShellHeaderConfig {
  /** Override judul di topbar (opsional; default memakai label menu aktif). */
  title?: string;
  /** Konten tambahan di sebelah kanan judul halaman (mis. tab cepat status). */
  leftSlot?: ReactNode;
  /** Konten tambahan di sisi kanan topbar sebelum NotificationBell. */
  rightSlot?: ReactNode;
  /** Jika true, halaman mengatur sendiri wadah abu-abu & kolom kontennya di bawah topbar. */
  customCanvas?: boolean;
}

interface HeaderStoreState {
  config: AppShellHeaderConfig;
  setConfig: (config: AppShellHeaderConfig) => void;
}

const useHeaderStore = create<HeaderStoreState>((set) => ({
  config: {},
  setConfig: (config) => set({ config }),
}));

export function useAppShellHeaderConfig() {
  return useHeaderStore((s) => s.config);
}

/**
 * Daftarkan slot topbar dan mode kanvas halaman saat komponen aktif.
 * Otomatis dibersihkan saat berpindah ke halaman lain.
 */
export function useAppShellHeader(config: AppShellHeaderConfig) {
  const setConfig = useHeaderStore((s) => s.setConfig);

  useEffect(() => {
    setConfig(config);
  }, [setConfig, config]);

  useEffect(() => {
    return () => setConfig({});
  }, [setConfig]);
}
