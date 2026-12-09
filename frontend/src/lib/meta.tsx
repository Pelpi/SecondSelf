import { createContext, useContext, type ReactNode } from "react";
import { api, type Meta } from "./api";
import { useApi } from "./useApi";

const MetaCtx = createContext<Meta | null>(null);

export function MetaProvider({ children }: { children: ReactNode }) {
  const { data, error } = useApi(api.meta);
  if (error) return <div className="p-8 text-danger text-sm">Impossibile contattare il backend locale: {error}</div>;
  if (!data) return null;
  return <MetaCtx.Provider value={data}>{children}</MetaCtx.Provider>;
}

export function useMeta(): Meta {
  const m = useContext(MetaCtx);
  if (!m) throw new Error("MetaProvider missing");
  return m;
}
