import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { isVps } from "@/lib/vps/mode";
import { localClientsVersion } from "@/lib/vps/admin.functions";

/** Keeps the admin lists fresh when a client signs. */
export function useRealtimeClients(enabled = true) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    if (isVps) {
      // Asks the server for a tiny fingerprint and reloads the lists only when something changed.
      let last: { version: string; signed: number } | null = null;
      let busy = false;
      const check = async () => {
        if (busy || document.visibilityState !== "visible") return;
        busy = true;
        try {
          const next = await localClientsVersion();
          if (last && next.version !== last.version) {
            void queryClient.invalidateQueries({ queryKey: ["clients"] });
            if (next.signed > last.signed) toast.success("Nova assinatura concluída");
          }
          last = next;
        } catch {
          // Session expired or server restarting: the next check tries again.
        } finally {
          busy = false;
        }
      };
      void check();
      const timer = window.setInterval(check, 5_000);
      document.addEventListener("visibilitychange", check);
      return () => {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", check);
      };
    }
    // Row-level rules deliver only the caller's own company; each signature is announced once.
    const announced = new Set<string>();
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["clients"] });
    const channel = supabase
      .channel("admin-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "clients" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "signatures" }, (payload) => {
        refresh();
        const next = payload.new as { id?: string; status?: string; signer_name?: string | null } | undefined;
        if (payload.eventType !== "UPDATE" || next?.status !== "ASSINADO" || !next.id || announced.has(next.id)) return;
        announced.add(next.id);
        toast.success(`${next.signer_name ?? "Cliente"} concluiu a assinatura`);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient, enabled]);
}
