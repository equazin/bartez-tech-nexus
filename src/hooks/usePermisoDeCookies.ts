import { useEffect, useState } from "react";
import { escucharPermisoDeCookies, permisoDeCookies } from "@/lib/tienda/medicion";

/** Si la persona aceptó las cookies. Cambia apenas acepta o rechaza en el aviso, sin recargar la página. */
export function usePermisoDeCookies(): boolean {
  const [acepta, setAcepta] = useState(() => permisoDeCookies() === "si");
  useEffect(() => escucharPermisoDeCookies(() => setAcepta(permisoDeCookies() === "si")), []);
  return acepta;
}
