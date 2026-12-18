import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { isVps } from './vps/mode';
import { localClients, localSettings } from './vps/admin.functions';

export type Client = Tables<"clients">;
export type Signature = Tables<"signatures">;
export type Settings = Tables<"app_settings">;
export type SignatureDocument = Tables<"signature_documents">;
export type SignatureWithDocuments = Signature & { signature_documents: SignatureDocument[] };
export type ClientWithSignatures = Client & { signatures: SignatureWithDocuments[] };

const CLIENTS_PAGE = 500;

export const clientsQuery = queryOptions({
  queryKey: ["clients"],
  queryFn: async (): Promise<ClientWithSignatures[]> => {
    if (isVps) return await localClients() as ClientWithSignatures[];
    // The API answers at most 1,000 rows at a time, so keep reading until a page comes back short.
    const all: ClientWithSignatures[] = [];
    for (;;) {
      const { data, error } = await supabase
        .from("clients")
        .select("*, signatures(*, signature_documents(*))")
        .order("created_at", { ascending: false })
        .order("id")
        .range(all.length, all.length + CLIENTS_PAGE - 1);
      if (error) throw error;
      all.push(...((data ?? []) as ClientWithSignatures[]));
      if (!data || data.length < CLIENTS_PAGE) return all;
    }
  },
});

export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: async (): Promise<Settings> => {
    if (isVps) return await localSettings() as Settings;
    const { data, error } = await supabase.from("app_settings").select("*").limit(1).single(); // the database returns only the caller's own company row
    if (error) throw error;
    return data;
  },
});
